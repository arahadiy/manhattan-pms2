import { test } from 'node:test';
import assert from 'node:assert/strict';

const legacy='manhattan-pms2-demo-data-v1';
const state=()=>({units:[{lot:'Q7A'}],items:[],orders:[],requests:[],invoices:[]});
function storage(t){
  const values=new Map();
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>values.get(k)??null,
    setItem:(k,v)=>values.set(k,v)
  }});
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,'localStorage',previous);
    else delete globalThis.localStorage;
  });
  return values;
}

test('Two first opens migrate one ledger without deleting the v2.5.1 recovery copy',async t=>{
  const values=storage(t);
  const {readLocal,writeLocal}=await import('../local-store.mjs?migration');
  assert.deepEqual(await readLocal(),{state:null,revision:0});
  const db=state(), initial=JSON.stringify(db);
  values.set(legacy,initial);
  const [a,b]=await Promise.all([readLocal(),readLocal()]);
  assert.deepEqual(a,{revision:1,state:db});
  assert.deepEqual(b,a);
  a.state.invoices.push({id:'MC-1',total:42000});
  await writeLocal(a.state,1);
  await assert.rejects(writeLocal(b.state,1),{status:409});
  assert.deepEqual(await readLocal(),{revision:2,state:a.state});
  assert.equal(values.get(legacy),initial);
  assert.equal(values.size,2);
});

test('Corrupt recovery data or unavailable storage never silently opens a fresh workspace',async t=>{
  const values=storage(t);
  const {readLocal,writeLocal}=await import('../local-store.mjs?invalid');
  for(const value of ['','null','{"invoices":[]}','{"units":']){
    values.set(legacy,value);
    await assert.rejects(readLocal(),/rusak/);
    assert.equal(values.get(legacy),value);
  }
  await assert.rejects(writeLocal({...state(),practice:{cases:{}}},0),/rusak/);
  globalThis.localStorage.getItem=()=>{throw Error('storage unavailable');};
  await assert.rejects(readLocal(),/storage unavailable/);
  globalThis.window={};
  t.after(()=>{delete globalThis.window;});
  await assert.rejects(readLocal(),/Penyimpanan lokal/);
});

test('A large invoice history round-trips beyond the former localStorage limit with a tiny revision signal',async t=>{
  const values=storage(t);
  const {readLocal,writeLocal}=await import('../local-store.mjs?capacity');
  const db=state();
  db.invoices=Array.from({length:3696},(_,i)=>({id:'MC-'+i,notes:'Cek tagihan 💡 '.repeat(104),total:1000+i}));
  assert.ok(JSON.stringify(db).length>5_242_880);
  await writeLocal(db,0);
  assert.ok([...values.values()].every(text=>text.length<20));
  const restored=await readLocal();
  assert.deepEqual(restored.state,db);
  restored.state.invoices.at(-1).paid=1500;
  await writeLocal(restored.state,1);
  assert.deepEqual(await readLocal(),{revision:2,state:restored.state});
});

// Exercise the browser-facing request callbacks with a staged store, including
// transaction failure before commit. No external runtime dependencies.
test('Only changed pages are written, abort preserves the previous revision, missing data is never seeded',async t=>{
  storage(t);
  const {readLocal,writeLocal}=await import('../local-store.mjs?idb');
  let values=new Map(), writes=[], fail=false;
  const db={close(){},transaction(){
    const staged=new Map(values);
    const store={
      get(key){
        const req={result:staged.get(key)};
        queueMicrotask(()=>req.onsuccess());
        return req;
      },
      put(value,key){staged.set(key,value);writes.push(key);},
      delete(key){staged.delete(key);}
    };
    let aborted=false;
    const tx={objectStore:()=>store,abort:()=>{aborted=true;}};
    setImmediate(()=>{
      if(fail){tx.error=new DOMException('quota','QuotaExceededError');aborted=true;}
      if(aborted)tx.onabort();
      else{values=staged;tx.oncomplete();}
    });
    return tx;
  }};
  globalThis.indexedDB={open(){
    const req={result:db};
    queueMicrotask(()=>req.onsuccess());
    return req;
  }};
  t.after(()=>{delete globalThis.indexedDB;});
  const records=state();
  records.invoices=Array.from({length:300},(_,id)=>({id,total:1000}));
  await writeLocal(records,0);
  assert.ok(writes.length>3);
  writes=[];
  records.invoices[130].total=2000;
  await writeLocal(records,1);
  assert.equal(writes.length,2);
  assert.equal(writes[1],'manifest');
  await assert.rejects(writeLocal(records,1),{status:409});
  fail=true;
  await assert.rejects(writeLocal(state(),2),{name:'QuotaExceededError'});
  fail=false;
  assert.deepEqual(await readLocal(),{revision:2,state:records});
  values.set(writes[0],'[]');
  await assert.rejects(readLocal(),/rusak/);
  values.delete(writes[0]);
  await assert.rejects(readLocal(),/rusak/);
  values.clear();
  await assert.rejects(readLocal(),/rusak/);
});
