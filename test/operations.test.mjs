import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { randomBytes } from 'node:crypto';
import * as d from '../domain.mjs';
import * as o from '../operations.mjs';
import { previewCSV, stringifyCSV } from '../operations-ui.mjs';

const reset=()=>o.upgrade(d.seed(new Date('2026-12-03T08:00:00Z')));
const actor='QA Finance';
const unit={lot:'Q 7 A',owner:'Pemilik Contoh',status:'Standard ready'};
test('migration preserves seeded orders and search handles tower, floor, type and separators',()=>{
 const db=reset(), units=o.inventory();
 assert.equal(units.length,308);
 assert.equal(db.units.length,312);
 assert.ok(db.orders.some(x=>x.id==='EX0002'));
 assert.equal(units.filter(u=>o.unitSearch(u,'7')).length,12);
 assert.equal(units.filter(u=>o.unitSearch(u,'P 7')).length,6);
 for(const query of ['Q7A','q-7a','Queen 7 A']) assert.equal(units.filter(u=>o.unitSearch(u,query))[0].lot,'Q7A');
 assert.equal(o.lotOf(db,'Q29BA1').lot,'Q29Ba1');
 assert.ok(units.filter(u=>o.unitSearch(u,'B')).every(u=>u.type.startsWith('B')));
 assert.equal(o.upgrade(db).units.length,312);
 assert.equal(d.addRequest(db,{lot:'P-28-B1’',date:'03/12/2026',name:'QA',reporter:'Pemilik',category:'Plumbing',via:'Phone'}).lot,"P28B1'");
});

test('tenancy, owner history and handover validate before saving',()=>{
 const db=reset();
 o.saveUnit(db,unit,actor);
 o.saveUnit(db,{...unit,owner:'Nama Berikutnya'},actor);
 assert.equal(db.ownership[0].name,'Pemilik Contoh');
 const resident={lot:'Q7A',kind:'Penyewa',name:'Penyewa Contoh',start:'2026-12-01',end:'2027-01-31',household:'Anak Demo'};
 const first=o.savePerson(db,resident,actor);
 assert.throws(()=>o.savePerson(db,{...resident,name:'Uji tumpang tindih'},actor),/bertumpang/);
 o.endPerson(db,first.id,'2026-12-03',actor);
 assert.equal(o.activePerson(first,'2026-12-04'),false);
 o.saveHandover(db,{lot:'Q7A',invite:true,invited:'01/12/2026'},actor);
 assert.throws(()=>o.saveHandover(db,{lot:'Q7A',complete:true,completed:'02/12/2026',checks:[]},actor),/checklist/);
 o.saveHandover(db,{lot:'Q7A',complete:true,completed:'02/12/2026',checks:o.handoverChecks},actor);
 assert.equal(o.lotOf(db,'Q7A').str,true);
 assert.equal(o.lotOf(db,'Q7A').strDate,'2026-12-02');
});
test('meter hold and billing snapshots, renter recipient, IPL credit and payment checks',()=>{
 const db=reset();
 o.saveUnit(db,unit,actor);
 o.savePerson(db,{lot:'Q7A',kind:'Penyewa',name:'Penyewa Contoh',start:'2026-12-01',end:'2027-01-31'},actor);
 const period='2026-12';
 const reading={lot:'Q7A',period,date:'03/12/2026',e0:'0',e1:'3200',w0:'0',w1:'0.57'};
 const meter=o.saveMeter(db,reading,actor);
 assert.equal(o.billingPreview(db,'Q7A',period).state,'Tinjau SPV');
 assert.throws(()=>o.saveMeter(db,reading,actor),/sudah ada/);
 o.saveMeter(db,{...reading,edit:meter.id,e1:'320'},actor);
 o.saveCredit(db,{lot:'Q7A',start:period,end:period,amount:'5000',reference:'QA-IPL'},actor);
 o.saveBreak(db,{lot:'Q7A',from:'2026-12-01',until:'2026-12-16'},actor);
 o.saveRates(db,{lot:'Q7A',period:'2027-01',ipl:'18000',sf:'1000'},actor);
 o.addCharge(db,{lot:'Q7A',period,code:'BRG-001',qty:2,reference:'QA-WO'},actor);
 const bill=o.billingPreview(db,'Q7A',period);
 assert.equal(bill.recipient,'Penyewa Contoh');
 assert.equal(bill.due,'2026-12-20');
 assert.equal(bill.IPL,Math.round(3871175*15/31));
 assert.equal(bill.credit,5000);
 assert.equal(bill.water,4076);
 assert.equal(bill.electricity,598400);
 assert.equal(o.rateFor(db,'Q7A',period).ipl,17500);
 const [invoice,service]=o.issueMonth(db,period,['Q7A'],actor);
 assert.equal(invoice.kind,'MC');
 assert.equal(service.kind,'OT');
 assert.equal(service.recipient,'Pemilik Contoh');
 assert.throws(()=>o.issueMonth(db,period,['Q7A'],actor),/Pilih tagihan/);
 assert.throws(()=>o.saveMeter(db,reading,actor),/terkunci/);
 o.pay(db,{invoice:invoice.id,reference:'QA-BANK',amount:'100000',date:'01/12/2026'},actor);
 assert.equal(invoice.paid,100000);
 assert.throws(()=>o.pay(db,{invoice:invoice.id,reference:'QA-BANK',amount:'1',date:'01/12/2026'},actor),/ganda/);
});
test('CSV checks the entire table before mutating the current state',()=>{
 const db=reset();
 assert.throws(()=>previewCSV(db,'lot-master','lot,owner\r\nQ 7A,"Demo, Satu"\r\nQ13A,Invalid',actor),/Baris 3/);
 assert.equal(o.lotOf(db,'Q7A').name,'');
 const checked=previewCSV(db,'lot-master','\uFEFFlot;owner\r\nQ 7A;"Demo, Satu"',actor);
 assert.equal(checked.count,1);
 assert.equal(o.lotOf(checked.draft,'Q7A').name,'Demo, Satu');
 assert.match(stringifyCSV([['=1+1']]),/"'=1\+1"/);
});
test('room state is isolated and stale concurrent writes fail',async t=>{
 const server=spawn(process.execPath,['server.mjs'],{cwd:new URL('../',import.meta.url),env:{...process.env,PORT:'4194'},stdio:'ignore'});
 t.after(()=>server.kill());
 const base='http://127.0.0.1:4194', room=base+'/api/demo-room', key=randomBytes(32).toString('hex'), other=randomBytes(32).toString('hex');
 for(let i=0;i<40;i++){try{if((await fetch(base)).ok)break;}catch{}await setTimeout(50);}
 const state=reset();
 async function call(code,method='GET',data){
  const r=await fetch(room,{method,headers:{Authorization:'Bearer '+code,'X-PMS-Workflow':'6','Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});
  return [r.status,await r.json()];
 }
 assert.equal((await call('invalid'))[0],401);
 assert.equal((await call(other))[0],404);
 const [created,info]=await call(key,'POST',{state,revision:0});
 assert.equal(created,201);
 assert.equal(info.revision,1);
 const changed=structuredClone(state);
 o.saveUnit(changed,unit,actor);
 const concurrent=await Promise.all([call(key,'PUT',{state:changed,revision:1}),call(key,'PUT',{state,revision:1})]);
 assert.deepEqual(concurrent.map(r=>r[0]).sort(),[200,409]);
 assert.equal((await call(key))[1].revision,2);
 assert.equal((await call(other))[0],404);
});
