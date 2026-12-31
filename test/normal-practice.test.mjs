import test from 'node:test';
import assert from 'node:assert/strict';
import {createNormalPractice} from '../normal-practice.mjs';
import {billingPreview,outstanding,generateDraft,postDraft,pay,chargeRows} from '../operations.mjs';
import {syncCollections,collectionRows} from '../collections.mjs';
import {dateKey,dateJakarta} from '../domain.mjs';
import {bonRows} from '../bon.mjs';
import {billingCycle} from '../cycle.mjs';

test('Routine practice starts with ordinary occupied units, sent and settled last month, ready this month',t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-31T03:00Z')});
  const db=createNormalPractice(42);
  const {normal,period}=db.practice;
  assert.equal(db.units.length,308);
  assert.deepEqual(db.units.filter(u=>u.name).map(u=>u.lot),normal.lots);
  assert.equal(normal.lot,'Q7A');
  assert.equal(db.invoices.length,normal.lots.length);
  for(const i of db.invoices){
    const p=db.payments.find(x=>x.invoice===i.id);
    assert.equal(i.kind,'MC');
    assert.equal(i.scope,'all');
    assert.equal(i.period,'2026-11');
    assert.equal(i.delivery.recipient,i.recipient);
    assert.ok(i.issuedAt<i.delivery.at);
    assert.ok(i.delivery.at.slice(0,10)<=p.date&&p.date<=i.due);
    assert.equal(outstanding(i),0);
    assert.equal(billingPreview(db,i.lot,period).state,'Siap');
  }
  assert.equal(syncCollections(db),0);
  const preview=billingPreview(db,normal.lot,period);
  assert.ok(preview.IPL>0&&preview.electricity>0&&preview.water>0&&preview.pju>0);
  assert.equal(preview.services,770000);
  assert.equal(preview.issueTotal,preview.IPL+preview.electricity+preview.water+preview.pju+preview.services);
  const contract=preview.charges.find(c=>c.code==='HK-BULAN');
  assert.equal(contract.source,'Housekeeping');
  assert.equal(contract.total,550000);
  const bons=bonRows(db).sort((a,b)=>a.number.localeCompare(b.number));
  assert.ok(bons.every(b=>b.lot===normal.lot&&b.period===period&&b.status==='Belum ditagih'&&b.lines.length===1));
  assert.deepEqual(bons.map(({number,role,date,lines:[line],total})=>
    [number,role,date,line.code,line.qty,line.rate,total]),[
      ['000101/HK','hk','2026-10-21','BON-AQUA',2,20000,40000],
      ['000102/HK','hk','2026-11-08','BON-GAS',1,150000,150000],
      ['000103/TR','cs','2026-11-20','BON-LAUNDRY',2.5,12000,30000],
    ]);
  assert.equal(db.credits.length+db.creditNotes.length+db.drafts.length,0);
  const owner=db.people.find(p=>p.lot===normal.lot&&p.kind==='Pemilik');
  assert.equal(owner.members.length,2);
  assert.equal(preview.recipient,owner.name);
  const tenant=db.people.find(p=>p.kind==='Penyewa');
  assert.equal(billingPreview(db,tenant.lot,period).recipient,tenant.name);
  const request=db.requests.find(r=>r.id===normal.requestId);
  const order=db.orders.find(w=>w.id===normal.woId);
  assert.equal(request.woId,order.id);
  assert.equal(order.requestId,request.id);
  assert.equal(order.lot,normal.lot);
  assert.ok(order.staff.length&&order.dept==='Engineering'&&!order.closing);
  assert.equal(order.lines.length,0);
});


for(const [now,day,previous] of [
  ['2025-12-31T17:00:00Z','2026-01-01','2025-12'],
  ['2026-12-31T16:59:59Z','2026-12-10','2026-11'],
  ['2026-12-31T17:00:00Z','2027-01-01','2026-12'],
  ['2028-02-29T04:00:00Z','2028-02-10','2028-01'],
]){
  test('Routine billing and full payment use ordinary validations on '+now,t=>{
    t.mock.timers.enable({apis:['Date'],now:new Date(now)});
    const db=createNormalPractice(31);
    const {period,normal}=db.practice;
    assert.equal(normal.day,day);
    assert.equal(normal.paymentDate,day);
    assert.ok(day<=dateKey(dateJakarta()));
    assert.equal(previous,db.invoices[0].period);
    assert.equal(db.meters.length,normal.lots.length*2);
    for(const meter of db.meters){
      assert.equal(meter.cycle,true);
      assert.equal(meter.date,billingCycle(meter.period).meterDue);
    }
    const {start,end}=billingCycle(period);
    assert.ok(bonRows(db).every(b=>b.period===period&&b.date>=start&&b.date<=end&&b.date<=day));
    const actor='Finance Latihan';
    generateDraft(db,period,normal.lots,actor);
    const issued=postDraft(db,period,normal.lots,actor);
    assert.equal(syncCollections(db,day),0);
    for(const i of issued){
      assert.ok(i.due>=day);
      pay(db,{invoice:i.id,amount:i.total,date:normal.paymentDate,reference:'SIM-'+i.id},actor);
      assert.equal(outstanding(i),0);
    }
    assert.equal(collectionRows(db).length,0);
    assert.equal(chargeRows(db,period).filter(c=>!c.invoice).length,0);
    assert.equal(billingPreview(db,normal.lot,period).issueTotal,0);
    const fresh=createNormalPractice(31);
    assert.equal(fresh.drafts.length,0);
    assert.equal(fresh.invoices.length,normal.lots.length);
  });
}
