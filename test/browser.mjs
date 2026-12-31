import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { dateJakarta, addDays, categories, staff } from '../domain.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const address = process.env.PMS_TEST_URL || 'http://127.0.0.1:4193/';
const server = process.env.PMS_TEST_URL ? null : spawn(process.execPath,['server.mjs'],{
  cwd: new URL('../',import.meta.url),
  env:{...process.env,PORT:new URL(address).port},
  stdio:'inherit',
});
let browser;
async function checkVisible(element){
  await element.waitFor({state:'visible'});
}
try {
  for(let n=0;;n++){
    try { if((await fetch(address)).ok) break; } catch {}
    if(n>40)throw new Error('Server demo tidak siap.');
    await setTimeout(100);
  }
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  const page=await browser.newPage({viewport:{width:1260,height:840},acceptDownloads:true});
  page.setDefaultTimeout(5500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{window.print=()=>{window.testPrint=document.querySelector('#print-sheet').innerText;};});
  await page.goto(address);
  const act = id => page.locator(`button[data-action="${id}"]`).click();
  const modal=page.locator('#dialog');
  const fld = name=>modal.locator(`[name="${name}"]`);
  const clickSave=()=>modal.locator('[type=submit]').click();
  const saved=async()=>{await modal.waitFor({state:'hidden'});};
  const go =async (name,id)=>{
    const target=page.locator('.dropdown [data-screen="'+id+'"]:visible');
    await page.getByRole('button',{name,exact:false}).first().click();
    await target.click();
  };
  const selected=async (needle,filterLabel)=>{
    if(filterLabel)await page.getByRole('textbox',{name:filterLabel,exact:true}).fill(needle);
    const row=page.locator('tbody tr[data-id]').filter({hasText:needle}).first();
    await row.locator('td').first().click();
    assert.equal(await row.getAttribute('aria-selected'),'true');
    return row;
  };
  const customer=(id)=>go('Customer Services',id);

  await act('login-cs');
  await checkVisible(page.getByText('Unit Sudah STR',{exact:true}));
  await act('logout');
  await act('login-master');
  await customer('items');
  await act('item-edit');
  await checkVisible(page.getByText('Pilih baris terlebih dahulu!'));
  await act('item-add');
  await fld('code').fill('QA-E2E');
  await fld('description').fill('Jasa simulasi uji');
  await fld('price').fill('1250000');
  assert.equal(await fld('price').inputValue(),'Rp\u00a01.250.000');
  await clickSave();await saved();
  await selected('QA-E2E','Filter Kode');
  await act('item-edit');
  await fld('description').fill('Jasa simulasi revisi');
  await clickSave();await saved();

  await act('logout');
  await act('login-cs');
  await customer('open');
  const unverified=page.locator('tbody tr[data-id]').filter({hasText:'Keran wastafel'}).first();
  await unverified.locator('button[data-action=to-eng]').click();
  await checkVisible(page.getByText('Verifikasi laporan sebelum meneruskan.',{exact:false}));
  await act('request-add');
  const reportDigits=dateJakarta().replace(/\D/g,'');
  await fld('date').fill('');
  await fld('date').pressSequentially(reportDigits,{delay:35});
  assert.equal(await fld('date').inputValue(),dateJakarta());
  await fld('lot').fill('A-0101');
  await fld('name').fill('QA Pelapor E2E');
  await fld('reporter').selectOption('Pemilik');
  await fld('category').selectOption(categories[0].name);
  await fld('via').selectOption('WhatsApp');
  await fld('description').fill('Laporan simulasi E2E.');
  await fld('attachment').setInputFiles({name:'uji.txt',mimeType:'text/plain',buffer:Buffer.from('Data uji.')});
  await clickSave(); await saved();
  let row=await selected('QA Pelapor E2E','Filter Nama Pelapor');
  const tr=await row.getAttribute('data-id');
  assert.match(await row.innerText(),/Pesan Diterima/);
  await act('verify');await clickSave();await saved();
  assert.match(await row.innerText(),/Dalam Pengecekan/);
  await row.locator('button[data-action=to-eng]').click();
  assert.match(await row.innerText(),/Dalam Proses/);
  await row.locator('button[data-action=create-wo]').click();
  await clickSave();await saved();

  await act('logout');
  await act('login-eng');
  await customer('wo');
  row=await selected(tr,'Filter No. Complain');
  const wo=await row.getAttribute('data-id');
  assert.match(wo,/^EX\d{4}$/);
  await act('wo-edit');
  await fld('description').fill('Uraian direvisi.');
  await clickSave();await saved();
  await act('assign');
  await fld('staff').first().check();
  await clickSave();await saved();
  assert.match(await row.innerText(),new RegExp(staff.find(s=>s.dept==='Engineering').name));
  await act('reply');
  await fld('text').fill('Balasan simulasi');
  await clickSave();await saved();
  await act('lines');
  await fld('code').selectOption('QA-E2E');
  await fld('qty').fill('2');
  await clickSave();
  await checkVisible(modal.getByText('Jasa simulasi revisi',{exact:true}));
  assert.match(await modal.innerText(),/2\.500\.000/);
  await modal.getByRole('button',{name:'Hapus',exact:true}).click();
  await fld('reason').fill('Salah pilih item');
  await clickSave();
  await checkVisible(modal.getByText('Belum ada barang/jasa.'));
  await fld('code').selectOption('QA-E2E');
  await clickSave();
  await checkVisible(modal.getByText('Jasa simulasi revisi',{exact:true}));
  await modal.getByRole('button',{name:'Tutup',exact:true}).last().click();
  await act('print');
  const print=await page.evaluate(()=>window.testPrint);
  assert.match(print,new RegExp(wo));
  assert.match(print,/Uraian direvisi/);
  await act('close');
  await fld('startDate').fill(dateJakarta());
  await fld('startTime').fill('00:00');
  await fld('closeDate').fill(dateJakarta());
  await fld('closeTime').fill('23:59');
  await fld('action').fill('Selesai diperiksa.');
  await fld('signed').check();
  await fld('beforePhoto').setInputFiles({name:'sebelum.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64')});
  await fld('photo').setInputFiles({name:'uji.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64')});
  await clickSave();await saved();
  await act('logout');
  await act('login-cs');
  await customer('open');
  row=await selected(tr,'Filter No. Complain');
  assert.match(await row.innerText(),/Menunggu Konfirmasi/);
  await page.locator('button[data-action="review-wo"]:visible').first().click();
  await fld('contact').fill('QA Pelapor E2E');
  await fld('via').selectOption('Phone');
  await fld('decision').selectOption('confirm');
  await fld('note').fill('Penghuni menyatakan masalah sudah selesai.');
  await clickSave();await saved();
  await customer('done');
  row=await selected(tr,'Filter No. Complain');
  assert.match(await row.innerText(),/QA Customer Service/);
  await customer('closed');
  await selected(wo,'Filter No. WO');
  await act('wo-view');
  await checkVisible(modal.getByText('Selesai diperiksa.'));
  await checkVisible(modal.getByText('uji.png',{exact:true}));
  await modal.locator('.dialog-actions button').click();

  await customer('report');
  await page.locator('[name=from]').fill(dateJakarta());
  await page.locator('[name=until]').fill(dateJakarta());
  await page.getByRole('button',{name:'Tampilkan',exact:true}).click();
  await selected(wo,'Filter No. WO');
  const result=page.waitForEvent('download');
  await act('export');
  const download=await result;
  assert.match(await readFile(await download.path(),'utf8'),/,1250000\r?$/m);

  await customer('open');
  assert(await page.locator('button.row-action[data-action=to-eng]').first().isVisible());
  await customer('items');
  await page.selectOption('#size','25');
  assert(await page.locator('[data-action=first]').isDisabled());
  assert(await page.locator('[data-action=prev]').isDisabled());
  assert(await page.locator('[data-action=last]').isDisabled());
  assert(await page.locator('[data-action=next]').isDisabled());

  await customer('wo');
  await act('wo-add');
  assert.equal(await modal.locator('select[name=type]').inputValue(),'IN');
  assert.equal(await modal.locator('select[name=type] option[value=EX]').count(),1);
  await fld('lot').fill('A-0101');
  await fld('description').fill('Pemeliharaan simulasi');
  await fld('requestBy').fill('QA Admin');
  await fld('via').selectOption('Phone');
  await fld('category').selectOption(categories[0].name);
  assert.equal(await fld('estimated').inputValue(),addDays(dateJakarta(),14));
  await clickSave();await saved();
  await selected('Pemeliharaan simulasi','Filter Uraian');
  await act('reply');
  await checkVisible(page.getByText('Balasan hanya tersedia', {exact:false}));
  await act('logout');
  await act('login-eng');
  await go('Serah Terima Unit','handover-list');
  await checkVisible(page.getByRole('heading',{name:'List Handover Unit'}));
  await checkVisible(page.getByRole('columnheader',{name:'Tgl STR',exact:true}));
  assert.equal(await page.getByRole('button',{name:'Tenancy Management',exact:false}).count(),0);
  await go('Account Receivable','meters');
  await checkVisible(page.getByRole('heading',{name:'Pembacaan Meter'}));

  await page.setViewportSize({width:390,height:820});
  await page.reload();
  await page.locator('.menu-toggle').click();
  await page.getByRole('button',{name:'Customer Services',exact:false}).first().click();
  const trigger=page.locator('.menu-group > .menu-trigger[aria-expanded="true"]');
  assert.equal(await trigger.count(),1);
  await trigger.press('Escape');
  assert.equal(await trigger.count(),0);
  await page.getByRole('button',{name:'Customer Services',exact:false}).first().click();
  await page.locator('.dropdown [data-screen="done"]').click();
  assert.equal(await page.locator('.menu-toggle').getAttribute('aria-expanded'),'false');
  await checkVisible(page.getByRole('heading',{name:'Tenant Request Selesai'}));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await selected(tr,'Filter No. Complain');
  await act('request-view');
  await checkVisible(modal.getByText('uji.txt',{exact:true}));
  assert.deepEqual(errors,[]);
  console.log('Browser E2E passed: item → request → verify → route → EX WO → edit/assign/reply/items/print → close → report/CSV; internal WO, Engineering menu, mobile, reload.');
} finally {
  await browser?.close();
  server?.kill();
}
