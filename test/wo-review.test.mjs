import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../domain.mjs';
import {chargeRows,addCharge,upgrade} from '../operations.mjs';
import {reviewForm,reviewHistory} from '../wo-review.mjs';

const date='22/12/2026',period='2026-12';
const repair={by:'QA Engineering',action:'Perbaikan awal',startDate:date,startTime:'09:00',
  closeDate:date,closeTime:'10:00',signed:true,beforePhoto:{name:'Sebelum.jpg'},photo:{name:'Sesudah.jpg'}};
const accepted={decision:'confirm',via:'Phone',contact:'Penghuni',note:'Sudah berfungsi.'};
function setup(){
  const db=upgrade(d.seed(new Date('2026-12-22T04:00:00Z')));
  const wo=db.orders.find(x=>x.type==='EX'&&!x.closing);
  const r=db.requests.find(x=>x.id===wo.requestId);
  const review=(v=accepted,role='cs')=>d.reviewWO(db,r.id,v,'QA CS',role);
  const charges=()=>chargeRows(db,period,wo.lot).filter(c=>c.reference===wo.id);
  return {db,wo,r,review,charges};
}

test('Technical routing, department changes, signatures and proof are checked independently of the menus',()=>{
  const {db,r,wo,review}=setup(),first=db.requests.find(x=>!x.verifiedDate);
  d.verifyRequest(db,first.id,{by:'QA CS',date});
  assert.throws(()=>d.routeRequest(db,first.id,'CS'),/Engineering/);
  assert.throws(()=>d.assignDepartment(db,wo.id,'CS','cs'),/Master/);
  assert.throws(()=>d.assignDepartment(db,wo.id,'CS','master'),/Engineering/);
  assert.throws(()=>d.editWO(db,wo.id,{category:'Kebersihan'},'cs'),/Engineering/);
  assert.throws(()=>d.addWO(db,{lot:r.lot,category:'Kebersihan',requestBy:'QA',via:'Phone',date},'eng'),/CS/);
  for(const role of ['cs','fin','hk',undefined])assert.throws(()=>d.closeWO(db,wo.id,repair,role),/Engineering/);
  for(const part of ['signed','beforePhoto','photo'])assert.throws(()=>d.closeWO(db,wo.id,{...repair,[part]:null},'eng'));
  assert.throws(()=>review(),/tidak sedang/);
  assert.equal(wo.closing,null);
  assert.equal(r.status,d.statuses[2]);
  // Pending legacy assignments to the wrong department must remain recoverable.
  r.dept=wo.dept='CS';
  assert.throws(()=>d.closeWO(db,wo.id,repair,'cs'),/teknis/);
  d.assignDepartment(db,wo.id,'Engineering','master');
  assert.equal(r.dept,'Engineering');
});

test('Completion holds charges, and CS confirmation records the resident response exactly once',()=>{
  const {db,r,wo,review,charges}=setup();
  d.closeWO(db,wo.id,repair,'eng');
  assert.equal(r.status,'Menunggu Konfirmasi');
  assert.equal(r.closedDate,'');
  assert.equal(wo.awaitingConfirmation,true);
  assert.equal(charges().length,0);
  assert.throws(()=>addCharge(db,{lot:r.lot,period,reference:wo.id,code:'JS-001',qty:1},'QA Finance'));
  assert.throws(()=>d.createWO(db,r.id),/sudah memiliki/);
  assert.throws(()=>d.addLine(db,wo.id,{code:'JS-001',qty:1}),/sudah ditutup/);
  for(const role of ['eng','fin','hk'])assert.throws(()=>review(accepted,role),/TR\/CS/);
  for(const key of ['decision','contact','via','note'])assert.throws(()=>review({...accepted,[key]:' '}));
  assert.equal(r.reviews,undefined);
  review();
  assert.equal(r.status,'Selesai');
  assert.equal(r.closedBy,'QA CS');
  assert.equal(r.closedDate,d.dateJakarta());
  assert.equal(r.reviews[0].contact,accepted.contact);
  assert.equal(wo.closing.by,'QA Engineering');
  assert.equal(wo.awaitingConfirmation,false);
  assert.equal(charges().length,1);
  assert.throws(()=>review(),/tidak sedang/);
  assert.throws(()=>review({...accepted,decision:'reopen'}),/tidak sedang/);
  assert.equal(r.reviews.length,1);
});

test('An unresolved complaint reopens the original WO with evidence intact and one set of charges',()=>{
  const {db,r,wo,review,charges}=setup(),count=db.orders.length;
  d.closeWO(db,wo.id,repair,'eng');
  const previous=structuredClone(wo.closing);
  review({...accepted,decision:'reopen',note:'Masih bocor <cek>.'});
  assert.equal(wo.closing,null);
  assert.equal(wo.status,'Pending');
  assert.equal(r.status,d.statuses[2]);
  assert.equal(r.woId,wo.id);
  assert.equal(r.closedBy,'');
  assert.equal(charges().length,0);
  assert.throws(()=>d.createWO(db,r.id),/sudah memiliki/);
  assert.throws(()=>d.routeRequest(db,r.id,'CS'));
  assert.throws(()=>d.closeWO(db,wo.id,{...repair,closeTime:'09:30'},'eng'),/mendahului/);
  d.closeWO(db,wo.id,{...repair,closeTime:'11:00',action:'Perbaikan kedua'},'eng');
  assert.equal(charges().length,0);
  review();
  assert.equal(db.orders.length,count);
  assert.deepEqual(r.reviews[0].closing,previous);
  assert.equal(wo.closing.action,'Perbaikan kedua');
  assert.equal(charges().length,1);
  assert.equal(charges()[0].id,wo.id+'-'+wo.lines[0].id);
  const html=reviewHistory(r,{E:s=>String(s).replaceAll('<','&lt;'),attach:f=>f.name});
  assert.match(html,/Sebelum.jpg/);
  assert.match(html,/Sesudah.jpg/);
  assert.doesNotMatch(html,/<cek>/);
  assert.deepEqual(db.audit.slice(-2).map(x=>x.event),['buka ulang WO','konfirmasi penghuni']);
});

test('Review refuses already invoiced work and leaves legacy completed requests untouched',()=>{
  const {db,r,wo,review}=setup();
  const old=db.orders.find(o=>o.type==='EX'&&o.closing);
  const saved=db.requests.find(t=>t.id===old.requestId);
  delete old.awaitingConfirmation;
  delete saved.reviews;
  assert.throws(()=>d.reviewWO(db,saved.id,accepted,'QA CS','cs'),/tidak sedang/);
  assert.ok(chargeRows(db,period,old.lot).some(c=>c.reference===old.id));
  d.closeWO(db,wo.id,repair,'eng');
  db.invoices.push({id:'OT-1',charges:[{id:wo.id+'-L1'}]});
  assert.throws(()=>review({...accepted,decision:'reopen'}),/sudah ditagih/);
  assert.equal(r.reviews,undefined);
  assert.equal(wo.awaitingConfirmation,true);
});

test('The CS dialog requires an explicit outcome and accepts a response through the same workflow',()=>{
  const {db,r,wo}=setup();
  const params={actor:'QA CS',role:'cs',detail:()=>'',input:()=>'',textarea:()=>'',select:(id,choices,options)=>{
    assert.equal(options[0][0],'');return id;
  },modal:(_,body,submit)=>submit(accepted),finish:msg=>msg};
  assert.throws(()=>reviewForm(db,r,params),/Pilih laporan/);
  d.closeWO(db,wo.id,repair,'eng');
  assert.match(reviewForm(db,r,params),/selesai/);
  assert.equal(r.status,'Selesai');
});

test('Internal work cannot bypass resident confirmation by adding billable items or changing type',()=>{
  const {db}=setup(), wo=db.orders.find(x=>x.type==='IN');
  assert.throws(()=>d.editWO(db,wo.id,{type:'EX'},'master'),/Tipe WO/);
  assert.throws(()=>d.editWO(db,wo.id,{requestId:'TR0001'},'eng'),/Nomor laporan/);
  assert.throws(()=>d.addLine(db,wo.id,{code:'BRG-001',qty:2,billable:true}),/WO internal/);
  assert.equal(wo.lines.length,0);
  const line=d.addLine(db,wo.id,{code:'BRG-001',qty:2});
  assert.equal(d.isBillable(wo,line),false);
  // Historical snapshots remain intact, e.g. an internal line from v2.5.2.
  assert.equal(d.isBillable(wo,{...line,billable:true}),true);
});
