import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../domain.mjs';
import * as o from '../operations.mjs';
import {requestCorrection,decideCorrection} from '../approvals.mjs';

const lot='Q7A', period='2026-12', fin='QA Finance',gm='QA Master', reason='Koreksi untuk uji';
const propose=(db,action,input)=>requestCorrection(db,action,{reason,...input},fin,'fin');
const decide=(db,r,ok=true)=>decideCorrection(db,r.id,ok,ok?'OK':'Tidak cocok',gm,'master');
const make=t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-21T04:00:00Z')});
  const db=o.upgrade(d.seed());
  o.saveUnit(db,{lot,owner:'Pemilik uji'},'QA CS');
  o.saveMeter(db,{lot,period,date:'20/12/2026',e0:0,e1:30,w0:0,w1:3},'QA Engineering');
  return db;
};
const bill=db=>o.issueMonth(db,period,[lot],fin)[0];
const pay=(db,invoice,reference='PAY-01')=>o.pay(db,{invoice,amount:50000,date:'20/12/2026',reference},fin);
const credit={lot,component:'ipl',start:period,end:period,reference:'BUKTI-01',amount:50000};
const unchanged=db=>JSON.stringify({...db,approvals:null,audit:null});

test('Finance submits and GM reviews once with distinct actors and linked audit trail',t=>{
  const db=make(t), inv=bill(db),input={invoice:inv.id,amount:2500,reason};
  for(const role of ['cs','eng','master','hk','']){
    assert.throws(()=>requestCorrection(db,'credit-note',input,gm,role),/Finance/);
  }
  assert.throws(()=>propose(db,'credit-note',{...input,reason:'  '}),/Alasan/);
  assert.throws(()=>propose(db,'credit-note',{...input,amount:inv.total+1}),/melebihi/);
  const before=unchanged(db);
  const r=propose(db,'credit-note',input);
  assert.equal(r.status,'Menunggu');
  assert.throws(()=>propose(db,'invoice-void',{id:inv.id}),/menunggu/);
  for(const role of ['fin','eng','cs','hk',''])assert.throws(()=>decideCorrection(db,r.id,true,'',gm,role),/GM/);
  assert.throws(()=>decideCorrection(db,r.id,true,'',fin,'master'),/sendiri/);
  assert.throws(()=>decideCorrection(db,r.id,false,'',gm,'master'),/Alasan/);
  assert.equal(unchanged(db),before);
  decide(db,r,false);
  assert.equal(unchanged(db),before);
  assert.equal(r.status,'Ditolak');
  assert.throws(()=>decide(db,r),/menunggu/);
  const q=propose(db,'credit-note',input);
  const restored=o.upgrade(JSON.parse(JSON.stringify(db)));
  const done=decide(restored,q);
  assert.equal(done.status,'Disetujui');
  assert.equal(done.decidedBy,gm);
  assert.equal(restored.creditNotes.length,1);
  assert.equal(restored.invoices.find(i=>i.id===inv.id).credited,2500);
  assert.ok(restored.audit.some(a=>a.approvalId===q.id&&a.actor===gm));
  assert.throws(()=>decide(restored,q),/menunggu/);
  const voidNote=propose(restored,'credit-note-void',{id:restored.creditNotes[0].id});
  assert.equal(restored.creditNotes[0].voided,undefined);
  decide(restored,voidNote);
  assert.equal(restored.invoices.find(i=>i.id===inv.id).credited,0);
});

test('A changed invoice, request payload or displayed amount invalidates approval without ledger writes',t=>{
  const db=make(t), inv=bill(db), r=propose(db,'credit-note',{invoice:inv.id,amount:1000});
  const check=()=>{
    const before=structuredClone(db);
    assert.throws(()=>decide(db,r),/berubah/);
    assert.deepEqual(db,before);
  };
  r.amount=10000;check();r.amount=1000;
  r.payload.amount='2000';check();r.payload.amount='1000';
  assert.throws(()=>pay(db,inv.id),/menunggu/);
  inv.paid+=100;check();inv.paid-=100;
  decide(db,r,false);
  assert.equal(db.creditNotes.length,0);
});

test('References resist cosmetic duplication and only an approved payment reversal reopens debt',t=>{
  const db=make(t), inv=bill(db), txn=pay(db,inv.id);
  assert.throws(()=>pay(db,inv.id,' paY 01 '),/ganda/);
  const r=propose(db,'payment-reverse',{id:txn.id});
  assert.equal(inv.paid,txn.amount);
  assert.equal(txn.voided,undefined);
  decide(db,r);
  assert.equal(inv.paid,0);
  assert.equal(txn.voided.actor,gm);
  assert.equal(txn.voided.reason,reason);
});

test('Split cancellation locks every debtor and restores prepaid credits only on approval',t=>{
  const db=make(t);
  o.savePerson(db,{lot,kind:'Penyewa',name:'Penyewa uji',start:period+'-16',end:'2027-02-28'},'QA CS');
  const prepaid=o.saveCredit(db,credit,fin);
  const all=o.issueMonth(db,period,[lot],fin);
  assert.equal(all.length,2);
  const before=unchanged(db);
  const r=propose(db,'invoice-void',{id:all[1].id});
  assert.equal(r.amount,all[0].total+all[1].total);
  assert.ok(all.every(i=>r.detail.includes(i.id)));
  assert.throws(()=>propose(db,'invoice-void',{id:all[0].id}),/menunggu/);
  assert.equal(unchanged(db),before);
  decide(db,r);
  assert.ok(all.every(i=>i.voided?.actor===gm));
  assert.equal(prepaid.balance,prepaid.amount);
});

test('Prepayments, IPL breaks and every STR reconciliation wait for GM approval',t=>{
  const db=make(t);
  const r=propose(db,'break-save',{lot,from:period+'-01',until:period+'-04'});
  assert.equal(o.lotOf(db,lot).iplBreak,undefined);
  decide(db,r);
  assert.equal(o.lotOf(db,lot).iplBreak.until,period+'-04');
  const c=propose(db,'credit-save',credit);
  assert.throws(()=>propose(db,'credit-save',{...credit,reference:'BUKTI 01'}),/menunggu/);
  assert.equal(db.credits.length,0);
  decide(db,c);
  const prepaid=db.credits.at(-1);
  o.saveHandover(db,{lot,checks:o.handoverChecks,complete:true,completed:'01/12/2026',paidPeriod:period,advanceMonths:1},'QA CS');
  assert.throws(()=>propose(db,'verify-str',{lot,creditId:'new',sfCreditId:'none'}),/ditemukan/);
  const verify=propose(db,'verify-str',{lot,creditId:prepaid.id,sfCreditId:'none'});
  assert.ok(o.strHold(db,lot));
  assert.throws(()=>propose(db,'credit-void',{id:prepaid.id}),/menunggu/);
  decide(db,verify);
  assert.equal(o.strHold(db,lot),null);
  const cancel=propose(db,'credit-void',{id:prepaid.id});
  assert.equal(prepaid.voided,undefined);
  decide(db,cancel);
  assert.ok(o.strHold(db,lot));
  const none=propose(db,'verify-str',{lot,creditId:'none',sfCreditId:'none'});
  assert.ok(o.strHold(db,lot));
  decide(db,none);
  assert.equal(o.strHold(db,lot),null);
});

test('Pending work cannot be billed by reference and all charge waivers are staged',t=>{
  const db=make(t);
  const line={id:'L1',code:'BRG-001',description:'Uji',qty:1,price:50000,billable:true};
  const order={id:'EX8888',type:'EX',lot,closing:{closeDate:'20/12/2026'},awaitingConfirmation:true,lines:[line]};
  db.orders.push(order);
  const charge={lot,period,code:'BRG-001',qty:'1',reference:'ex 8888'};
  assert.throws(()=>o.addCharge(db,charge,fin),/otomatis/);
  assert.equal(o.chargeRows(db,period,lot).length,0);
  order.awaitingConfirmation=false;
  o.addCharge(db,{...charge,reference:'SERV-01'},fin);
  assert.throws(()=>o.addCharge(db,{...charge,reference:'serv 01'},fin),/referensi/);
  o.saveContract(db,{lot,code:'HK-BULAN',start:'2026-12-01',end:'2027-01-31'},'QA CS');
  const rows=o.chargeRows(db,period,lot);
  assert.equal(rows.length,3);
  for(const row of rows){
    const before=unchanged(db);
    const r=propose(db,'charge-void',{id:row.id,period});
    assert.equal(unchanged(db),before);
    decide(db,r);
    assert.equal(o.chargeRows(db,period,lot).find(x=>x.id===row.id).voided.actor,gm);
  }
  assert.throws(()=>o.addCharge(db,charge,fin),/otomatis/);
});
