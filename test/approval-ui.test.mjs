import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../domain.mjs';
import * as o from '../operations.mjs';
import {operationHandler,operationsScreens,previewCSV} from '../operations-ui.mjs';

const lot='Q7A',period='2026-12',reason='Pemeriksaan bukti transaksi';
const setup=()=>{
 const db=o.upgrade(d.seed());
 o.saveUnit(db,{lot,owner:'Pemilik Uji',status:'Standard ready'},'QA CS');
 return db;
};
function dialogs(db){
 let form;
 const text=(key,label='',value='',opts={})=>[key,label,JSON.stringify(value),opts?.attrs].join(' ');
 const handle=operationHandler({model:o,modal:(title,body,submit,label)=>{form={title,body,submit,label};},detail:text,textarea:text,input:text,select:text,
  lot:text,options:x=>x,dateField:text,currency:d.money,E:String});
 return (action,row,role='fin',screen='approvals')=>{
  form=null;
  handle(action,row,{db,period,role,actor:({fin:'QA Finance',master:'QA Master',cs:'QA CS'})[role],screen,finish:s=>s});
  return form;
 };
}
test('GM applies one selected request at a time. Finance can read decisions and cannot authorize them',async()=>{
 const db=setup(),open=dialogs(db),queue=()=>operationsScreens.approvals.rows(db);
 const submit=component=>open('credit-save',{lot},'fin','credits').submit({lot,component,start:period,end:period,reference:'PR-12',amount:34567,reason});
 assert.throws(()=>open('credit-save',{lot},'master','credits'),/Hanya Finance/);
 assert.match(await submit('ipl'),/menunggu/);
 await submit('sf');
 assert.equal(db.credits.length,0);
 assert.equal(queue().length,2);
 const [second,first]=queue();
 assert.throws(()=>open('approval-approve',first,'fin'),/Akses/);
 assert.throws(()=>open('approval-view',first,'cs'),/Akses/);
 const modal=open('approval-approve',first,'master');
 assert.match(modal.body,/Pemeriksaan bukti transaksi/);
 assert.match(modal.body,/Q7A/);
 await modal.submit({comment:'Bukti sesuai'});
 assert.equal(db.credits.length,1);
 assert.equal(db.credits[0].component,'ipl');
 assert.equal(queue()[0].id,second.id);
 assert.throws(()=>open('approval-reject',first,'master'),/sudah diputuskan/);
 await open('approval-reject',second,'master').submit({comment:'Nominal tidak sesuai'});
 assert.equal(db.credits.length,1);
 assert.match(open('approval-view',second).body,/Nominal tidak sesuai/);
 assert.match(open('approval-view',first).body,/Disetujui/);
});
test('STR form only links existing credits, with a separate GM decision required to release billing',async()=>{
 const db=setup(),open=dialogs(db);
 o.saveHandover(db,{lot,checks:o.handoverChecks,complete:true,completed:'01/12/2026',paidDate:'01/12/2026',paidPeriod:period,advanceMonths:1},'QA CS');
 const row={lot,owner:'Pemilik Uji'},review=()=>open('verify-str',row,'fin','ipl');
 assert.doesNotMatch(review().body,/Catat prabayar|"new"/);
 await assert.rejects(review().submit({reason,creditId:'new',sfCreditId:'none'}));
 assert.equal(db.credits.length,0);
 await review().submit({reason:'Pencatatan STR tidak sesuai, belum bayar',creditId:'none',sfCreditId:'none'});
 assert.ok(o.strHold(db,lot));
 await open('approval-approve',db.approvals[0],'master').submit({});
 assert.equal(o.strHold(db,lot),null);
});
test('TR can change unit details while net and gross measurements remain protected',async()=>{
 const db=setup(),open=dialogs(db);
 const unit=o.lotOf(db,lot),{area,gross}=unit;
 const form=open('unit-edit',unit,'cs','lot-master');
 assert.match(form.body,/Luas net [^]*?readonly/);
 assert.match(form.body,/Luas gross [^]*?readonly/);
 await form.submit({area:'1',gross:'2',owner:unit.name,nop:'NOP-123'});
 assert.equal(unit.area,area);
 assert.equal(unit.gross,gross);
 assert.equal(unit.nop,'NOP-123');
 assert.throws(()=>previewCSV(db,'lot-master','lot,owner,area\nQ7A,QA,1','QA CS','cs'),/Kolom CSV/);
 await open('unit-edit',unit,'master','lot-master').submit({area:'225',gross:'230',owner:unit.name});
 assert.equal(unit.area,225);
 assert.equal(unit.gross,230);
});

test('The tower identifies each unit and legacy cluster data stays hidden and unchanged',async()=>{
 const db=setup(),open=dialogs(db),unit=o.lotOf(db,lot);
 assert.ok(unit.tower);
 assert.ok(!Object.hasOwn(unit,'cluster'));
 const labels=operationsScreens['lot-master'].columns.map(c=>c.label);
 assert.ok(labels.includes('Tower'));
 assert.doesNotMatch(labels.join(' '),/klaster|cluster/i);
 unit.cluster='Blok lama';
 for(const role of ['cs','master']){
   const form=open('unit-edit',unit,role,'lot-master');
   assert.doesNotMatch(form.body,/klaster|cluster|Blok lama/i);
   await form.submit({owner:unit.name,cluster:'Blok baru'});
   assert.equal(unit.cluster,'Blok lama');
 }
});

test('Invoice, payment and note actions on Finance screens defer balance changes until GM confirms',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-30T03:00:00Z')});
 const db=setup(),open=dialogs(db);
 o.saveMeter(db,{lot,period,date:'20/12/2026',e0:10,e1:20,w0:30,w1:40},'QA Engineering','eng');
 const [i]=o.issueMonth(db,period,[lot],'QA Finance');
 const p=o.pay(db,{invoice:i.id,date:'21/12/2026',amount:50000,reference:'SIM'},'QA Finance');
 const apply=async()=>open('approval-approve',db.approvals.at(-1),'master').submit({});
 await open('payment-reverse',p,'fin','payments').submit({reason});
 assert.equal(i.paid,50000);
 await apply();
 assert.equal(i.paid,0);
 await open('credit-note',i,'fin','debtor').submit({reason,amount:'Rp 45.000'});
 assert.equal(i.credited,0);
 await apply();
 assert.equal(i.credited,45000);
 await open('credit-note-void',db.creditNotes.at(-1),'fin','credit-notes').submit({reason});
 assert.equal(i.credited,45000);
 await apply();
 assert.equal(i.credited,0);
 await open('invoice-void',i,'fin','debtor').submit({reason});
 assert.ok(!i.voided);
 await apply();
 assert.equal(i.voided.actor,'QA Master');
});
test('IPL exceptions, waived charges and cancelled prepayments are separate GM decisions',async()=>{
 const db=setup(),open=dialogs(db);
 o.addCharge(db,{lot,period,code:'BRG-001',reference:'TEST',qty:1},'QA Finance');
 const unit=o.lotOf(db,lot);
 const c=o.saveCredit(db,{lot,start:period,end:period,reference:'CR-1',amount:9000},'QA Finance');
 await open('charge-void',o.chargeRows(db,period).find(r=>r.reference==='TEST'),'fin','charges').submit({reason});
 await open('credit-void',c,'fin','credits').submit({reason});
 await open('break-save',unit,'fin','ipl').submit({from:'01/12/2026',until:'11/12/2026',reason});
 assert.ok(!db.charges[0].voided&&!c.voided&&!unit.iplBreak);
 for(const row of db.approvals)await open('approval-approve',row,'master').submit({});
 assert.equal(db.charges[0].voided.actor,'QA Master');
 assert.equal(c.voided.actor,'QA Master');
 assert.equal(unit.iplBreak.until,'2026-12-11');
});

test('Only GM can cancel a started HK cycle, and even GM cannot remove invoiced cycles',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-22T03:00:00Z')});
 const db=setup(),open=dialogs(db);
 o.saveContract(db,{lot,code:'HK-MINGGU',start:'2026-12-01',end:'2027-02-28'},'QA CS');
 const c=db.contracts[0];
 const change=(end,role)=>open('contract-end',c,role,'hk-contracts').submit({reason,end});
 const cancel=role=>open('contract-void',c,role,'hk-contracts').submit({reason});
 await assert.rejects(cancel('cs'),/GM/);
 await assert.rejects(change('21/12/2026','cs'),/GM/);
 assert.throws(()=>o.endContract(db,c.id,{reason,end:'21/12/2026'},'QA HK','hk'),/GM/);
 assert.throws(()=>o.voidContract(db,c.id,reason,'QA Finance','fin'),/berwenang/);
 const [issued]=o.issueMonth(db,period,[lot],'QA Finance');
 assert.equal(issued.charges[0].qty,5);
 await assert.rejects(cancel('master'),/sudah ditagih/);
 await assert.rejects(change('28/12/2026','master'),/sudah ditagih/);
 await assert.rejects(change('28/12/2026','cs'),/sudah ditagih/);
 await change('29/12/2026','cs');
 assert.equal(c.end,'2026-12-29');
 assert.equal(c.endedBy,'QA CS');
 assert.equal(c.originalEnd,'2027-02-28');
 assert.ok(db.audit.at(-1).reason.includes(reason));
});

test('Monthly HK protects February month-end, permits future cancellation and records GM exceptions',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2027-02-28T03:00:00Z')});
 const db=setup(),open=dialogs(db);
 o.saveContract(db,{lot,code:'HK-BULAN',start:'2027-01-31',end:'2027-06-30'},'QA CS');
 o.saveContract(db,{lot,code:'HK-MINGGU',start:'2027-07-01',end:'2027-07-31'},'QA CS');
 const [c,future]=db.contracts;
 await open('contract-void',future,'cs','hk-contracts').submit({reason});
 assert.equal(future.voided.actor,'QA CS');
 const change=role=>open('contract-end',c,role,'hk-contracts').submit({reason,end:'27/02/2027'});
 await assert.rejects(change('cs'),/GM/);
 await assert.rejects(open('contract-void',c,'master','hk-contracts').submit({reason:'x'}),/Alasan/);
 assert.equal(c.voided,undefined);
 await change('master');
 assert.equal(c.end,'2027-02-27');
 assert.equal(c.endedBy,'QA Master');
 assert.equal(c.reason,reason);
});
