import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout} from 'node:timers/promises';
import {chromium} from 'playwright';
import {dateJakarta} from '../domain.mjs';

const url='http://127.0.0.1:4198';
const server=spawn(process.execPath,['server.mjs'],{
  cwd:new URL('../',import.meta.url),env:{...process.env,PORT:'4198'},stdio:'ignore',
});
let browser;
try {
  for(let i=0;i<40;i++){
    try{if((await fetch(url)).ok) break;}catch{}
    await setTimeout(100);
  }
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1366,height:820}});
  page.setDefaultTimeout(8000);
  const menu=async(label,id)=>{
    await page.getByRole('button',{name:label,exact:false}).first().click();
    await page.locator('.dropdown [data-screen="'+id+'"]:visible').click();
  };
  const action=id=>page.locator('[data-action="'+id+'"]').click();
  const field=name=>page.locator('#dialog [name="'+name+'"]');
  const save=async()=>{
    await page.locator('#dialog button[type=submit]').click();
    await page.locator('#dialog').waitFor({state:'hidden'});
  };
  const heading=label=>page.getByRole('heading',{name:label,exact:true}).waitFor();
  await page.goto(url);
  await action('login-master');
  await menu('Master Data','unit-rates');
  await heading('IPL & SF per Unit');
  assert.equal(await page.locator('#table-count').innerText(),'308 data');
  assert.equal(await page.locator('tbody tr[data-id]').count(),25);
  await page.locator('#smart-search').fill('7');
  assert.equal(await page.locator('tbody tr[data-id]').count(),12);
  await page.locator('#smart-search').fill('P25C2');
  const rate=page.locator('tbody tr[data-id="P25C2"]');
  assert.match(await rate.innerText(),/115\.15/);
  await rate.click();
  await action('rate-save');
  await field('ipl').fill('18250');
  await save();
  assert.match(await rate.innerText(),/18\.250/);
  await page.locator('#smart-search').fill('');
  if(process.env.PMS2_CAPTURE) await page.screenshot({path:process.env.PMS2_CAPTURE+'/rates.png'});

  await menu('Master Data','items');
  await page.locator('tr[data-id="HK-GREASE"]').click();
  await action('item-edit');
  await field('byType').check();
  for (const band of ['AP','B','BA','CE','DS']) await field('rate'+band).fill('20000');
  await save();
  await page.locator('tr[data-id="HK-GREASE"]').click();
  await action('item-edit');
  await field('byType').uncheck();
  assert.equal(await field('rateAP').isEnabled(),false);
  await field('price').fill('25000');
  await save();
  assert.match(await page.locator('tr[data-id="HK-GREASE"]').innerText(),/25\.000/);

  await menu('Housekeeping','hk-contracts');
  await action('contract-add');
  await field('lot').fill('P25C2');
  await field('code').selectOption('HK-BULAN');
  assert.match(await page.locator('[data-price]').innerText(),/550\.000/);
  await field('end').fill(dateJakarta());
  await save();
  assert.match(await page.locator('tbody tr[data-id]').first().innerText(),/Cleaning Bulanan/);

  await menu('Tenancy Management','renters');
  await action('renter-add');
  await field('lot').fill('Q7A');
  await field('name').fill('QA renter');
  await field('start').fill('31/01/2028');
  await field('months').fill('1');
  assert.equal(await field('end').inputValue(),'29/02/2028');
  await save();
  await page.locator('tbody tr[data-id]').filter({hasText:'QA renter'}).click();
  await action('member-add');
  await field('name').fill('QA member');
  await field('relation').selectOption('Anak');
  await save();
  await page.locator('tbody tr[data-id]').filter({hasText:'QA renter'}).click();
  await action('person-details');
  await page.getByText('QA member',{exact:true}).last().waitFor();
  await page.locator('#dialog [aria-label="Tutup dialog"]').click();

  await menu('Customer Services','wo');
  await page.locator('[data-action="row-department"]').first().click();
  const dept=field('dept');
  await dept.selectOption(await dept.inputValue()==='CS'?'Engineering':'CS');
  await save();
  await action('logout');
  await action('login-fin');
  await menu('Customer Services','items');
  assert.equal(await page.locator('[data-action="item-edit"]').count(),0);
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  console.log('GM browser checks passed: rate inventory, floor search, pricing modes, Housekeeping catalogue, tenancy and direct WO actions.');
}finally {
  await browser?.close();
  server.kill();
}
