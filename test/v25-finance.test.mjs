import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../domain.mjs';
import * as o from '../operations.mjs';

const lot='Q7A', period='2026-12', actor='QA Finance';
const issue=db=>o.postDraft(db,period,[lot],actor);
const generate=db=>o.generateDraft(db,period,[lot],actor);
const view=db=>o.billingPreview(db,lot,period);
function setup(t,lots=[lot]) {
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-30T03:00:00Z')});
  const db=o.upgrade(seed());
  for(const lot of lots) {
    o.saveUnit(db,{lot,owner:'Pemilik Uji '+lot,status:'Standard ready'},actor);
    o.saveMeter(db,{lot,period,date:'20/12/2026',e0:'1000',e1:'1100',w0:'50',w1:'60'},'Engineering','eng');
  }
  return db;
}
const handover=(db,details)=>o.saveHandover(db,{
  lot,checks:o.handoverChecks,complete:true,completed:'01/12/2026',paidDate:'01/12/2026',
  paidPeriod:period,advanceMonths:3,...details,
},'QA CS');
const credit=(db,data)=>o.saveCredit(db,{lot,start:period,end:'2027-02',reference:'TRF-1',amount:'11.613.525',...data},actor);
const service=db=>o.addCharge(db,{lot,period,code:'BRG-001',reference:'UJI-REF',qty:'1'},actor);

test('STR payments hold the covered months until an active credit is verified, including across a year boundary',t=>{
  const db=setup(t);
  handover(db);
  assert.equal(view(db).state,'Rekonsiliasi STR');
  assert.equal(db.credits.length,0);
  assert.ok(o.strHold(db,lot,'2027-02'));
  assert.equal(o.strHold(db,lot,'2027-03'),null);
  assert.equal(o.strHold(db,lot,'2026-11'),null);
  assert.throws(()=>generate(db),/siap/);
  assert.throws(()=>o.issueMonth(db,period,[lot],actor),/siap/);
  const link=c=>o.reconcileSTR(db,{lot,creditId:c.id,reason:'Sesuai bukti bank'},actor);
  const wrong=credit(db,{lot:'P7A'});
  const short=credit(db,{reference:'TRF-2',end:'2027-01'});
  assert.throws(()=>link(wrong),/prabayar/);
  assert.throws(()=>link(short),/prabayar/);
  o.voidCredit(db,short.id,'Periode salah',actor);
  const c=credit(db);
  assert.throws(()=>credit(db,{reference:'trf 1'}),/ganda/);
  assert.equal(view(db).strHold,true,'creating a credit does not verify it');
  link(c);
  assert.throws(()=>link(c),/Tidak ada/);
  assert.equal(view(db).credit,3871175);
  assert.equal(view(db).issueTotal,258500);
  assert.equal(view(db).state,'Siap');
  generate(db);
  o.voidCredit(db,c.id,'Bukti keliru',actor);
  assert.ok(view(db).strHold);
  assert.ok(view(db).stale);
  assert.throws(()=>issue(db),/berubah/);
  assert.equal(db.invoices.length,0);
  assert.equal(db.handover.at(-1).reconciliations[0].creditId,c.id);
});

test('Incomplete STR entry requires explicit resolution with a reason, even for a service without meter data',t=>{
  const db=setup(t);
  handover(db,{paidPeriod:'',advanceMonths:0});
  db.meters=[];
  service(db);
  assert.equal(view(db).state,'Rekonsiliasi STR');
  const resolve=(creditId,reason)=>o.reconcileSTR(db,{lot,creditId,reason},actor);
  assert.throws(()=>resolve('','Belum ada bukti'),/Keputusan/);
  assert.throws(()=>resolve('none','x'),/Alasan/);
  resolve('none','Koreksi STR, pemilik belum membayar.');
  assert.match(db.audit.at(-1).reason,/Koreksi STR/);
  assert.equal(db.credits.length,0);
  generate(db);
  assert.deepEqual(issue(db).map(i=>i.kind),['OT']);
});

test('Generate survives save and reload without posting, double generating or spending credit. Undo keeps history.',t=>{
  let db=setup(t);
  const c=credit(db);
  service(db);
  const rows=o.generateDraft(db,period,[lot,'q-7a'],actor);
  assert.equal(rows.length,1);
  assert.equal(c.balance,c.amount);
  assert.equal(db.invoices.length,0);
  assert.equal(view(db).draftId,rows[0].id);
  assert.throws(()=>generate(db),/siap/);
  assert.throws(()=>o.issueMonth(db,period,[lot],actor),/siap/);
  assert.throws(()=>o.undoDraft(db,period,[lot],'',actor),/Alasan/);
  o.undoDraft(db,period,[lot],'Tinjau ulang',actor);
  assert.equal(db.drafts[0].voided.reason,'Tinjau ulang');
  assert.equal(c.balance,c.amount);
  assert.equal(view(db).state,'Siap');
  const [draft]=generate(db);
  assert.notEqual(draft.id,rows[0].id);
  db=o.upgrade(JSON.parse(JSON.stringify(db)));
  assert.equal(view(db).state,'Draf');
  const invoices=issue(db);
  assert.deepEqual(invoices.map(i=>i.kind),['MC','OT']);
  assert.ok(invoices.every(i=>i.draftId===draft.id));
  assert.equal(db.credits[0].balance,c.amount-invoices[0].credit);
  assert.equal(db.drafts.at(-1).postedBy,actor);
  assert.deepEqual(db.drafts.at(-1).invoices,invoices.map(r=>r.id));
  assert.equal(o.activeDraft(db,lot,period),undefined);
  assert.throws(()=>issue(db),/draf aktif/);
  assert.throws(()=>o.undoDraft(db,period,[lot],'Sudah post',actor),/draf aktif/);
  assert.equal(db.invoices.length,2);
  assert.equal(db.audit.at(-1).event,'post draf');
});

test('A stale unit blocks the whole selected batch before posting or consuming credit',t=>{
  const lots=[lot,'P7A'], db=setup(t,lots);
  credit(db);
  o.generateDraft(db,period,lots,actor);
  o.saveRates(db,{lot:'P7A',period,ipl:'20000'},actor);
  assert.equal(o.billingPreview(db,'P7A',period).state,'Draf berubah');
  assert.equal(view(db).state,'Draf');
  const copy=structuredClone(db);
  assert.throws(()=>o.postDraft(db,period,lots,actor),/P7A berubah/);
  assert.deepEqual(db,copy);
  service(db);
  assert.throws(()=>issue(db),/berubah/);
  assert.equal(view(db).stale,true);
});

test('Meter changes invalidate a draft even if the quantity stays the same',t=>{
  const db=setup(t);
  const [draft]=generate(db);
  o.saveMeter(db,{lot,period,date:'21/12/2026',e0:'1001',e1:'1101',w0:'50',w1:'60',edit:db.meters[0].id},'Engineering','eng');
  assert.equal(view(db).issueTotal,draft.preview.issueTotal);
  assert.ok(view(db).stale);
  assert.throws(()=>issue(db),/berubah/);
});

test('Optional flat fixed charge and PJU split without rounding losses or changing PPN on usage',t=>{
  const db=setup(t);
  o.savePerson(db,{lot,kind:'Penyewa',name:'Penyewa Uji',start:'01/12/2026',end:'10/12/2026'},'CS');
  const tariff={period,electricity:'1870',water:'7150',ppn:'11',fixed:'15.001',pju:'3.101'};
  assert.throws(()=>o.saveUtilityRate(db,{...tariff,pju:'-3'},actor),/PJU/);
  o.saveUtilityRate(db,tariff,actor);
  const preview=view(db);
  assert.equal(preview.tax,28435);
  assert.equal(preview.total,preview.IPL+preview.SF+258500+28435+15001+3101);
  generate(db);
  const rows=issue(db);
  assert.equal(rows.length,2);
  for(const field of ['fixed','pju','tax','total']) assert.equal(rows.reduce((sum,i)=>sum+i[field],0),preview[field]);
  assert.equal(rows[0].tariffs.pju,3101);
  assert.equal(rows[0].tariffs.fixed,15001);
  assert.equal(rows[0].rates.ipl,17500);
});
