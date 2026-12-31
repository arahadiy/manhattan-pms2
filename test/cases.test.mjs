import assert from 'node:assert/strict';
import test from 'node:test';
import * as d from '../domain.mjs';
import {upgrade} from '../operations.mjs';
import {requestCorrection,decideCorrection} from '../approvals.mjs';
import {allowsCase,correctionPending,createCase,eligibleInvoices,updateCase,visibleCase} from '../cases.mjs';

const date=d.dateJakarta(), due=d.addDays(date,3);
const contact={contact:'Ibu QA',via:'WhatsApp'};
function fixture(){
  const db=upgrade(d.seed());
  const bill={id:'QA-1',period:'2026-12',lot:'A-0101',recipient:'Ibu QA',total:50000,paid:0};
  db.invoices.push(bill,{...bill,id:'QA-2',paid:50000},{...bill,id:'QA-3',voided:{}},{...bill,id:'QA-4',lot:'B-0803'});
  const add=(kind,fields={},role='cs')=>createCase(db,{
    kind,lot:'A-0101',date,name:'Ibu QA',reporter:'Penghuni',via:'Phone',description:'Laporan penghuni',due,...fields
  },'Petugas '+role,role);
  const run=(r,action,role='cs',input={})=>updateCase(db,r.id,action,{note:'Catatan '+action,...input},'Petugas '+role,role);
  return {db,bill,add,run};
}

test('Only TR/Master can create cases. Invalid intake does not leave a report, WO or audit entry',()=>{
  const {db,add}=fixture(), snapshot=structuredClone(db);
  for(const role of ['fin','hk','eng','unknown'])assert.throws(()=>add('service',{},role));
  for(const fields of [{description:' '},{due:'31/02/2027'},{due:d.addDays(date,-1)},{date:d.addDays(date,1)},
    {kind:'toString'},{kind:'other',dept:'Engineering'},{category:'Kebersihan'},{subCategory:'Unknown'},{invoiceId:'QA-1'}])
    assert.throws(()=>add('technical',fields));
  assert.deepEqual(db,snapshot);
});

test('Technical intake creates exactly one linked Engineering WO and escalation protects the existing review path',()=>{
  const {db,add,run}=fixture();
  const r=add('technical',{category:'Plumbing',subCategory:'Kebocoran'}), wo=db.orders[0];
  assert.equal(wo.id,r.woId);
  assert.equal(wo.requestId,r.id);
  assert.equal(wo.dept,'Engineering');
  assert.equal(wo.estimated,due);
  assert.equal(wo.subCategory,'Kebocoran');
  assert.ok(visibleCase(r,'eng'));
  assert.throws(()=>d.createWO(db,r.id));
  assert.throws(()=>run(r,'resolve','eng'));
  assert.throws(()=>run(r,'resolve','master'));
  run(r,'note','eng');
  run(r,'escalate');
  const close=()=>d.closeWO(db,wo.id,{startDate:date,startTime:'08:00',closeDate:date,closeTime:'09:00',
    signed:true,beforePhoto:{name:'a.jpg'},photo:{name:'b.jpg'},by:'QA Teknik',action:'Sudah diperbaiki'},'eng');
  const review=decision=>d.reviewWO(db,r.id,{...contact,decision,note:'Tes hasil'},'QA TR','cs');
  close();
  assert.throws(()=>review('confirm'),/GM/);
  assert.throws(()=>run(r,'confirm','cs',contact));
  review('reopen');
  assert.ok(r.escalated);
  close();
  run(r,'decide','master');
  review('confirm');
  assert.equal(r.status,d.statuses[3]);
  assert.equal(db.orders.filter(w=>w.requestId===r.id).length,1);
  assert.equal(r.reviews.length,2);
});

test('Disputes require a valid invoice on the same unit. Only Finance/Master respond, TR contacts resident and closes',()=>{
  const {db,add,run}=fixture();
  assert.deepEqual(eligibleInvoices(db,'A 0101','dispute').map(i=>i.id),['QA-1','QA-2']);
  assert.deepEqual(eligibleInvoices(db,'A 0101','collection').map(i=>i.id),['QA-1']);
  assert.deepEqual(eligibleInvoices(db,'?','billing'),[]);
  for(const invoiceId of ['','QA-3','QA-4','?'])assert.throws(()=>add('dispute',{invoiceId}));
  const ledger=structuredClone(db.invoices);
  const r=add('dispute',{invoiceId:'QA-1'});
  assert.equal(r.dept,'Finance');
  assert.equal(r.direct,true);
  assert.ok(visibleCase(r,'fin'));
  for(const role of ['eng','hk','?']){
    assert.equal(visibleCase(r,role),false);
    assert.throws(()=>run(r,'note',role));
  }
  assert.throws(()=>d.verifyRequest(db,r.id,{date,by:'CS'}));
  assert.throws(()=>d.routeRequest(db,r.id,'CS'));
  assert.throws(()=>d.createWO(db,r.id));
  assert.ok(d.woBlocker(r));
  assert.throws(()=>run(r,'assign','cs',{pic:'QA',due,dept:'CS'}));
  assert.throws(()=>run(r,'resolve'));
  assert.throws(()=>run(r,'confirm','cs',contact));
  run(r,'escalate');
  assert.throws(()=>run(r,'escalate'));
  run(r,'resolve','fin');
  assert.equal(r.status,d.statuses[4]);
  assert.throws(()=>run(r,'resolve','fin'));
  assert.throws(()=>run(r,'confirm','cs',contact));
  assert.throws(()=>run(r,'decide','fin'));
  assert.throws(()=>run(r,'decide','cs'));
  run(r,'decide','master');
  assert.throws(()=>run(r,'decide','master'));
  assert.equal(r.status,d.statuses[4]);
  assert.equal(r.escalated,false);
  assert.throws(()=>run(r,'confirm','fin',contact));
  assert.throws(()=>run(r,'confirm'));
  assert.throws(()=>run(r,'reopen','cs',{...contact,note:' '}));
  run(r,'reopen','cs',contact);
  assert.equal(r.status,d.statuses[2]);
  run(r,'resolve','fin');
  run(r,'confirm','cs',contact);
  assert.equal(r.closedBy,'Petugas cs');
  assert.equal(r.status,d.statuses[3]);
  assert.equal(r.events.at(-1).contact,contact.contact);
  assert.deepEqual(r.events.map(e=>e.action),['create','escalate','resolve','decide','reopen','resolve','confirm']);
  assert.equal(db.audit.filter(x=>x.entity===r.id).length,r.events.length);
  for(const action of ['confirm','resolve','assign','escalate','decide','note','reopen'])assert.throws(()=>run(r,action,'master',contact));
  assert.deepEqual(db.invoices,ledger);
  assert.deepEqual(db.approvals,[]);
});

test('GM direction does not approve a financial correction. Changed bills require another Finance response',()=>{
  const {db,bill,add,run}=fixture();
  const r=add('dispute',{invoiceId:bill.id});
  run(r,'resolve','fin');
  const proposal=requestCorrection(db,'credit-note',{invoice:bill.id,amount:5000,reason:'Kelebihan tagihan'},'QA Finance','fin');
  run(r,'escalate');
  run(r,'decide','master');
  assert.equal(proposal.status,'Menunggu');
  assert.ok(correctionPending(db,r));
  assert.throws(()=>run(r,'confirm','cs',contact),/koreksi/);
  assert.equal(bill.credited,undefined);
  decideCorrection(db,proposal.id,true,'Sudah diperiksa','QA Master','master');
  assert.equal(bill.credited,5000);
  assert.equal(correctionPending(db,r),false);
  assert.throws(()=>run(r,'confirm','cs',contact),/berubah/);
  run(r,'reopen','cs',contact);
  run(r,'resolve','fin');
  run(r,'confirm','cs',contact);
});

test('Outstanding follow-ups accept promises as contact notes and require a cleared balance for closure',()=>{
  const {bill,add,run}=fixture();
  assert.throws(()=>add('collection',{invoiceId:'QA-2'}));
  const r=add('collection',{invoiceId:bill.id});
  run(r,'note','cs',{...contact,note:'Akan bayar besok'});
  assert.equal(r.events.at(-1).via,contact.via);
  assert.throws(()=>run(r,'resolve','fin'),/sisa/);
  bill.paid=bill.total;
  run(r,'resolve','fin');
  run(r,'confirm','cs',contact);
  assert.equal(r.status,d.statuses[3]);
});

test('Housekeeping owns cleaning execution. TR can change service owner and record external responses',()=>{
  const {add,run}=fixture();
  const r=add('cleaning');
  assert.equal(r.dept,'Housekeeping');
  assert.ok(visibleCase(r,'hk'));
  assert.throws(()=>run(r,'resolve'));
  assert.throws(()=>run(r,'resolve','eng'));
  run(r,'resolve','hk');
  assert.throws(()=>run(r,'assign','cs',{pic:'QA',due,dept:'CS'}));
  run(r,'reopen','cs',contact);
  run(r,'assign','cs',{pic:'QA Keamanan',dept:'Security',due:d.addDays(date,5)});
  assert.equal(visibleCase(r,'hk'),false);
  assert.equal(r.pic,'QA Keamanan');
  assert.equal(r.events.at(-1).due,d.addDays(date,5));
  run(r,'resolve');
  run(r,'confirm','cs',contact);
  const s=add('service');
  assert.ok(allowsCase(s,'resolve','cs'));
  const t=add('other',{dept:'Management'});
  assert.throws(()=>run(t,'assign','cs',{dept:'Finance',pic:'QA',due}));
  assert.ok(allowsCase(t,'resolve','cs'));
});

test('Developer handover acknowledgement starts follow-up. Pre-STR billing can only use actual invoices',()=>{
  const {db,add,run}=fixture();
  const pre={lot:'B-0803'};
  assert.throws(()=>add('billing',pre));
  const b=add('dispute',{...pre,invoiceId:'QA-4'});
  assert.match(b.id,/^TR/);
  assert.equal(d.isReferral(db,b),false);
  assert.throws(()=>d.referOld(db,b.id,'QA'));
  const r=add('technical',pre);
  assert.match(r.id,/^CR/);
  assert.equal(visibleCase(r,'eng'),false);
  assert.equal(db.referrals.length,1);
  assert.throws(()=>run(r,'resolve'));
  d.resolveReferral(db,r.id,{date,contact:'QA Developer',note:'Diterima'},'QA TR');
  assert.notEqual(r.status,d.statuses[3]);
  run(r,'resolve');
  run(r,'reopen','cs',contact);
  assert.equal(r.resolution.contact,'QA Developer');
  run(r,'resolve');
  run(r,'confirm','cs',contact);
  assert.equal(r.status,d.statuses[3]);
});

test('Existing reports retain their escalation through referral without duplicating the original case',()=>{
  const {db,run}=fixture();
  const old=db.requests.find(r=>!r.dept&&!r.woId);
  db.units.find(u=>u.lot===old.lot).str=false;
  run(old,'escalate');
  const cr=d.referOld(db,old.id,'QA CS');
  assert.equal(visibleCase(old,'master'),false);
  assert.equal(visibleCase(cr,'master'),true);
  assert.ok(cr.escalated);
  assert.throws(()=>run(old,'decide','master'));
  run(cr,'decide','master');
  assert.equal(cr.events.length,2);
  assert.equal(old.events.length,1);
  d.resolveReferral(db,cr.id,{date,contact:'QA Developer',note:'Diterima'},'QA TR');
  assert.equal(cr.pic,'QA Developer');
  run(cr,'resolve');
  run(cr,'confirm','cs',contact);
  assert.equal(cr.status,d.statuses[3]);
});

test('A changed invoice needs a fresh Finance response without inventing a resident contact',async()=>{
  const {caseResults,caseStep}=await import('../case-list.mjs');
  const {db,bill,add,run}=fixture();
  const r=add('dispute',{invoiceId:bill.id});
  run(r,'resolve','fin');
  assert.throws(()=>run(r,'recheck'),/belum berubah/);
  bill.paid=200;
  assert.match(caseStep(db,r,'cs'),/ulang Finance/);
  assert.ok(!caseResults(db,'cs',String,{filter:'confirm'}).includes(r.id));
  run(r,'recheck');
  assert.equal(r.status,d.statuses[2]);
  run(r,'resolve','fin');
  run(r,'confirm','cs',contact);
  assert.equal(r.status,d.statuses[3]);
});
