import test from 'node:test';
import assert from 'node:assert/strict';
import {invoicePrint} from '../invoice-print.mjs';

const charge=(label,bonNumber,qty,quantityUnit,rate,source='Housekeeping')=>({
  label,bonNumber,reference:bonNumber,serviceDate:'2026-12-20',source,qty,quantityUnit,rate,total:Math.round(qty*rate)
});
const sample=()=>({
  id:'MC-202701-0005',lot:'Q7A',period:'2027-01',recipient:'Alya Angkasa',due:'2027-01-20',
  IPL:2000000,SF:100000,reading:{date:'2026-12-20',cycle:true,e0:1000,e1:11000,w0:100,w1:1100},
  tariffs:{electricity:1700,water:7150,ppju:10},electricity:170000,pju:17000,water:71500,
  charges:[
    {label:'Cleaning Bulanan',qty:1,quantityUnit:'bulan',total:550000,reference:'HK-1'},
    charge('Aqua','000010/HK-A',2,'galon',20000),
    charge('Gas','000020/HK-G',1,'tabung',250000),
    charge('Laundry','00-03.A/TR',2.75,'kg',15000,'TR'),
  ],total:3239750
});

test('One monthly Letter page includes all bon details, original meter date and the next invoice month',()=>{
  const bill=sample();
  const doc=invoicePrint({},bill);
  for(const text of ['000005/INV-MC/I/2027','01 Januari 2027','20 Januari 2027','Iuran Pengelolaan Lingkungan Januari 2027',
    'Sinking Fund Januari 2027','Pemakaian Listrik · Baca meter 20 Desember 2026','Pemakaian Air · Baca meter 20 Desember 2026',
    'Aqua · 2 galon × Rp. 20.000','Bon 000010/HK-A · 20/12/2026 · Housekeeping',
    'Gas · 1 tabung × Rp. 250.000','Bon 000020/HK-G','Laundry · 2,75 kg × Rp. 15.000',
    'Bon 00-03.A/TR · 20/12/2026 · TR','41.250','Cleaning Bulanan','HK-1','3.239.750']){
    assert.ok(doc.includes(text),text);
  }
  assert.equal(doc.match(/<article/g).length,1);
  assert.equal(doc.match(/class="mc-row"/g).length,8);
  assert.equal(doc.match(/class="mc-bon"/g).length,3);
  assert.equal(doc.match(/GRAND TOTAL/g).length,1);
  assert.throws(()=>invoicePrint({},{...bill,total:bill.total-1}),/total/);
});

test('Multiple items on one bon and escaped punctuation retain quantity, number and price for each item',()=>{
  const ref='0001 A&<B>';
  const charges=[charge('Air minum',ref,1,'galon',25000),charge('Laundry',ref,1.5,'kg',11500)];
  const html=invoicePrint({},{...sample(),charges,total:2400750});
  assert.equal(html.match(/Bon 0001 A&amp;&lt;B&gt;/g).length,2);
  assert.doesNotMatch(html,/<B>/);
  assert.match(html,/17\.250/);
  assert.match(html,/2\.400\.750/);
});

test('A long batch prints each reference intact, once per item, with one final total',()=>{
  const charges=Array.from({length:42},(_,n)=>charge('Laundry',String(n).padStart(64,'0'),2,'kg',17000));
  const html=invoicePrint({},{...sample(),charges,total:2358500+42*34000,recipient:'Nama terdaftar panjang '.repeat(5)});
  const pages=html.split('<article').slice(1);
  assert.ok(pages.length>2);
  assert.equal(html.match(/GRAND TOTAL/g).length,1);
  assert.equal(html.match(/BERSAMBUNG/g).length,pages.length-1);
  for(const c of charges)assert.equal(html.split('Bon '+c.bonNumber).length,2);
  assert.equal(html.match(/34\.000/g).length,42);
});

test('Items on one physical bon move together to a new page when space runs out',()=>{
  const charges=Array.from({length:12},(_,n)=>charge('Aqua',n>=10?'000999':String(n),1,'galon',10000));
  const html=invoicePrint({},{lot:'Q7A',recipient:'QA',id:'OT-202701-1234',period:'2027-01',due:'2027-01-20',charges,total:120000});
  const pages=html.split('<article').slice(1);
  assert.equal(pages.length,2);
  assert.ok(!pages[0].includes('Bon 000999'));
  assert.equal(pages[1].match(/Bon 000999/g).length,2);
});

test('A cycle without a meter date uses the previous month, leaving legacy periods unchanged',()=>{
  const bill=sample();
  delete bill.reading.date;
  assert.match(invoicePrint({},bill),/Pemakaian Listrik Periode Desember 2026/);
  bill.period='2027-07';
  assert.match(invoicePrint({},bill),/Pemakaian Air Periode Juni 2027/);
  delete bill.reading.cycle;
  assert.match(invoicePrint({},bill),/Pemakaian Air Periode Juli 2027/);
});
