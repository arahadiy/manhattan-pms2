import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuildingPractice} from '../building-practice.mjs';
import {seed} from '../domain.mjs';
import {billingCycle} from '../cycle.mjs';
import {saveBon} from '../bon.mjs';
import {submitReading} from '../meter-entry.mjs';
import {requestCorrection,decideCorrection} from '../approvals.mjs';
import {enableReports,submitDepartment,departmentStatus} from '../readiness.mjs';
import {buildingRun,issueBuilding,issueMonthly,routineRows} from '../monthly.mjs';
import {generateDraft,postDraft,issueRoutine,inventory,upgrade,saveUnit,saveRates} from '../operations.mjs';
import {syncCollections} from '../collections.mjs';

const finance='QA Finance',eng='QA Engineering',hk='QA Housekeeping',gm='QA Master';
const lot='P7A', manual=['P9B1','Q7A','Q8A'];
const lots=rows=>rows.map(r=>r.lot).sort();
const count=(db,p)=>new Set(db.charges.filter(c=>c.bonId&&!c.voided&&c.period===p).map(c=>c.bonId)).size;
const submitHK=(db,p)=>submitDepartment(db,p,hk,'hk',{count:count(db,p)});
const submitEng=(db,p)=>submitDepartment(db,p,eng,'eng',{});
const issue=(db,p,plan)=>issueBuilding(db,p,plan.token,finance,'fin');

function fixture(t,signed=true){
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-31T04:00Z')});
  const db=createBuildingPractice(314),p=db.practice.period;
  if(signed){submitHK(db,p);submitEng(db,p);}
  return {db,p,run:()=>buildingRun(db,p)};
}
function unchanged(db,action){
  const before=JSON.stringify(db);
  assert.throws(action,e=>e instanceof Error&&!(e instanceof TypeError)&&!(e instanceof ReferenceError));
  assert.ok(JSON.stringify(db)===before,'A rejected action must leave the ledger, handoffs and audit unchanged');
}
function extraBon(db,p,number='000287/EXTRA'){
  return saveBon(db,{lot,date:billingCycle(p).end,number,
    lines:[{code:'BON-AQUA',qty:2},{code:'BON-GAS',qty:1}]},'QA TR','cs');
}
function editMeter(db,p,change=1){
  const m=db.meters.find(m=>m.lot===lot&&m.period===p);
  return submitReading(db,{lot,date:m.date,e0:m.e0/100,e1:m.e1/100+change,w0:m.w0/100,w1:m.w1/100},eng,'eng',m.id);
}
function partition(plan){
  const all=[...plan.ready,...plan.held,...plan.waiting,...plan.complete];
  assert.deepEqual(lots(all),lots(inventory()),'Every physical unit belongs to exactly one group');
}
function onlyLotChanged(before,after){
  assert.ok(before.ready.some(r=>r.lot===lot));
  assert.deepEqual(lots(after.ready),lots(before.ready.filter(r=>r.lot!==lot)));
  partition(after);
}

test('A handoff counts physical tickets, including TR and multiple services, and requires the responsible department',t=>{
  const {db,p,run}=fixture(t,false);
  const before=run();
  partition(before);
  assert.equal(before.ready.length,0);
  const n=count(db,p);
  extraBon(db,p);
  assert.equal(count(db,p),n+1);
  assert.ok(db.charges.length>n+1);
  for(const role of ['fin','cs','guest']){
    unchanged(db,()=>submitDepartment(db,p,finance,role,{count:n+1}));
  }
  unchanged(db,()=>submitDepartment(db,p,' ','hk',{count:n+1}));
  unchanged(db,()=>submitDepartment(db,p,hk,'hk',{count:n}));
  unchanged(db,()=>submitDepartment(db,p,hk,'hk',{count:db.charges.length}));
  submitHK(db,p);
  assert.equal(run().ready.length,0);
  submitEng(db,p);
  const plan=run();
  partition(plan);
  assert.equal(plan.ready.length,305);
  assert.deepEqual(lots([...plan.held,...plan.waiting]),manual);
  assert.equal(buildingRun(db,billingCycle(p).sourcePeriod).ready.length,0);
  for(const role of ['hk','cs','eng']){
    unchanged(db,()=>issueBuilding(db,p,plan.token,eng,role));
  }
});

test('An extra TR ticket reopens only its unit and invalidates a reviewed building run even after re-signing',t=>{
  const {db,p,run}=fixture(t);
  const original=run();
  assert.equal(original.ready.length,305);
  const first=original.ready.find(r=>r.lot===lot);
  const ticket=extraBon(db,p);
  onlyLotChanged(original,run());
  unchanged(db,()=>issue(db,p,original));
  unchanged(db,()=>issueMonthly(db,p,[first],finance,'fin'));
  unchanged(db,()=>issueRoutine(db,p,[lot],finance,'fin'));
  submitHK(db,p);
  const next=run();
  assert.deepEqual(lots(next.ready),lots(original.ready));
  assert.equal(next.ready.find(r=>r.lot===lot).total,first.total+ticket.total);
  unchanged(db,()=>issue(db,p,original));
});

test('An ordinary correction to a meter reopens that unit without requiring HK to submit again',t=>{
  const {db,p,run}=fixture(t);
  const first=run();
  const changed=editMeter(db,p);
  assert.equal(changed.flags.length,0);
  onlyLotChanged(first,run());
  unchanged(db,()=>issue(db,p,first));
  unchanged(db,()=>issueRoutine(db,p,[lot],finance,'fin'));
  submitEng(db,p);
  const next=run();
  assert.deepEqual(lots(next.ready),lots(first.ready));
  assert.ok(next.ready.find(r=>r.lot===lot).total>first.ready.find(r=>r.lot===lot).total);
  unchanged(db,()=>issue(db,p,first));
});

test('A GM request blocks billing immediately, and an approved bon cancellation requires a fresh HK check',t=>{
  const {db,p,run}=fixture(t,false);
  const ticket=extraBon(db,p);
  submitEng(db,p);
  submitHK(db,p);
  const original=run();
  const line=db.charges.find(c=>c.bonId===ticket.id);
  const request=requestCorrection(db,'charge-void',{id:line.id,period:p,reason:'Salah salin dari bon fisik'},finance,'fin');
  const pending=run();
  onlyLotChanged(original,pending);
  assert.match(pending.held.find(r=>r.lot===lot)?.reason||'',/GM/);
  unchanged(db,()=>issue(db,p,original));
  unchanged(db,()=>issueRoutine(db,p,[lot],finance,'fin'));
  decideCorrection(db,request.id,true,'Sesuai bukti',gm,'master');
  onlyLotChanged(original,run());
  submitHK(db,p);
  const checked=run();
  assert.equal(checked.ready.length,305);
  assert.equal(checked.ready.find(r=>r.lot===lot).total,original.ready.find(r=>r.lot===lot).total-line.total);
});

test('One building action issues only ready units, then a rerun issues exactly the resolved exceptions',t=>{
  const {db,p,run}=fixture(t);
  const plan=run();
  const invoices=issue(db,p,plan);
  assert.equal(invoices.length,305);
  assert.deepEqual(lots(invoices),lots(plan.ready));
  assert.ok(invoices.every(i=>!i.delivery&&i.period===p));
  assert.equal(invoices.reduce((s,i)=>s+i.total,0),plan.ready.reduce((s,r)=>s+r.total,0));
  const after=run();
  partition(after);
  assert.equal(after.complete.length,305);
  assert.equal(after.ready.length,0);
  unchanged(db,()=>issue(db,p,plan));
  const {bons,meters}=db.practice.building;
  for(const {lot,number,date,code,qty} of bons)saveBon(db,{lot,number,date,lines:[{code,qty}]},hk,'hk');
  for(const task of meters)submitReading(db,task,eng,'eng');
  assert.equal(run().ready.length,0);
  submitEng(db,p);
  assert.equal(run().ready.length,0);
  submitHK(db,p);
  const rest=run();
  assert.deepEqual(lots(rest.ready),manual);
  assert.equal(rest.complete.length,305);
  const last=issue(db,p,rest);
  assert.deepEqual(lots(last),manual);
  assert.equal(new Set([...invoices,...last].map(i=>i.id)).size,308);
  assert.deepEqual(lots(db.invoices.filter(i=>i.period===p&&!i.voided)),lots(inventory()));
  unchanged(db,()=>issue(db,p,rest));
  const done=run();
  partition(done);
  assert.equal(done.complete.length,308);
  assert.equal(syncCollections(db),0,'A practice run in the simulated issue month should not create instant arrears');
});

test('WE and OT each require their own handoff. A standalone IPL draft is independent.',t=>{
  const {db,p}=fixture(t,false);
  extraBon(db,p);
  const draft=(state,scope)=>generateDraft(state,p,[lot],finance,{scope});
  const post=(state,scope)=>postDraft(state,p,[lot],finance,{scope});
  for(const scope of ['we','ot','all'])unchanged(db,()=>draft(db,scope));
  const iplOnly=structuredClone(db);
  draft(iplOnly,'ipl');
  assert.equal(post(iplOnly,'ipl').length,1);
  for(const scope of ['we','ot']){
    const state=structuredClone(db);
    (scope==='we'?submitEng:submitHK)(state,p);
    unchanged(state,()=>draft(state,'all'));
    unchanged(state,()=>draft(state,scope==='we'?'ot':'we'));
    draft(state,scope);
    assert.equal(post(state,scope).length,1);
  }
});

test('A previously reviewed split or combined draft cannot post if its source handoff was withdrawn',t=>{
  const {db,p}=fixture(t,false);
  extraBon(db,p);
  submitEng(db,p);
  submitHK(db,p);
  for(const scope of ['we','ot','all']){
    const state=structuredClone(db);
    generateDraft(state,p,[lot],finance,{scope});
    if(scope==='we'){
      // Re-saving the same values produces new evidence, even if the amount is unchanged.
      editMeter(state,p,0);
      assert.deepEqual(departmentStatus(state,p,'eng').changed,[lot]);
    }else{
      // Excluding a unit should block even if all charges and prices remain identical.
      submitDepartment(state,p,hk,'hk',{count:count(state,p),exclude:'P 7A'});
      assert.ok(departmentStatus(state,p,'hk').report.exceptions[lot]);
    }
    unchanged(state,()=>postDraft(state,p,[lot],finance,{scope}));
  }
});

test('A known gap in the HK book is isolated, and a meter anomaly cannot be cleared by resubmitting',t=>{
  const {db,p,run}=fixture(t,false);
  unchanged(db,()=>submitDepartment(db,p,hk,'hk',{count:count(db,p),exclude:'P7A, UNKNOWN'}));
  submitDepartment(db,p,hk,'hk',{count:count(db,p),exclude:'P7A'});
  submitEng(db,p);
  const plan=run();
  partition(plan);
  assert.equal(plan.ready.length,304);
  assert.ok(plan.held.find(r=>r.lot===lot).reason.includes('Bon'));
  submitHK(db,p);
  assert.equal(run().ready.length,305);
  const changed=editMeter(db,p,3000);
  assert.ok(changed.flags.length);
  submitEng(db,p);
  const status=departmentStatus(db,p,'eng');
  assert.ok(status.missing.some(r=>r.lot===lot));
  assert.equal(run().ready.length,304);
  unchanged(db,()=>issueRoutine(db,p,[lot],finance,'fin'));
});

test('Cutoff, physical scope and saved signoffs survive storage and a building run with legacy records',t=>{
  const {db,p,run}=fixture(t);
  const next='2027-02';
  unchanged(db,()=>submitDepartment(db,next,hk,'hk',{count:0}));
  unchanged(db,()=>submitDepartment(db,next,eng,'eng',{}));
  db.units.push({...db.units.find(u=>u.lot===lot),lot:'A-0101'});
  const first=run();
  partition(first);
  assert.equal(first.hk.total,308);
  assert.equal(first.eng.total,308);
  const restored=JSON.parse(JSON.stringify(db));
  const after=buildingRun(restored,p);
  assert.equal(after.ready.length,305);
  assert.deepEqual(lots(after.ready),lots(first.ready));
  assert.equal(after.amount,first.amount);
  for(const k of ['hk','eng']){
    const status=departmentStatus(restored,p,k);
    assert.equal(status.ready.length,305);
    assert.deepEqual(lots(status.missing),manual);
    assert.equal(status.changed.length,0);
  }
  assert.equal(routineRows(restored,p,'A-0101').length,1);
  assert.ok(!after.rows.some(r=>r.lot==='A-0101'));
});

test('Outside practice, 307 unregistered units stay visible. A one-unit run must still check HK zero and the exact amount',t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-31T04:00Z')});
  const p='2026-12',db=enableReports(upgrade(seed()));
  saveUnit(db,{lot,owner:'Pemilik Uji',status:'Standard ready'},'QA TR');
  submitReading(db,{lot,date:billingCycle(p).meterDue,e0:1000,e1:1150,w0:230,w1:241},eng,'eng');
  submitEng(db,p);
  assert.equal(buildingRun(db,p).ready.length,0);
  unchanged(db,()=>submitDepartment(db,p,hk,'hk',{}));
  assert.equal(count(db,p),0);
  submitHK(db,p);
  const plan=buildingRun(db,p);
  partition(plan);
  assert.equal(plan.held.length,307);
  assert.deepEqual(lots(plan.ready),[lot]);
  saveRates(db,{lot,period:p,ipl:18100},gm);
  unchanged(db,()=>issue(db,p,plan));
  const updated=buildingRun(db,p);
  assert.ok(updated.amount>plan.amount);
  const [invoice]=issue(db,p,updated);
  assert.equal(invoice.lot,lot);
  assert.equal(invoice.total,updated.amount);
  assert.equal(buildingRun(db,p).complete.length,1);
  unchanged(db,()=>issue(db,p,updated));
});
