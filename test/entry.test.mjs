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
  const html=await home.text();
  assert.match(html, /<div id="app"><\/div>/);
  assert.match(html, /<link rel="icon" href="data:image\/svg/);
  assert.equal((await fetch(base+'/style.css')).status,200);
  assert.equal((await fetch(base+'/README.md')).status,404);
  assert.equal((await fetch(base,{method:'POST'})).status,405);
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
  for(const name of ['app.mjs','readiness.mjs','readiness-ui.mjs','building-practice.mjs','bon.mjs','bon-register.mjs','bon-ui.mjs','cycle.mjs','meter-entry.mjs','monthly-ui.mjs','monthly.mjs','normal-practice.mjs','unit-profile.mjs','domain.mjs','pages.mjs','local-store.mjs','proofs.mjs','access-views.mjs','wo-review.mjs','periods.mjs','penalties.mjs','collections.mjs','collections-ui.mjs','bank.mjs','bank-ui.mjs','invoice-print.mjs','finance-ui.mjs','cases.mjs','case-list.mjs','case-intake.mjs','case-detail.mjs','approvals.mjs','batch-ui.mjs','handover.mjs','tenancy.mjs','demo-login.mjs','operations.mjs','operations-ui.mjs','permissions.mjs','practice.mjs','sync.mjs']) await get(name);
  try {
    await import('../app.mjs');
    assert.match(app.innerHTML,/Masuk sebagai Customer Service/);
    const choose = action => events.click({target:{closest:s=>s==='[data-action]'?{dataset:{action}}:null}});
    choose('login-cs');
    assert.match(app.innerHTML,/Unit Sudah STR/);
    assert.match(app.innerHTML,/Ringkasan unit/);
    assert.match(app.innerHTML,/data-screen="str">Unit &amp; STR/);
    assert.doesNotMatch(app.innerHTML,/Lot Master File|data-screen="lot-master"/);
    const click=(key,dataset)=>events.click({target:{closest:s=>s.split(',').includes(key)?{dataset}:null}});
    await click('[data-screen]',{screen:'str'});
    assert.match(app.innerHTML,/Impor unit/);
    await click('[data-unit-open]',{unitOpen:'Q7A'});
    assert.match(app.innerHTML,/Unit Q7A/);
    assert.match(app.innerHTML,/data-unit-person="person-add"/);
    await click('[data-unit-back]',{unitBack:''});
    assert.match(app.innerHTML,/id="smart-search"/);
    assert.match(app.innerHTML,/Tenancy Management/);
    assert.match(app.innerHTML,/Sewa berakhir/);
    choose('logout');
    assert.match(app.innerHTML,/Masuk ke demo/);
    choose('login-fin');
    assert.match(app.innerHTML,/Cocokkan transfer/);
    assert.match(app.innerHTML,/Tutup buku/);
    assert.match(app.innerHTML,/Tagihan bulanan/);
    await click('[data-screen]',{screen:'finance'});
    assert.match(app.innerHTML,/id="fin-page"/);
    events.change({target:{id:'fin-page',value:'monthly'}});
    assert.match(app.innerHTML,/<option value="monthly" selected>/);
    await click('[data-screen]',{screen:'str'});
    assert.doesNotMatch(app.innerHTML,/Impor unit|data-unit-person|Template unit/);
    for(const css of ['readiness','invoice-print','bon','meter-entry'])assert.equal((await fetch(base+'/'+css+'.css')).status,200);
    choose('logout');
    choose('login-eng');
    assert.match(app.innerHTML,/Tagihan Utilitas/);
    assert.doesNotMatch(app.innerHTML,/Debtor Account|Daftar Invoice|Persetujuan GM|Generate Invoices|Saldo Penghuni/);
    assert.match(app.innerHTML,/v2\.12\.1/);
    assert.doesNotMatch(app.innerHTML,/Tenancy Management/);
  } finally {
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
    delete globalThis.document;
  }
});
