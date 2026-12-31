import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout} from 'node:timers/promises';
import {chromium} from 'playwright';
import {dateJakarta} from '../domain.mjs';

const url=process.env.PMS2_PRACTICE_URL||'http://127.0.0.1:4199';
const server=process.env.PMS2_PRACTICE_URL?null:spawn(process.execPath,['server.mjs'],{
  cwd:new URL('../',import.meta.url),env:{...process.env,PORT:'4199'},stdio:'ignore',
});
let browser;
try{
  for(let i=0;i<40;i++){
    try{if((await fetch(url)).ok)break;}catch{}
    await setTimeout(100);
  }
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1366,height:820}});
  page.setDefaultTimeout(8000);
  const endpoint=page.route('**/api/demo-room',route=>route.abort());
  await endpoint;
  let requests=0;
  page.on('request',req=>{if(req.url().includes('/api/demo-room'))requests++;});
  const action=id=>page.locator('[data-action="'+id+'"]').click();
  const step=id=>page.locator('[data-practice-step="'+id+'"]').click();
  const field=name=>page.locator('#dialog [name="'+name+'"]');
  const save=async()=>{
    await page.locator('#dialog button[type=submit]').click();
    await page.locator('#dialog').waitFor({state:'hidden'});
  };
  const state=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('manhattan-pms2-practice-v25')));
  const readRegular=()=>page.evaluate(()=>localStorage.getItem('manhattan-pms2-demo-data-v1'));
  const row=lot=>page.locator('tbody tr[data-id]').filter({hasText:lot}).first();
  await page.goto(url);
  await action('login-cs');
  assert.equal(await page.locator('[data-action="login-hk"]').count(),0);
  const normal=await readRegular();
  await action('advanced-enter');
  const first=await state(), cases=first.practice.cases;
  await page.getByRole('heading',{name:'Tenant Relations / Customer Service'}).waitFor();
  if(process.env.PMS2_CAPTURE) await page.screenshot({path:process.env.PMS2_CAPTURE+'/practice-desktop.png'});
  await page.locator('[data-practice-check="search"]').check();
  const preexistingRoom='a'.repeat(64);
  await page.evaluate(code=>localStorage.setItem('manhattan-pms2-demo-room',code),preexistingRoom);
  await page.reload();
  assert.equal(await page.locator('[data-practice-check="search"]').isChecked(),true);

  await action('login-eng');
  await step('meter-recheck');
  await row(cases.flagged).filter({hasText:'Tinjau SPV'}).click();
  await action('meter-edit');
  await field('e1').fill(String(cases.correctedElectric));
  await save();
  assert.match(await row(cases.flagged).innerText(),/Siap/);

  await action('practice-guide');
  await action('login-fin');
  await step('issue');
  await row(cases.ready).filter({hasText:'Siap'}).waitFor();
  await action('issue-month');
  await page.locator('#dialog input[name=units][value="'+cases.ready+'"]').check();
  await save();
  assert.ok((await state()).drafts.some(d=>d.lot===cases.ready));
  await action('post-month');
  await page.locator('#dialog input[name=units][value="'+cases.ready+'"]').check();
  await save();
  assert.ok((await state()).invoices.some(i=>i.lot===cases.ready&&i.period===first.practice.period));
  await action('practice-guide');
  await step('payments');
  await row(cases.payment).click();
  await action('pay-invoice');
  await field('date').fill(dateJakarta());
  await field('amount').fill('25000');
  await field('reference').fill('SIM-TRANSFER-UJI');
  await save();
  assert.match(await row(cases.payment).innerText(),/25\.000/);

  await action('practice-guide');
  await action('login-hk');
  await step('contract');
  await action('contract-add');
  assert.equal(await field('lot').inputValue(),cases.hk);
  await field('code').selectOption('HK-BULAN');
  await field('end').fill(dateJakarta());
  await save();
  await row(cases.hk).waitFor();
  await action('practice-guide');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  if(process.env.PMS2_CAPTURE) await page.screenshot({path:process.env.PMS2_CAPTURE+'/practice-mobile.png'});

  await action('practice-reset');
  await save();
  const regenerated=await state();
  assert.notEqual(regenerated.practice.seed,first.practice.seed);
  assert.deepEqual(regenerated.practice.checked,{});
  assert.equal(requests,0);
  await action('practice-exit');
  const resumed=page.waitForRequest(req=>req.url().endsWith('/api/demo-room'));
  await save();
  assert.equal((await resumed).method(),'GET');
  assert.equal(await state(),null);
  assert.equal(await readRegular(),normal);
  assert.equal(await page.evaluate(()=>localStorage.getItem('manhattan-pms2-demo-room')),preexistingRoom);
  await page.getByRole('heading',{name:'Home',exact:true}).waitFor();
  console.log('Practice browser passed: role guides, local persistence, meter correction, clean invoice and payment, housekeeping, mobile, reset, exit and isolation.');
}finally{
  await browser?.close();
  server?.kill();
}
