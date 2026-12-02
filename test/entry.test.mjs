import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';

test('loopback entry point serves app assets and initializes both role menus', async t => {
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('../', import.meta.url),
    env:{ ...process.env, PORT:'4195' },
    stdio:'ignore',
  });
  t.after(() => server.kill());
  const base='http://127.0.0.1:4195';
  let home;
  for (let n=0; n<40; n++){
    try { home=await fetch(base); if(home.ok) break; } catch {}
    await setTimeout(100);
  }
  assert.equal(home?.status, 200);
  assert.match(await home.text(), /<div id="app"><\/div>/);
  assert.equal((await fetch(base+'/style.css')).status,200);
  assert.equal((await fetch(base+'/README.md')).status,404);
  assert.equal((await fetch(base,{method:'POST'})).status,405);
  const moduleLink = s => 'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
  const get=async name => {
    const r=await fetch(base+'/'+name);
    assert.equal(r.status,200);
    assert.match(r.headers.get('content-type'), /text\/javascript/);
    return r.text();
  };
  const events={};
  const app={innerHTML:'',addEventListener:(name,fn)=>{events[name]=fn;},querySelectorAll:()=>[]};
  const dialog={addEventListener:()=>{}};
  const store=()=> {
    const m=new Map();
    return {getItem:key=>m.get(key)??null,setItem:(key,value)=>m.set(key,value),removeItem:key=>m.delete(key)};
  };
  globalThis.localStorage=store();
  globalThis.sessionStorage=store();
  globalThis.document={querySelector:s=>({'#app':app,'#dialog':dialog}[s]??null)};
  const script=(await get('app.mjs')).replace('./domain.mjs',moduleLink(await get('domain.mjs'))).replace('./demo-login.mjs',moduleLink(await get('demo-login.mjs')));
  try {
    await import(moduleLink(script));
    assert.match(app.innerHTML,/Masuk sebagai Customer Service/);
    const choose = action => events.click({target:{closest:s=>s==='[data-action]'?{dataset:{action}}:null}});
    choose('login-cs');
    assert.match(app.innerHTML,/Unit Sudah STR/);
    assert.match(app.innerHTML,/Tenancy Management/);
    assert.match(app.innerHTML,/Penyewa Expired/);
    choose('logout');
    assert.match(app.innerHTML,/Masuk ke demo/);
    choose('login-eng');
    assert.match(app.innerHTML,/Generate Invoice WE/);
    assert.doesNotMatch(app.innerHTML,/Tenancy Management/);
  } finally {
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
    delete globalThis.document;
  }
});
