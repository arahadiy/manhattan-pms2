import test from 'node:test';
import assert from 'node:assert/strict';
import {createPractice,practiceGuide} from '../practice.mjs';
import {billingPreview,saveMeter} from '../operations.mjs';

test('seeds vary but always include the department scenarios and critical meter cases',()=>{
  for(const when of ['2026-12-01','2026-12-31','2026-01-01','2026-02-28']){
    const start=new Date(when+'T10:00:00Z');
    const unique=new Set();
    for(const seed of [1,2,105,687,29338]){
      const db=createPractice(seed,start);
      const {cases:c,period}=db.practice;
      unique.add(c.ready);
      assert.equal(db.units.length,308);
      assert.equal(db.units.filter(u=>u.name).length,20);
      assert.equal(billingPreview(db,c.flagged,period).state,'Tinjau SPV');
      const meter=db.meters.find(r=>r.lot===c.flagged&&r.period===period);
      saveMeter(db,{lot:meter.lot,period,date:meter.date,edit:meter.id,
        e0:meter.e0/100,e1:c.correctedElectric,w0:meter.w0/100,w1:meter.w1/100},'QA SPV');
      assert.equal(billingPreview(db,c.flagged,period).state,'Siap');
      assert.equal(billingPreview(db,c.missing,period).state,'Meter belum ada');
      assert.equal(billingPreview(db,c.ready,period).state,'Siap');
      assert.match(billingPreview(db,c.rented,period).recipient,/^Latihan/);
      assert.ok(db.invoices.find(i=>i.id===c.overdue)?.paid>0);
      assert.ok(db.invoices.find(i=>i.id===c.payment));
      assert.ok(db.contracts.length>=2);
      assert.ok(db.units.filter(x=>x.name).every(x=>x.name.startsWith('Latihan ')));
      for(const role of ['cs','eng','fin','hk','master']) assert.ok(practiceGuide(db,role).steps.length>=3);
    }
    assert.ok(unique.size>1);
  }
});
