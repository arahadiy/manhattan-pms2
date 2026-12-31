import test from 'node:test';
import assert from 'node:assert/strict';
import {createNormalPractice} from '../normal-practice.mjs';
import {routineRows,issueMonthly,markDelivered,retractDelivery,payFull,asOf} from '../monthly.mjs';
import {unitProfile} from '../unit-profile.mjs';
import {outstanding,chargeRows,pay,reversePayment,addCharge,savePerson} from '../operations.mjs';
import {invoicePrint} from '../invoice-print.mjs';
import {can,canOpen} from '../permissions.mjs';
import {money} from '../domain.mjs';
import {syncCollections} from '../collections.mjs';
import {bonRows} from '../bon.mjs';

const finance='QA Finance', gm='QA Master';
const sent=i=>({confirmed:true,channel:'WhatsApp',recipient:i.recipient,reference:'PRIVATE-KIRIM-'+i.id});
function fixture(t){
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-31T04:00Z')});
  const db=createNormalPractice(93), {period,normal:{lot,paymentDate}}=db.practice;
  const rows=()=>routineRows(db,period);
  const selected=()=>routineRows(db,period,lot);
  const issue=(list=selected(),role='fin')=>issueMonthly(db,period,list,finance,role);
  const tr=()=>unitProfile(db,lot,'cs',String,period);
  const transfer={verified:true,reference:'PRIVATE-BANK-103',date:paymentDate};
  const previous=db.invoices.find(i=>i.lot===lot);
  const unpaid=()=>reversePayment(db,db.payments.find(p=>p.invoice===previous.id).id,'Koreksi transfer',gm);
  return {db,period,lot,rows,selected,issue,tr,transfer,previous,unpaid};
}

test('The three ready units issue once. Q7A gets exactly one combined invoice with every eligible service.',t=>{
  const {db,period,lot,rows,issue}=fixture(t);
  const available=rows();
  assert.deepEqual(available.map(r=>r.lot),db.practice.normal.lots);
  assert.ok(available.every(r=>r.group==='ready'&&r.preview.invoiceCount===1));
  assert.throws(()=>issue([available[0],available[0]]),/berbeda/);
  const invoices=issue(available);
  assert.equal(invoices.length,3);
  assert.equal(new Set(invoices.map(i=>i.id)).size,3);
  assert.equal(invoices.find(i=>i.lot==='P9B1').party,'Penyewa');
  const i=invoices.find(i=>i.lot===lot);
  assert.equal(i.kind,'MC');
  assert.equal(i.total,i.IPL+i.water+i.electricity+i.pju+770000);
  assert.equal(i.total,available.find(r=>r.lot===lot).total);
  assert.deepEqual(i.charges.map(c=>c.code).sort(),['BON-AQUA','BON-GAS','BON-LAUNDRY','HK-BULAN']);
  const printed=invoicePrint(db,i), bons=bonRows(db);
  assert.equal(bons.length,3);
  for(const b of bons){
    assert.equal(b.status,'Terbit');
    assert.equal(b.lines[0].invoice,i.id);
    assert.equal(printed.split('Bon '+b.number).length,2);
  }
  assert.ok(chargeRows(db,period,lot).every(c=>c.invoice===i.id));
  assert.ok(rows().every(r=>r.group==='unsent'&&r.complete&&r.total===r.left));
  assert.equal(syncCollections(db,asOf(db)),0);
  const posted=structuredClone(db);
  assert.throws(()=>issue(available),/berubah/);
  assert.throws(()=>issue(rows()),/berubah/);
  assert.deepEqual(db,posted);
});

test('An added service invalidates the reviewed batch, and a tenant cannot absorb owner services',t=>{
  const {db,period,rows,issue}=fixture(t);
  const reviewed=rows();
  const lot='P9B1';
  addCharge(db,{lot,period,code:'HK-GREASE',qty:1,reference:'GREASE-2'},finance);
  const before=structuredClone(db);
  assert.throws(()=>issue(reviewed),/berubah/);
  const updated=rows();
  const split=updated.find(r=>r.lot===lot);
  assert.equal(split.group,'split');
  assert.throws(()=>issue(updated),/satu per satu/);
  assert.deepEqual(db,before);
  const invoices=issue([split]);
  assert.deepEqual(invoices.map(i=>[i.kind,i.party,i.charges.length]),[['MC','Penyewa',0],['OT','Pemilik',1]]);
  assert.equal(invoices[1].total,20000);
  assert.equal(invoices[0].total+invoices[1].total,split.total);
});

test('A prior unpaid amount is a dated note. The original invoice alone retains the debt.',t=>{
  const {db,lot,selected,issue,tr,previous,unpaid,transfer}=fixture(t);
  unpaid();
  const reviewed=selected();
  pay(db,{invoice:previous.id,date:transfer.date,amount:100000,reference:'PRIVATE-PART'},finance);
  assert.throws(()=>issue(reviewed),/berubah/);
  const prior=outstanding(previous);
  const [current]=issue();
  assert.deepEqual(current.priorBalance,{amount:prior,count:1,day:asOf(db)});
  assert.equal(current.total,reviewed[0].total);
  const balance=()=>db.invoices.filter(i=>i.lot===lot).reduce((n,i)=>n+outstanding(i),0);
  assert.equal(balance(),current.total+prior);
  assert.ok(tr().includes(money(balance())));
  const printed=invoicePrint(db,current);
  assert.equal(printed.match(/Saldo 1 invoice sebelumnya/g)?.length,1);
  payFull(db,current.id,current.total,transfer,finance,'fin');
  assert.equal(balance(),prior);
  assert.equal(outstanding(previous),prior);
  assert.equal(invoicePrint(db,current),printed);
  assert.match(tr(),/Sisa periode lain/);
});

test('Prior debt is excluded for a new payer and for a disputed invoice',t=>{
  const {db,period,lot,selected,issue,previous,unpaid}=fixture(t);
  unpaid();
  db.requests.push({kind:'dispute',invoiceId:previous.id});
  assert.equal(selected()[0].prior[0].held,true);
  const clone=structuredClone(db);
  const [held]=issueMonthly(clone,period,routineRows(clone,period,lot),finance,'fin');
  assert.equal(held.priorBalance,undefined);
  db.requests.pop();
  savePerson(db,{lot,kind:'Penyewa',name:'Penyewa baru',start:period+'-01',end:period+'-31'},'QA Customer Service');
  const bills=issue();
  const tenant=bills.find(i=>i.party==='Penyewa');
  assert.equal(tenant.priorBalance,undefined);
  assert.doesNotMatch(invoicePrint(db,tenant),/Saldo 1 invoice sebelumnya/);
  assert.equal(bills.find(i=>i.party==='Pemilik').priorBalance.amount,previous.total);
});

test('Only confirmed delivery changes TR status. GM correction preserves evidence and requires a reason.',t=>{
  const {db,issue,selected,tr}=fixture(t);
  assert.match(tr(),/Belum terbit/);
  const [i]=issue();
  invoicePrint(db,i);
  assert.match(tr(),/Terbit · 0 dari 1 tercatat dikirim/);
  const mark=v=>markDelivered(db,i.id,{...sent(i),...v},finance,'fin');
  for(const invalid of [{confirmed:false},{confirmed:'true'},{channel:'Tagihan'},{recipient:'Nama lain'},{reference:'  '}])
    assert.throws(()=>mark(invalid));
  assert.equal(i.delivery,undefined);
  const log=mark();
  assert.equal(selected()[0].group,'unpaid');
  assert.match(tr(),/Terbit · 1 dari 1 tercatat dikirim/);
  assert.match(tr(),/WhatsApp · Alya Angkasa · QA Finance/);
  assert.doesNotMatch(tr(),/PRIVATE-/);
  assert.throws(()=>mark(),/sudah dicatat/);
  assert.throws(()=>retractDelivery(db,i.id,'Salah penerima',finance,'fin'));
  assert.throws(()=>retractDelivery(db,i.id,' ',gm,'master'));
  assert.deepEqual(i.delivery,log);
  retractDelivery(db,i.id,'Salah penerima',gm,'master');
  assert.equal(selected()[0].group,'unsent');
  assert.deepEqual(db.audit.at(-1).previous,log);
  assert.match(tr(),/Terbit · 0 dari 1 tercatat dikirim/);
  mark({channel:'Email'});
  assert.match(tr(),/Email · Alya Angkasa · QA Finance/);
});

test('Full payment requires a verified fresh balance and unique reference. TR sees the result only.',t=>{
  const {db,issue,selected,rows,transfer,tr}=fixture(t);
  const [bill,other]=issue(rows());
  markDelivered(db,bill.id,sent(bill),finance,'fin');
  const settle=(i,expected,values=transfer)=>payFull(db,i.id,expected,values,finance,'fin');
  assert.throws(()=>settle(bill,bill.total,{...transfer,verified:false}),/konfirmasi/);
  db.requests.push({kind:'dispute',invoiceId:bill.id});
  assert.throws(()=>settle(bill,bill.total),/sengketa/);
  db.requests.pop();
  pay(db,{invoice:bill.id,date:transfer.date,amount:100000,reference:'PRIVATE-PART'},finance);
  assert.throws(()=>settle(bill,bill.total),/sisa/);
  const due=outstanding(bill);
  assert.equal(settle(bill,due).amount,due);
  assert.equal(outstanding(bill),0);
  assert.equal(selected()[0].group,'paid');
  assert.match(tr(),/Pembayaran terakhir · 10\/12\/2026/);
  assert.doesNotMatch(tr(),/PRIVATE-|Belum dibayar|Dibayar sebagian/);
  assert.throws(()=>settle(bill,due),/sisa/);
  assert.throws(()=>settle(other,other.total),/ganda/);
  assert.equal(outstanding(other),other.total);
});

test('TR, Engineering and Housekeeping cannot issue, record deliveries or settle invoices',t=>{
  const {db,selected,issue,transfer}=fixture(t);
  const reviewed=selected();
  for(const role of ['cs','eng','hk']){
    assert.equal(canOpen(role,'monthly'),false);
    assert.equal(can(role,'delivery'),false);
    assert.throws(()=>issue(reviewed,role),/Hanya Finance/);
  }
  const [bill]=issue();
  const before=structuredClone(db);
  for(const role of ['cs','eng','hk']){
    assert.throws(()=>markDelivered(db,bill.id,sent(bill),'Staf',role),/Hanya Finance/);
    assert.throws(()=>payFull(db,bill.id,bill.total,transfer,'Staf',role),/Hanya Finance/);
  }
  assert.deepEqual(db,before);
  assert.equal(canOpen('cs','unit'),true);
});

import {exactTransfer,settleTransfer} from '../monthly.mjs';
import {recordDeposits} from '../bank.mjs';
import {invoiceNumber} from '../invoice-print.mjs';
import {saveContract,saveUnit,voidInvoice,generateDraft} from '../operations.mjs';

test('A unique full bank match settles once. Amount-only, wrong user, two candidates and older debt cannot use the shortcut.',t=>{
  const {db,issue,period,lot,unpaid}=fixture(t);
  const [i]=issue(), date=period+'-10', description=invoiceNumber(i);
  const transfer=(reference,n=i.total,text=description)=>recordDeposits(db,[{date,amount:n,reference,description:text}],finance,'fin')[0];
  const exact=()=>exactTransfer(db,i,finance,'fin');
  transfer('T01',i.total,lot);
  assert.equal(exact(),undefined);
  const bank=transfer('T02');
  assert.equal(exact().entry.id,bank.id);
  assert.throws(()=>settleTransfer(db,i.id,bank.id,'TR','cs'));
  const second=transfer('T03',i.total-1);
  assert.equal(exact(),undefined);
  db.bankEntries.pop();
  const before=structuredClone(db);
  unpaid();
  assert.equal(exact(),undefined);
  assert.throws(()=>settleTransfer(db,i.id,bank.id,finance,'fin'));
  assert.equal(outstanding(i),i.total);
  const plan=settleTransfer(before,i.id,bank.id,finance,'fin');
  assert.equal(plan.left,0);
  assert.equal(before.payments.at(-1).bankId,bank.id);
  assert.equal(outstanding(before.invoices.find(b=>b.id===i.id)),0);
  assert.throws(()=>settleTransfer(before,i.id,bank.id,finance,'fin'));
});

test('An eligible missed service from an earlier open cycle appears once with source period and is restored by a void.',t=>{
  const {db,issue,selected,lot,previous}=fixture(t);
  const period=previous.period;
  addCharge(db,{period,lot,code:'HK-GREASE',qty:1,reference:'Uji susulan'},finance);
  saveContract(db,{lot,code:'HK-BULAN',start:period+'-01',end:period+'-27'},'TR');
  const [row]=selected();
  assert.equal(row.preview.charges.length,6);
  assert.equal(row.preview.services,1340000);
  const [bill]=issue();
  assert.equal(bill.total,row.total);
  assert.match(invoicePrint(db,bill),/11\/2026/);
  assert.equal(chargeRows(db,period,lot).filter(c=>c.invoice===bill.id).length,2);
  voidInvoice(db,bill.id,'Uji pemulihan',gm);
  assert.equal(selected()[0].preview.services,1340000);
});
test('No automatic carry from a closed book, changed owner or an active service draft.',t=>{
  const {db,selected,lot,previous}=fixture(t);
  const period=previous.period;
  addCharge(db,{period,lot,code:'HK-GREASE',qty:1,reference:'Uji tertahan'},finance);
  db.monthLocks=[{period}];
  assert.equal(selected()[0].preview.services,770000);
  assert.equal(selected()[0].group,'held');
  db.monthLocks=[];
  generateDraft(db,period,[lot],finance,{scope:'ot'});
  assert.match(selected()[0].preview.reviewEarlier[0].reason,/Draf/);
  db.drafts=[];
  saveUnit(db,{lot,owner:'Budi',status:'Furnished ready'},'TR');
  assert.match(selected()[0].preview.reviewEarlier[0].reason,/pemilik/);
  assert.ok(!selected()[0].preview.charges.some(c=>c.period===period));
});
