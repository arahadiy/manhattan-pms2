import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../domain.mjs';
import * as o from '../operations.mjs';
import {monthlyReport} from '../collections.mjs';
import {invoicePrint} from '../invoice-print.mjs';
import {invoiceLines} from '../operations-ui.mjs';
import {requestCorrection,decideCorrection} from '../approvals.mjs';

const lot='Q7A',other='P7A',period='2026-12',actor='Finance Uji';
const read=(db,lot,e1=200)=>o.saveMeter(db,{lot,period,date:'10/12/2026',e0:100,e1,w0:20,w1:25},'Engineering');
const charge=(db,lot,reference='Ref-1')=>o.addCharge(db,{lot,period,code:'BRG-001',qty:2,reference},actor);
const view=(db,lot='Q7A')=>o.routinePreview(db,lot,period);
const issue=(db,lots=[lot],role='fin')=>o.issueRoutine(db,period,lots,actor,role);
function fixture(t){
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-14T05:00:00Z')});
 const db=o.upgrade(seed());
 for(const l of [lot,other])o.saveUnit(db,{lot:l,owner:'Pemilik '+l,status:'Standard ready'},actor);
 read(db,lot);
 charge(db,lot);
 return db;
}
function unchanged(db,op,error){
 const before=structuredClone(db);
 assert.throws(op,error);
 assert.deepEqual(db,before);
}
test('One owner gets one reconciled, printable MC. Voiding restores service availability and the prepaid balance',t=>{
 const db=fixture(t);
 o.saveContract(db,{lot,start:period+'-01',end:period+'-31',code:'HK-BULAN'},'CS');
 db.orders.push({lot,id:'WO-1',type:'EX',closing:{closeDate:'11/12/2026'},lines:[
   {id:'1',description:'Uji perbaikan',code:'JS-001',qty:1,price:125000},
   {id:'2',description:'Dibebaskan',code:'JS-002',qty:1,price:1000,waived:{reason:'Bebas'}},
 ]});
 db.orders.push({lot,id:'WO-2',type:'EX',lines:[{id:'2',description:'Belum selesai',qty:1,price:200000}]});
 const credit=o.saveCredit(db,{lot,start:period,end:period,amount:20000,reference:'Prabayar'},actor);
 const pre=view(db);
 assert.ok(pre.ready&&pre.combined&&!pre.multiple);
 assert.equal(pre.services,90000+125000+550000);
 assert.deepEqual(view(o.billingByLot(db).get(lot)),pre);
 const [bill]=issue(db);
 assert.equal(db.invoices.length,1);
 assert.equal(bill.kind,'MC');
 assert.equal(bill.total,pre.issueTotal);
 assert.equal(bill.total,bill.IPL+bill.electricity+bill.water+pre.services-credit.amount);
 assert.equal(credit.balance,0);
 assert.deepEqual(db.drafts[0].invoices,[bill.id]);
 assert.equal(bill.draftId,db.drafts[0].id);
 assert.equal(bill.charges.length,3);
 assert.equal(invoiceLines(bill).reduce((n,[,amount])=>n+amount,0),bill.total);
 assert.match(invoicePrint(db,bill),/Uji perbaikan/);
 assert.equal(monthlyReport(db,period).billed,bill.total);
 assert.equal(view(db).services,pre.services);
 const component=scope=>o.billingPreview(db,lot,period,{scope});
 assert.equal(component('ot').issuedTotal,pre.services);
 assert.equal(component('ot').issuedTotal+component('ipl').issuedTotal+component('we').issuedTotal,bill.total);
 assert.equal(view(db).total,bill.total);
 assert.ok(o.chargeRows(db,period,lot).filter(c=>!c.voided).every(c=>c.invoice===bill.id));
 unchanged(db,()=>issue(db),/terbit/);
 assert.throws(()=>o.voidCharge(db,bill.charges[0].id,period,'Uji pembatalan',actor),/sudah terbit/);
 const correction=requestCorrection(db,'invoice-void',{id:bill.id,reason:'Uji pembatalan'},actor,'fin');
 decideCorrection(db,correction.id,true,'Koreksi','GM','master');
 assert.equal(credit.balance,credit.amount);
 assert.ok(view(db).ready);
 const [next]=issue(db);
 assert.notEqual(next.id,bill.id);
 assert.equal(next.total,bill.total);
 assert.equal(next.charges.length,3);
 assert.equal(credit.balance,0);
});
test('A single incoming batch cannot silently omit units, issue only services, or leave drafts',t=>{
 const db=fixture(t);
 charge(db,other);
 assert.equal(view(db,other).ready,false);
 assert.match(view(db,other).reason,/Meter/);
 assert.equal(o.billingPreview(db,other,period).state,'Siap');
 unchanged(db,()=>issue(db,[lot,other]),/Meter/);
 unchanged(db,()=>issue(db,[lot,'Q 7 A']),/lebih dari satu/);
 for(const role of ['cs','hk','eng',''])unchanged(db,()=>issue(db,[lot],role),/Finance/);
 const reading=read(db,other,3500);
 unchanged(db,()=>issue(db,[lot,other]),/Tinjau/);
 o.confirmMeter(db,reading.id,'Cocok dengan bukti meter','GM','master');
 const bills=o.issueRoutine(db,period,[lot,other],'GM','master');
 assert.equal(bills.length,2);
 assert.equal(new Set(bills.map(b=>b.id)).size,2);
 assert.equal(db.drafts.filter(d=>d.postedAt).length,2);
 assert.equal(monthlyReport(db,period).billed,bills[0].total+bills[1].total);
});
test('Same-named tenant and owner never share one bill. A partial month keeps all debtor shares.',t=>{
 const db=fixture(t);
 read(db,other);
 for(const l of [lot,other])o.savePerson(db,{lot:l,kind:'Penyewa',name:'Pemilik '+l,start:l===lot?'2026-12-01':'2026-12-11',end:'2027-01-31'},'CS');
 assert.ok(view(db).multiple&&!view(db).combined);
 assert.equal(view(db).invoiceCount,2);
 assert.equal(view(db,other).invoiceCount,2);
 const [tenant,owner,first,second]=issue(db,[lot,other]);
 assert.deepEqual([tenant.party,owner.party],['Penyewa','Pemilik']);
 assert.equal(tenant.charges.length,0);
 assert.equal(owner.kind,'OT');
 assert.equal(owner.total,90000);
 assert.deepEqual(first.split,[first.id,second.id]);
 assert.equal(first.days+second.days,31);
});
test('Current draft, partial post, STR, GM review, pending TR and closed month require attention',t=>{
 const db=fixture(t);
 const hold=error=>unchanged(db,()=>issue(db),error);
 db.monthLocks=[{period}];hold(/ditutup/);db.monthLocks=[];
 db.orders.push({id:'EX-test',lot,type:'EX',awaitingConfirmation:true,closing:{closeDate:'10/12/2026'},lines:[{price:125000,qty:1}]});
 hold(/konfirmasi TR/);db.orders.pop();
 const correction=requestCorrection(db,'charge-void',{id:db.charges[0].id,period,reason:'Uji koreksi'},actor,'fin');
 hold(/menunggu GM/);
 decideCorrection(db,correction.id,false,'Tetap tagih','GM','master');
 for(const scope of ['all','ot','we','ipl']){
   o.generateDraft(db,period,[lot],actor,{scope});
   hold(/Draf/);
   o.undoDraft(db,period,[lot],'Uji penarikan',actor,{scope});
 }
 o.generateDraft(db,period,[lot],actor,{scope:'ipl'});
 const [partial]=o.postDraft(db,period,[lot],actor,{scope:'ipl'});
 hold(/terbit/);
 o.voidInvoice(db,partial.id,'Koreksi awal',actor);
 o.saveHandover(db,{lot,checks:o.handoverChecks,complete:true,completed:'01/12/2026',paidDate:'01/12/2026',paidPeriod:period,advanceMonths:3},'CS');
 hold(/STR/);
});
test('Supplemental service invoice after combined billing covers only new items',t=>{
 const db=fixture(t);
 const [initial]=issue(db);
 charge(db,lot,'Layanan baru');
 unchanged(db,()=>issue(db),/susulan/);
 const opts={scope:'ot'};
 const viewOT=()=>o.billingPreview(db,lot,period,opts);
 assert.equal(viewOT().issueTotal,90000);
 o.generateDraft(db,period,[lot],actor,opts);
 const [extra]=o.postDraft(db,period,[lot],actor,opts);
 assert.equal(extra.total,90000);
 assert.equal(extra.charges[0].reference,'Layanan baru');
 assert.equal(viewOT().total,180000);
 assert.equal(view(db).services,180000);
 assert.equal(view(db).total,initial.total+extra.total);
});
