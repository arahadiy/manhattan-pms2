const storageKey='manhattan-pms2-demo-room';
export function roomCode(){
 return Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
}
export function validRoom(code){return /^[a-f0-9]{64}$/.test(code);}
export function savedRoom(){return localStorage.getItem(storageKey)||'';}
export function rememberRoom(code){if(code) localStorage.setItem(storageKey,code); else localStorage.removeItem(storageKey);}

import {storeProofs} from './proofs.mjs';
import {splitState,joinState,pageBytes,digest} from './pages.mjs';
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
function base64(bytes){
 if(bytes.toBase64)return bytes.toBase64();
 let text='';
 for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(text);
}
const corrupt=()=>Error('Halaman data tidak lengkap. Muat ulang ruang sebelum melanjutkan.');
async function compress(text){
 const stream=new Blob([encoder.encode(text)]).stream().pipeThrough(new CompressionStream('gzip'));
 return base64(new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function decompress(payload){
 const packed=Uint8Array.fromBase64?Uint8Array.fromBase64(payload):Uint8Array.from(atob(payload),c=>c.charCodeAt(0));
 const reader=new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 const out=new Uint8Array(pageBytes);
 let pos=0;
 while(true){
  const {done,value}=await reader.read();
  if(done)break;
  if(pos+value.length>pageBytes){await reader.cancel();throw corrupt();}
  out.set(value,pos);pos+=value.length;
 }
 return decoder.decode(out.subarray(0,pos));
}
function groups(list,size){
 const batches=[];let batch=[],length=0;
 for(const row of list){
  const n=size(row);
  if(batch.length&&(length+n>610000||batch.length===90)){
   batches.push(batch);length=0;batch=[];
  }
  batch.push(row);length+=n;
 }
 if(batch.length)batches.push(batch);
 return batches;
}
async function each(rows,n,callback){
 for(let i=0;i<rows.length;i+=n)await Promise.all(rows.slice(i,i+n).map(callback));
}
function validState(s){
 if(!s||s.practice||!['units','people','requests','orders','items','ownership','handover','meters','invoices','charges','credits','payments','rates','audit'].every(k=>Array.isArray(s[k])))throw corrupt();
 return s;
}
// Keep only the last compressed working set. Unchanged polls return a revision,
// and a changed room only transfers pages missing from this client's cache.
export function roomClient(send=(...args)=>fetch(...args)){
 let cache={};
 const maxPages=4096,maxBytes=64*1024*1024;
 async function request(code,action,data,revision){
  const response=await send('/api/demo-room',{
   method:action==='head'?'GET':action==='pages'?'POST':'PUT',
   cache:'no-store',headers:{Authorization:'Bearer '+code,'X-PMS-Action':action,'X-PMS-Workflow':'4',
     ...(revision?{'X-PMS-Revision':String(revision)}:{}),...(data?{'Content-Type':'application/json'}:{})},
   ...(data?{body:JSON.stringify(data)}:{})
  });
  const body=await response.json().catch(()=>null);
  if(!response.ok||!body){
   const error=Error(body?.error||'Sinkronisasi belum berhasil. Periksa koneksi lalu coba lagi.');
   error.status=response.status;throw error;
  }
  return body;
 }
 async function syncRoom(code,method='GET',data={}){
  if(!validRoom(code))throw Error('Kode ruang tidak valid.');
  const prior=cache.code===code?cache:{};
  const packed=new Map(), byHash=new Map();
  if(method==='GET'){
   const head=await request(code,'head',undefined,data.revision);
   if(head.unchanged)return head;
   if(head.state){validState(head.state);return head;} // Legacy v2.5.1, migrate only at the next confirmed write.
   const {revision,manifest}=head;
   if(!Array.isArray(manifest)||!manifest.length||manifest.length>maxPages)throw corrupt();
   const need=new Map();
   for(const [,hash,wire,size] of manifest){
    byHash.set(hash,wire);
    if(prior.packed?.has(wire))packed.set(wire,prior.packed.get(wire));
    else need.set(wire,size);
   }
   await each(groups([...need],r=>r[1]),3,async batch=>{
    const result=await request(code,'pages',{revision,digests:batch.map(r=>r[0])});
    await each(result.pages,8,async({digest:wire,payload})=>{
     if(need.get(wire)!==payload.length||await digest(payload)!==wire)throw corrupt();
     packed.set(wire,payload);
    });
   });
   const pages=manifest.map(([key,hash,wire])=>({key,hash,wire}));
   await each(pages,8,async p=>{
    if(!packed.has(p.wire))throw corrupt();
    p.data=await decompress(packed.get(p.wire));
    if(await digest(p.data)!==p.hash)throw corrupt();
   });
   const state=validState(joinState(pages));
   cache={code,revision,packed,byHash,bytes:manifest.reduce((n,r)=>n+r[3],0),pages:manifest.length};
   return {revision,state};
  }
  const {state,revision}=data;
  if(!['POST','PUT'].includes(method)||!Number.isSafeInteger(revision)||revision<0||((method==='POST')!==(revision===0)))throw Error('Revisi ruang tidak valid.');
  validState(state);
  if(!revision){
   const reserve=await request(code,'reserve');
   if(!reserve.ready)throw corrupt();
  }
  const restore=await storeProofs(state,code,send,{fromLocal:!revision});
  try{
  const pages=await splitState(state);
  const upload=new Map();
  const reuse=prior.revision===revision;
  await each(pages,8,async p=>{
   const existing=reuse&&prior.byHash?.get(p.hash);
   if(existing){
    packed.set(existing,prior.packed.get(existing));
    byHash.set(p.hash,existing);
    return;
   }
   const payload=await compress(p.data);
   const wire=await digest(payload);
   packed.set(wire,payload);byHash.set(p.hash,wire);upload.set(wire,payload);
  });
  const manifest=pages.map(({key,hash})=>{
   const wire=byHash.get(hash);
   return [key,hash,wire,packed.get(wire).length];
  });
  const bytes=manifest.reduce((n,r)=>n+r[3],0);
  if(bytes>maxBytes||manifest.length>maxPages)throw Error('Kapasitas ruang demo tercapai. Versi yang tersimpan tetap utuh.');
  for(const batch of groups([...upload],r=>r[1].length)){
   const ok=await request(code,'upload',{revision,pages:batch});
   if(!ok.staged)throw corrupt();
  }
  const result=await request(code,'commit',{revision,manifest});
  if(result.revision!==revision+1)throw corrupt();
  cache={code,revision:result.revision,packed,byHash,bytes,pages:manifest.length};
  return {...result,bytes,changed:upload.size,pages:manifest.length};
  }catch(error){restore();throw error;}
 }
 syncRoom.usage=(code,revision)=>cache.code===code&&cache.revision===revision?
   {bytes:cache.bytes,pages:cache.pages,maxBytes,maxPages}:null;
 return syncRoom;
}
export const syncRoom=roomClient();
