// Evidence never becomes part of the shared ledger payload. Reference names and
// file types remain on the original record. The object key covers the entire URL.
import { digest } from './pages.mjs';

const allowed=/^(?:image\/(?:png|jpeg|gif|webp)|application\/(?:pdf|octet-stream)|text\/plain)$/;
const mimeOf=data=>typeof data==='string'&&/^data:([^;,]+);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(data)?.[1];
const hashOK=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const missing=()=>Error('Lampiran tidak tersedia atau rusak. Muat ulang sebelum mencoba lagi.');
const maxSize=3*1024*1024;
export const isProof=f=>hashOK(f?.proof)&&['local','room'].includes(f.scope)&&allowed.test(f.mime);
export const isImageProof=f=>isProof(f)&&f.mime.startsWith('image/');

async function localFile(key,value){
 if(!globalThis.indexedDB)throw Error('Penyimpanan lampiran lokal tidak tersedia.');
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('manhattan-pms2-proofs',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('files');
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>resolve(req.result);
 });
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('files',value===undefined?'readonly':'readwrite');
   const files=tx.objectStore('files');
   const req=value===undefined?files.get(key):files.put(value,key);
   tx.oncomplete=()=>resolve(req.result);
   tx.onabort=()=>reject(tx.error||missing());
  });
 }finally{db.close();}
}

async function remoteFile(code,proof,send,data){
 if(!hashOK(code))throw Error('Kode ruang tidak valid.');
 const put=data!==undefined;
 const response=await send('/api/demo-room',{method:put?'PUT':'GET',cache:'no-store',
  headers:{Authorization:'Bearer '+code,'X-PMS-Action':put?'proof-put':'proof-get','X-PMS-Proof':proof,
   ...(put?{'Content-Type':'text/plain;charset=UTF-8'}:{})},...(put?{body:data}:{})});
 if(!response.ok)throw Error((await response.json().catch(()=>null))?.error||'Lampiran gagal diproses. Periksa koneksi lalu coba lagi.');
 if(!put)return response.text();
 if((await response.json()).proof!==proof)throw missing();
}

export async function loadProof(f,room='',send=fetch){
 if(!f?.proof)return f;
 if(!isProof(f)||f.scope!==(room?'room':'local'))throw missing();
 const data=room?await remoteFile(room,f.proof,send):await localFile(f.proof);
 if(typeof data!=='string'||data.length>maxSize||mimeOf(data)!==f.mime||await digest(data)!==f.proof)throw missing();
 return {...f,data};
}

function* attachments(state){
 for(const list of [state.requests,state.referrals,state.orders]){
  for(const row of list||[]){
   yield row.attachment;
   for(const reply of row.replies||[])yield reply.attachment;
   for(const review of row.reviews||[]){
    yield review.closing?.photo;
    yield review.closing?.beforePhoto;
   }
   yield row.closing?.photo;
   yield row.closing?.beforePhoto;
  }
 }
 for(const meter of state.meters||[]){
  yield* meter.photos||[];
  for(const previous of meter.history||[])yield* previous.photos||[];
 }
}

// fromLocal is set only by the explicit create-from-device operation. An existing
// shared room must never be able to request data from the device's private store.
export async function storeProofs(state,room='',send=fetch,{fromLocal=false}={}){
 const noop=()=>{};
 if(state.practice)return noop;
 const scope=room?'room':'local', tasks=new Set();
 for(const file of attachments(state)){
  if(!file||typeof file!=='object')continue;
  if(file.proof&&(!isProof(file)||file.scope!==scope&&!(room&&fromLocal&&file.scope==='local')))throw missing();
  if(file.proof&&file.scope===scope&&!file.data)continue;
  if(file.data||file.proof)tasks.add(file);
 }
 if(!tasks.size)return noop;
 const writes=new Map(), updates=[], queue=Array.from(tasks);
 async function upload(f){
  const data=f.proof&&f.scope==='local'&&room?(await loadProof(f,'',send)).data:f.data;
  if(typeof data!=='string'||data.length>maxSize)throw Error('Ukuran lampiran melebihi batas demo. Gunakan berkas yang lebih kecil.');
  const mime=mimeOf(data);
  if(!allowed.test(mime))throw Error('Gunakan gambar JPG, PNG, GIF, WebP, PDF atau teks biasa.');
  const proof=await digest(data);
  if(!writes.has(proof))writes.set(proof,room?remoteFile(room,proof,send,data):localFile(proof,data));
  await writes.get(proof);
  updates.push({file:f,original:{...f},proof,mime});
 }
 // Bound simultaneous reads from the local store during a large migration.
 for(let i=0;i<queue.length;i+=3)await Promise.all(queue.slice(i,i+3).map(upload));
 for(const {file,proof,mime} of updates){
  Object.assign(file,{proof,mime,scope});
  delete file.data;
 }
 return ()=>{
  for(const {file,original} of updates){
   delete file.proof;delete file.mime;delete file.scope;
   Object.assign(file,original);
  }
 };
}
