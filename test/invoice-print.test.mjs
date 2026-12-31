import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceNumber,invoicePrint} from '../invoice-print.mjs';
import {createPractice} from '../practice.mjs';

const bill=()=>({
  id:'MC-202704-0407',period:'2027-04',lot:'Q35Ba2',recipient:'QA Penghuni',due:'2027-04-20',
  IPL:2000000,electricity:612,pju:61,tariffs:{electricity:1700,ppju:10},reading:{e0:52000,e1:52036},
  penalties:[{sourceId:'MC-202703-0171',period:'2027-03',stage:1,rate:5,amount:100000}],total:2100673,
});
test('Letter invoice shows the original period, current reference, source bill, meter and PPJU as one line',()=>{
  const i=bill();
  const html=invoicePrint({},i);
  assert.equal(invoiceNumber(i),'000407/INV-MC/IV/2027');
  assert.equal(invoiceNumber({id:'OT-202709-57195'}),'057195/INV-OT/IX/2027');
  assert.equal(invoiceNumber({number:'LEGACY/EX'}),'LEGACY/EX');
  for(const label of ['000407/INV-MC/IV/2027','000171/INV-MC/III/2027','QUEEN 35 BA2',
    'Bpk/Ibu QA Penghuni','20 April 2027','01 April 2027','2.100.673','100.000','Denda Tahap I',
    '0,36 Kwh x Rp. 1.700 + PPJU 10%','673','DEMO','5%, 7%, dan 10%'])assert.ok(html.includes(label),label);
  assert.equal(html.match(/class="mc-row"/g).length,3);
  assert.equal(html.match(/<img /g).length,1);
  assert.equal(invoicePrint({}, {...i,paid:500000,credited:10000}),html);
  assert.throws(()=>invoicePrint({}, {...i,total:i.total-1}),/total/);
});
test('Legacy utility bills keep fixed PJU separate and fixture totals reconcile across invoice types',()=>{
  const i=bill();
  delete i.tariffs.ppju;
  const html=invoicePrint({},i);
  assert.match(html,/PJU April/);
  assert.doesNotMatch(html,/PPJU/);
  assert.equal(html.match(/class="mc-row"/g).length,4);
  const db=createPractice(22);
  assert.ok(db.invoices.some(i=>i.kind==='OT'));
  for(const inv of db.invoices)assert.match(invoicePrint(db,inv),/GRAND TOTAL/);
});
test('A void invoice is visibly marked. Dynamic settings, issuer fields and names never introduce markup',()=>{
  const db={invoiceSettings:{bank:'Bank Uji <img/>',phone:'Telp. SIMULASI',whatsapp:'<u>DEMO</u>'}};
  const html=invoicePrint(db,{...bill(),recipient:'<b>Nama</b>',voided:{},issueDate:'2027-05-09'});
  assert.match(html,/VOID · DIBATALKAN/);
  assert.match(html,/09 Mei 2027/);
  assert.match(html,/Telp. SIMULASI/);
  assert.match(html,/Bank Uji &lt;img/);
  assert.match(html,/&lt;b&gt;Nama/);
  assert.doesNotMatch(html,/<u>|<img\/>/);
});
test('Many charges paginate, retaining a single amount per charge and a single total',()=>{
  const rows=Array.from({length:37},(_,n)=>({label:'Layanan '+n,reference:'OT-TEST-'+n,qty:1,total:12345}));
  const html=invoicePrint({},{id:'OT-202704-0002',period:'2027-04',lot:'P7A',due:'2027-04-20',
    recipient:'QA',charges:rows,total:rows.length*12345});
  const pages=html.split('<article').slice(1);
  assert.ok(pages.length>=3);
  for(const page of pages){
    assert.ok(page.includes('PRINCE 7 A'));
    assert.match(page,/000002\/INV-OT\/IV\/2027/);
  }
  assert.equal(html.match(/GRAND TOTAL/g).length,1);
  assert.equal(html.match(/12\.345/g).length,rows.length);
});
