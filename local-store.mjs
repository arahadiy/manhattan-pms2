// Private device workspace. Training has its own tab-scoped store. Shared rooms use the server.
import { splitState, joinState, digest } from './pages.mjs';

const legacyKey='manhattan-pms2-demo-data-v1';
const database='manhattan-pms2-local';
const marker=database+'-revision';
const unavailable=()=>Error('Penyimpanan lokal tidak dapat dibuka. Periksa izin penyimpanan situs, lalu muat ulang.');
const damaged=()=>Error('Data lokal tidak lengkap atau rusak. Data asli tetap dipertahankan. Jangan hapus data situs.');
const validState=state=>state&&!state.practice&&['units','requests','orders','items'].every(k=>Array.isArray(state[k]));
const validRevision=n=>Number.isSafeInteger(n)&&n>=0;
let updates;
function channel(){
  // Reuse the tab's channel so our own writes do not trigger a reload.
  if(typeof window==='undefined')return;
  try{return updates??=new BroadcastChannel(database);}catch{return undefined;}
}

function openLocal(){
  return new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB)throw unavailable();
    // Reject old writers after this workspace adopts the physical bon register and document checklist.
    const req=indexedDB.open(database,6);
    let blocked=false;
    req.onupgradeneeded=event=>{if(event.oldVersion===0)req.result.createObjectStore('workspace');};
    req.onerror=()=>reject(req.error||unavailable());
    req.onblocked=()=>{
      blocked=true;
      reject(Error('Tutup tab Manhattan PMS lain dan muat ulang untuk membuka data lokal.'));
    };
    req.onsuccess=()=>{
      if(blocked)req.result.close();
      else resolve(req.result);
    };
  });
}

// Plan every read/write synchronously inside the manifest request. IndexedDB serializes
// conflicting readwrite transactions, including those opened by another tab.
let memory;
async function transaction(write,plan){
  if(typeof window==='undefined'&&!globalThis.indexedDB){
    // Node tests only. A browser with storage disabled must never fall back to a temporary copy.
    const store=new Map(memory);
    const result=plan(store.get('manifest'),{
      get:(key,receive)=>receive(store.get(key)),
      put:(key,value)=>store.set(key,value),
      del:key=>store.delete(key),
    });
    if(write)memory=store;
    return result;
  }
  const db=await openLocal();
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('workspace',write?'readwrite':'readonly');
      const store=tx.objectStore('workspace');
      let result,failure;
      tx.oncomplete=()=>resolve(result);
      tx.onerror=e=>{failure??=e.target.error;};
      tx.onabort=()=>reject(failure||tx.error||unavailable());
      const head=store.get('manifest');
      head.onsuccess=()=>{
        try {
          result=plan(head.result,{
            get:(key,receive)=>{
              const read=store.get(key);
              read.onsuccess=()=>receive(read.result);
            },
            put:(key,value)=>store.put(value,key),
            del:key=>store.delete(key),
          });
        }catch(error){failure=error;tx.abort();}
      };
    });
  }finally{db.close();}
}

function manifestIndex(manifest){
  if(manifest===undefined)return new Map();
  if(!validRevision(manifest?.revision)||!manifest.revision||!Array.isArray(manifest.pages)||!manifest.pages.length)throw damaged();
  const index=new Map();
  for(const page of manifest.pages){
    if(!page||typeof page.key!=='string'||!page.key||index.has(page.key)||!/^[0-9a-f]{64}$/.test(page.hash))throw damaged();
    index.set(page.key,page.hash);
  }
  return index;
}

async function current(){
  const loaded=await transaction(false,(head,store)=>{
    if(head===undefined)return null;
    manifestIndex(head);
    const pages=head.pages.map(({key,hash})=>{
      const row={key,hash};
      store.get('p:'+key,data=>{row.data=data;});
      return row;
    });
    return {revision:head.revision,pages};
  });
  if(!loaded)return null;
  const {revision,pages}=loaded;
  // Hash outside the transaction, in small groups so a large ledger does not require
  // a second full copy of its UTF-8 bytes in memory during validation.
  for(let i=0;i<pages.length;i+=8){
    await Promise.all(pages.slice(i,i+8).map(async({data,hash})=>{
      if(typeof data!=='string'||await digest(data)!==hash)throw damaged();
    }));
  }
  const state=joinState(pages);
  if(!validState(state))throw damaged();
  return {revision,state};
}

export async function readLocal(){
  const result=await current();
  if(result)return result;
  // Never silently turn an unavailable database into a fresh workspace, or restore
  // an older snapshot over a successfully migrated ledger.
  if(globalThis.localStorage?.getItem(marker)!=null){
    const latest=await current();
    if(!latest)throw damaged();
    return latest;
  }
  const legacy=globalThis.localStorage?.getItem(legacyKey);
  if(legacy==null)return {revision:0,state:null};
  let state;
  try{state=JSON.parse(legacy);}catch{throw damaged();}
  if(!validState(state))throw damaged();
  try{
    const {revision}=await writeLocal(state,0);
    // Leave the v2.5.1 source untouched as a recovery copy.
    return {revision,state};
  }catch(error){
    // A second tab could have completed the same first-open migration.
    if(error.status===409){
      const latest=await current();
      if(latest)return latest;
    }
    throw error;
  }
}

export async function writeLocal(state,expectedRevision){
  if(!validState(state)||!validRevision(expectedRevision))throw damaged();
  const pages=await splitState(state);
  const revision=expectedRevision+1;
  const next={revision,pages:pages.map(({key,hash})=>({key,hash}))};
  const desired=manifestIndex(next);
  await transaction(true,(head,store)=>{
    const previous=manifestIndex(head);
    if((head?.revision??0)!==expectedRevision){
      throw Object.assign(Error('Data berubah di tab lain. Muat ulang dan periksa kembali sebelum menyimpan.'),{status:409});
    }
    for(const {key,hash,data} of pages){
      if(previous.get(key)!==hash)store.put('p:'+key,data);
    }
    // Discard obsolete page keys only as part of the same atomic replacement.
    for(const key of previous.keys())if(!desired.has(key))store.del('p:'+key);
    store.put('manifest',next);
  });
  // Notifications are best-effort. A signal failure must not undo an already committed save.
  try{globalThis.localStorage?.setItem(marker,String(revision));}catch{}
  try{channel()?.postMessage(revision);}catch{}
  return {revision};
}

export function subscribeLocal(callback){
  if(typeof window==='undefined')return ()=>{};
  const bus=channel();
  if(bus){
    const receive=e=>callback(e.data);
    bus.addEventListener('message',receive);
    return ()=>bus.removeEventListener('message',receive);
  }
  const onChange=e=>{if(e.key===marker&&e.newValue)callback(Number(e.newValue));};
  window.addEventListener('storage',onChange);
  return ()=>window.removeEventListener('storage',onChange);
}
