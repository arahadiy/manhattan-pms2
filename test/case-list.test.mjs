import test from 'node:test';
import assert from 'node:assert/strict';
import {addDays, dateJakarta, resolveReferral, seed, statuses} from '../domain.mjs';
import {createCase, updateCase} from '../cases.mjs';
import {caseHome,caseList,caseResults,casePic,caseStep,caseDue} from '../case-list.mjs';

const E=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const ids=s=>[...s.matchAll(/data-case-id="([^"]+)"/g)].map(m=>m[1]);
const today=dateJakarta();
const make=(db,kind,extra={})=>createCase(db,{
  lot:'A-0101',kind,via:'Phone',reporter:'Pemilik',name:'Penghuni',description:'Pemeriksaan',
  date:addDays(today,-2),due:today,...extra
},'Petugas TR','cs');
function blank(){
  return {...seed(),requests:[],orders:[],invoices:[{id:'INV-1',lot:'A-0101',total:1500,paid:0}]};
}

test('The queue includes old open reports and uses legacy WO data when available',()=>{
  const db=seed(), active=caseList(db,'cs',E);
  const wo=db.orders.find(w=>w.requestId&&!w.closing);
  const r=db.requests.find(t=>t.woId===wo.id);
  assert.match(active,/data-case-new/);
  assert.match(active,/id="case-search"/);
  assert.match(active,/id="case-results"/);
  assert.equal(ids(active).length,3);
  assert.equal(caseDue(db,r),wo.estimated);
  assert.equal(casePic(db,r),wo.staff.join(', '));
  assert.equal(ids(caseResults(db,'cs',E,{filter:'done'})).length,1);
  r.due=addDays(today,-1);
  assert.deepEqual(ids(caseResults(db,'cs',E,{filter:'late'})),[r.id]);
  assert.match(caseHome(db,'cs',E),/Lewat batas <strong>1/);
  assert.equal(caseDue(db,r),r.due);
  assert.match(caseResults(db,'cs',E,{query:wo.id}),/Lewat batas<\/small>/);
});

test('Cross-department totals and search results are limited to the current desk',()=>{
  const db=blank();
  const tech=make(db,'technical');
  const clean=make(db,'cleaning');
  const dispute=make(db,'dispute',{invoiceId:'INV-1',description:'Tagihan <ganda>',pic:'Petugas <&>'});
  make(db,'service');
  const cr=make(db,'service',{lot:'B-0803'});
  db.requests.push({id:'TRold',referredTo:cr.id});
  assert.match(caseHome(db,'master',E),/Buka antrean aktif <strong>5/);
  assert.equal(ids(caseList(db,'cs',E)).length,5);
  for(const [role,id] of [['eng',tech.id],['hk',clean.id],['fin',dispute.id]]){
    const home=caseHome(db,role,E), list=caseList(db,role,E);
    assert.match(home,/Buka antrean aktif <strong>1/);
    assert.doesNotMatch(home+list,/data-case-new/);
    assert.deepEqual(ids(list),[id]);
    if(role!=='fin')assert.doesNotMatch(list,/INV-1|Tagihan &lt;ganda/);
  }
  const search=caseResults(db,'cs',E,{query:'inv 1'});
  assert.deepEqual(ids(search),[dispute.id]);
  assert.match(search,/Tagihan &lt;ganda>/);
  assert.match(search,/Petugas &lt;&amp;>/);
  assert.doesNotMatch(caseList(db,'cs',E,{query:'"<q>'}),/"<q>/);
  assert.deepEqual(ids(caseResults(db,'cs',E,{query:'b 0803'})),[cr.id]);
  resolveReferral(db,cr.id,{date:today,contact:'Petugas developer',note:'Diproses'},'TR');
  assert.equal(casePic(db,cr),'Petugas developer');
  assert.match(caseStep(db,cr,'cs'),/Minta hasil/);
  assert.deepEqual(ids(caseResults(db,'cs',E,{query:cr.id})),[cr.id]);
});

test('Escalations and pending corrections cannot show up as ready for resident confirmation',()=>{
  const db=blank();
  const r=make(db,'dispute',{invoiceId:'INV-1'});
  const rows=filter=>ids(caseResults(db,'cs',E,{filter}));
  const act=(action,role)=>updateCase(db,r.id,action,{note:'Diperiksa',via:'Phone',contact:'Penghuni'},role,role);
  act('resolve','fin');
  assert.deepEqual(rows('confirm'),[r.id]);
  act('escalate','cs');
  assert.deepEqual(rows('confirm'),[]);
  assert.deepEqual(rows('gm'),[r.id]);
  assert.match(caseStep(db,r,'master'),/Beri arahan GM/);
  act('decide','master');
  assert.deepEqual(rows('gm'),[]);
  db.approvals=[{status:'Menunggu',locks:['invoice:INV-1']}];
  assert.deepEqual(rows('confirm'),[]);
  assert.deepEqual(rows('active'),[r.id]);
  assert.match(caseStep(db,r,'cs'),/persetujuan koreksi/);
  db.approvals=[];
  assert.deepEqual(rows('confirm'),[r.id]);
  act('confirm','cs');
  assert.equal(r.status,statuses[3]);
  assert.deepEqual(rows('active'),[]);
  assert.deepEqual(rows('done'),[r.id]);
});

test('Search and changing result counts clamp pages without hiding the last row',()=>{
  const db=blank();
  for(let i=1;i<=13;i++)make(db,'service',{description:'Jenis '+i});
  const first=caseResults(db,'cs',E,{page:1});
  assert.match(first,/data-case-page="2"/);
  assert.equal(ids(first).length,12);
  assert.equal(ids(caseResults(db,'cs',E,{page:2})).length,1);
  assert.equal(ids(caseResults(db,'cs',E,{page:2,query:'Jenis 13'})).length,1);
  assert.match(caseResults(db,'cs',E,{query:'xyz'}),/Tidak ada hasil/);
});

test('Finance sees outstanding collection steps until payment without looking up each case separately',()=>{
  const db=blank();
  const r=make(db,'collection',{invoiceId:'INV-1'});
  const second={...db.invoices[0],id:'INV-2'};
  db.invoices.push(second);
  make(db,'collection',{invoiceId:second.id});
  assert.equal(caseStep(db,r,'fin'),'Pantau pelunasan');
  assert.doesNotMatch(caseResults(db,'cs',E),/Pantau pelunasan/);
  let scans=0;
  const invoices=db.invoices;
  db.invoices={*[Symbol.iterator](){scans++;yield* invoices;}};
  assert.equal(caseResults(db,'fin',E).match(/Pantau pelunasan/g).length,2);
  assert.equal(scans,1);
  invoices[0].paid=invoices[0].total;
  assert.equal(caseResults(db,'fin',E).match(/Pantau pelunasan/g).length,1);
  assert.notEqual(caseStep(db,r,'fin'),'Pantau pelunasan');
});
