import test from 'node:test';
import assert from 'node:assert/strict';
import {billingCycle,invoicePeriod} from '../cycle.mjs';
import {createBuildingPractice,practiceMatch} from '../building-practice.mjs';
import {bonRows,saveBon} from '../bon.mjs';
import {submitReading,openingMeter} from '../meter-entry.mjs';
import {buildingRun,issueBuilding} from '../monthly.mjs';
import {invoicePrint} from '../invoice-print.mjs';
import {submitDepartment,departmentStatus} from '../readiness.mjs';

const hk='QA Housekeeping',eng='QA Engineering',fin='QA Finance';
const recordBon=(db,t)=>saveBon(db,{lot:t.lot,date:t.date,number:t.number,lines:[{code:t.code,qty:t.qty}]},hk,'hk');
const recordMeter=(db,t)=>submitReading(db,t,eng,'eng');

function fixture(t,now='2026-12-31T17:01Z',seed=31){
  t.mock.timers.enable({apis:['Date'],now:new Date(now)});
  return createBuildingPractice(seed);
}

test('A fresh full-building exercise has standing meter baselines and only six open input tasks',t=>{
  const db=fixture(t),{period,building:{day,bons,meters}}=db.practice;
  assert.equal(period,'2027-01');
  assert.equal(day,'2027-01-01');
  assert.equal(db.units.length,308);
  assert.ok(db.units.every(u=>u.name&&u.str&&u.area>0));
  assert.equal(db.invoices.length+db.payments.length+db.approvals.length+db.drafts.length,0);
  assert.equal(db.meters.filter(m=>m.period===billingCycle(period).sourcePeriod).length,308);
  assert.equal(db.meters.filter(m=>m.period===period).length,305);
  assert.ok(db.meters.every(m=>m.cycle&&!m.flags.length));
  assert.deepEqual(bons.map(t=>t.lot),['Q7A','Q8A','P9B1']);
  assert.deepEqual(meters.map(t=>t.lot),bons.map(t=>t.lot));
  assert.deepEqual(bons.map(t=>t.code),['BON-AQUA','BON-GAS','BON-LAUNDRY']);
  assert.equal(new Set(bons.map(t=>t.date)).size,3);
  assert.equal(new Set(meters.map(t=>t.date)).size,3);
  for(const bon of bons){
    assert.match(bon.number,/^0\d{5}\/HK$/);
    assert.equal(invoicePeriod(bon.date),period);
    assert.equal(practiceMatch(db,'hk',bon),'missing');
  }
  for(const r of meters){
    assert.equal(invoicePeriod(r.date,'meter'),period);
    assert.ok(r.date>='2026-12-16'&&r.date<='2026-12-20');
    assert.equal(practiceMatch(db,'eng',r),'missing');
    const prior=openingMeter(db,r.lot,period);
    assert.equal(prior.e0,r.e0);
    assert.equal(prior.w0,r.w0);
    assert.ok(Number(r.e1)>Number(r.e0)&&Number(r.w1)>Number(r.w0));
  }
  const services=bonRows(db);
  assert.ok(services.some(b=>b.lines.length>1));
  const cancelled=services.filter(b=>b.status==='Dibatalkan');
  assert.equal(cancelled.length,1);
  assert.equal(cancelled[0].total,0);
  assert.match(cancelled[0].reason,/rusak/);
  assert.ok(services.every(b=>b.period===period&&['Dibatalkan','Belum ditagih'].includes(b.status)));
  assert.ok(new Set(services.map(b=>b.lot)).size<305);
  assert.equal(new Set(services.map(b=>b.number)).size,services.length);
});

test('Dates stay within the intended cycle at leap-year rollover and random exercises change the slips',t=>{
  const db=fixture(t,'2028-03-31T17:01:00Z',0);
  assert.equal(db.practice.period,'2028-04');
  const one=db.practice.building;
  assert.deepEqual(one,createBuildingPractice(0).practice.building);
  const two=createBuildingPractice(634).practice.building;
  assert.notDeepEqual(one.bons.map(t=>t.number),two.bons.map(t=>t.number));
  assert.notDeepEqual(one.bons.map(t=>t.date),two.bons.map(t=>t.date));
  assert.notDeepEqual(one.meters.map(t=>t.e1),two.meters.map(t=>t.e1));
  for(const task of [...one.bons,...one.meters,...two.bons,...two.meters]){
    assert.ok(task.date>='2028-02-21'&&task.date<='2028-03-20');
    assert.equal(invoicePeriod(task.date),db.practice.period);
  }
});

test('A mismatched source never completes a task, even after reload or a partial correction',t=>{
  const db=fixture(t),{bons,meters}=db.practice.building;
  recordBon(db,{...bons[0],number:bons[0].number.toLowerCase()});
  recordBon(db,{...bons[1],qty:'8'});
  recordBon(db,{...bons[2],qty:bons[2].qty.replace(',','.')});
  recordMeter(db,meters[0]);
  recordMeter(db,meters[1]);
  // Simulate stale input from a prior saved exercise, bypassing field-level checks.
  const restored=JSON.parse(JSON.stringify(db));
  const reading=task=>restored.meters.find(r=>r.lot===task.lot&&r.period===db.practice.period);
  reading(meters[0]).e1+=100;
  reading(meters[1]).date='2026-12-15';
  assert.deepEqual(bons.map(b=>practiceMatch(restored,'hk',b)),['wrong','wrong','done']);
  assert.deepEqual(meters.map(m=>practiceMatch(restored,'eng',m)),['wrong','wrong','missing']);
  const row=reading(meters[0]);
  submitReading(restored,meters[0],eng,'eng',row.id);
  assert.equal(practiceMatch(restored,'eng',meters[0]),'done');
  assert.equal(practiceMatch(restored,'eng',meters[1]),'wrong');
  restored.charges.find(c=>c.bonNumber===bons[2].number).voided={actor:'GM Latihan'};
  assert.equal(practiceMatch(restored,'hk',bons[2]),'missing');
});

test('Engineering can start first, HK can enter receipts out of order, then Finance can issue 308 invoices once',t=>{
  const db=fixture(t),{period,building:{bons,meters}}=db.practice;
  for(const team of ['hk','eng'])assert.equal(departmentStatus(db,period,team).missing.length,3);
  for(const m of meters.toReversed())recordMeter(db,m);
  assert.ok(meters.every(m=>practiceMatch(db,'eng',m)==='done'));
  assert.ok(bons.every(b=>practiceMatch(db,'hk',b)==='missing'));
  submitDepartment(db,period,eng,'eng',{});
  for(const b of bons.toSorted((a,b)=>b.date.localeCompare(a.date)))recordBon(db,b);
  assert.ok(bons.every(b=>practiceMatch(db,'hk',b)==='done'));
  const count=bonRows(db).filter(b=>b.status!=='Dibatalkan').length;
  submitDepartment(db,period,hk,'hk',{count});
  const restored=JSON.parse(JSON.stringify(db));
  for(const team of ['hk','eng'])assert.equal(departmentStatus(restored,period,team).ready.length,308);
  const {rows,token,amount,ready}=buildingRun(restored,period);
  assert.equal(ready.length,308);
  assert.equal(rows.length,308);
  assert.ok(rows.every(r=>r.group==='ready'&&r.preview.invoiceCount===1));
  const issued=issueBuilding(restored,period,token,fin,'fin');
  assert.equal(issued.length,308);
  assert.equal(issued.reduce((sum,i)=>sum+i.total,0),amount);
  assert.ok(issued.every(i=>i.issuedAt.startsWith(db.practice.building.day)));
  assert.equal(new Set(issued.map(i=>i.lot)).size,308);
  assert.ok(issued.every(i=>i.IPL>0&&i.water>0&&i.electricity>0));
  for(const t of bons){
    const invoice=issued.find(i=>i.lot===t.lot);
    assert.equal(invoice.charges.length,1);
    assert.equal(invoice.charges[0].bonNumber,t.number);
    assert.ok(invoicePrint(restored,invoice).includes('Bon '+t.number));
  }
  assert.ok(bonRows(restored).every(b=>b.status==='Terbit'||b.status==='Dibatalkan'&&b.total===0));
  assert.throws(()=>issueBuilding(restored,period,token,fin,'fin'));
  assert.equal(restored.invoices.length,308);
  const size=JSON.stringify(restored).length;
  assert.ok(size<3_500_000);
  t.diagnostic('Serialized practice after issuance: '+size+' characters');
});
