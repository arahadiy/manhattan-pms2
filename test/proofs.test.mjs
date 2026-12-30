import test from 'node:test';
import assert from 'node:assert/strict';
import {digest} from '../pages.mjs';
import {storeProofs,loadProof,isImageProof,isProof} from '../proofs.mjs';
import {proofRequest} from '../worker/proofs.mjs';

const a='a'.repeat(64),b='b'.repeat(64),absent='c'.repeat(64);
const photo=()=>({name:'contoh.jpg',data:'data:image/jpeg;base64,QUJD',kind:'SIM'});
const pdf=()=>({name:'contoh.pdf',data:'data:application/pdf;base64,RkFLRQ=='});
function server(){
 const storage=new Map();
 let puts=0;
 const db={prepare:()=>({bind:key=>key}),batch:async([key])=>[{results:[a,b].includes(key)?[{revision:0}]:[]}]};
 const bucket={
  async put(key,s){storage.set(key,s);puts++;},
  async get(key){return storage.has(key)?{text:async()=>storage.get(key)}:null;},
  async head(key){return storage.has(key)?{}:null;},
 };
 async function send(path,init){
  const req=new Request('https://demo.invalid'+path,init);
  return proofRequest(req,db,bucket,req.headers.get('Authorization').slice(7),req.headers.get('X-PMS-Action'));
 }
 return {storage,send,count:()=>puts};
}
function device(t){
 const values=new Map();
 const old=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
 t.after(()=>{if(old)Object.defineProperty(globalThis,'indexedDB',old);else delete globalThis.indexedDB;});
 const db={close(){},transaction(){
  const tx={objectStore:()=>({put:(data,key)=>{values.set(key,data);return {result:key};},get:key=>({result:values.get(key)})})};
  queueMicrotask(()=>tx.oncomplete());
  return tx;
 }};
 globalThis.indexedDB={open(){const req={result:db};queueMicrotask(()=>req.onsuccess());return req;}};
 return values;
}
test('Evidence is stored once per room and detached from receipts, replies, closing and meter history',async()=>{
 const {send,storage,count}=server();
 const state={requests:[{attachment:pdf()}],referrals:[{attachment:pdf()}],
  orders:[{closing:{beforePhoto:photo(),photo:photo()},replies:[{attachment:{name:'demo.txt',data:'data:text/plain;base64,QQ=='}}]}],
  meters:[{photos:[photo(),null],history:[{photos:[photo()]}]}]};
 const original=structuredClone(state);
 const undo=await storeProofs(state,a,send);
 assert.equal(storage.size,3);
 assert.equal(count(),3);
 assert.doesNotMatch(JSON.stringify(state),/;base64,/);
 assert.ok(isProof(state.requests[0].attachment));
 assert.equal(isImageProof(state.requests[0].attachment),false);
 const f=state.meters[0].history[0].photos[0];
 assert.ok(isImageProof(f));
 assert.equal(f.scope,'room');
 assert.equal(f.kind,'SIM');
 assert.equal((await loadProof(f,a,send)).data,photo().data);
 await assert.rejects(loadProof(f,b,send),/tidak ditemukan/);
 await assert.rejects(loadProof(f,absent,send),/Ruang demo/);
 await storeProofs(state,a,()=>{throw Error('no repeat network');});
 await storeProofs(structuredClone(original),a,send);
 assert.equal(count(),3);
 storage.set('pms2/proofs/'+a+'/'+f.proof,'data:image/jpeg;base64,RkFLRQ==');
 await assert.rejects(loadProof(f,a,send),/rusak/);
 undo();
 assert.deepEqual(state,original);
});
test('Staged upload failure leaves all file objects unchanged and practice stays offline',async()=>{
 const input={orders:[{closing:{beforePhoto:photo(),photo:pdf()}}]};
 const copy=structuredClone(input);
 const {send}=server();
 let r=0;
 await assert.rejects(storeProofs(input,a,async(...args)=>++r===2?Response.json({error:'Uji gangguan'},{status:503}):send(...args)),/gangguan/);
 assert.deepEqual(input,copy);
 await storeProofs({...input,practice:{}},a,()=>{throw Error('must never send');});
 assert.deepEqual(input,copy);
});
test('Explicit sharing copies local objects, ordinary remote saves never fetch from IndexedDB',async t=>{
 const store=device(t), {send,storage}=server();
 const input={meters:[{photos:[photo()]}]};
 await storeProofs(input);
 const f=input.meters[0].photos[0];
 assert.equal(f.scope,'local');
 assert.equal(store.size,1);
 assert.equal((await loadProof(f)).data,photo().data);
 await assert.rejects(loadProof(f,a,send),/rusak/);
 await assert.rejects(storeProofs(input,a,send),/rusak/);
 assert.equal(storage.size,0);
 const undo=await storeProofs(input,a,send,{fromLocal:true});
 assert.equal(f.scope,'room');
 assert.equal((await loadProof(f,a,send)).data,photo().data);
 undo();
 assert.equal(f.scope,'local');
 assert.equal((await loadProof(f)).data,photo().data);
});
test('Proof handler rejects bad references, altered bytes, unsupported media and large bodies',async()=>{
 const {send,storage}=server();
 const put=(key,body)=>send('/api/demo-room',{method:'PUT',body,headers:{Authorization:'Bearer '+a,'X-PMS-Action':'proof-put','X-PMS-Proof':key}});
 assert.equal((await put('../no',photo().data)).status,400);
 assert.equal((await put(a,photo().data)).status,400);
 const bad='data:image/svg+xml;base64,QUJD';
 assert.equal((await put(await digest(bad),bad)).status,415);
 assert.equal((await put(a,'x'.repeat(3*1024*1024+1))).status,413);
 assert.equal(storage.size,0);
});
