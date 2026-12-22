import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../domain.mjs';
import * as o from '../operations.mjs';
import {operationsScreens} from '../operations-ui.mjs';

const actor = 'QA Master';
const setup = () => o.upgrade(d.seed());
test('switching greasetrap to a single price clears stale per-type prices and affects new charges only', () => {
  const db = setup();
  const code = 'HK-GREASE';
  const item = {code,description:'Pencucian greasetrap',group:'Cleaning',quantityUnit:'kali'};
  const tiered = {...item,byType:true,rateAP:35000,rateB:25000,rateBA:30000,rateCE:22000,rateDS:20000};
  assert.throws(()=>d.saveItem(db,{...tiered,rateAP:''},code),/Tarif tipe A\/P/);
  d.saveItem(db,tiered,code);
  o.addCharge(db,{lot:"P28B1'",period:'2026-12',code,reference:'QA-1',qty:2},actor);
  const saved = d.saveItem(db,{...tiered,byType:false,price:28000},code);
  o.addCharge(db,{lot:'P30Ba1',period:'2026-12',code,reference:'QA-2',qty:1},actor);
  assert.equal(saved.ratesByType,null);
  assert.deepEqual(db.charges.map(x=>x.total),[60000,28000]);
});

test('Housekeeping offers active packages and saves their terms even when the catalogue changes', () => {
  const db = setup();
  const code = 'HK-BULAN';
  assert.ok(o.contractPackages(db).some(p=>p.code===code));
  o.saveContract(db,{lot:'P25C2',code,start:'2026-12-01',end:'2026-12-31'},actor);
  const prior = db.contracts[0];
  assert.throws(()=>o.saveContract(db,{lot:'P25C2',code,start:'2026-12-31',end:'2027-01-15'},actor),/bertumpang tindih/);
  d.saveItem(db,{...db.items.find(i=>i.code===code),price:650000,quota:9,active:false},code);
  assert.ok(!o.contractPackages(db).some(p=>p.code===code));
  assert.deepEqual([prior.rate,prior.quota],[550000,8]);
  assert.throws(()=>o.addCharge(db,{lot:'P25C2',code,period:'2026-12',reference:'QA',qty:1},actor),/katalog/);
});

test('rates cover both towers and independently schedule IPL and SF without changing prior periods', () => {
  const db = setup();
  const rows = operationsScreens['unit-rates'].rows(db,'2026-12');
  assert.equal(rows.length,308);
  assert.equal(rows.find(r=>r.lot==='P25C2').area,115.15);
  assert.ok(rows.some(r=>r.lot==="Q28B1'"));
  assert.ok(rows.some(r=>r.lot==='P30E1'));
  assert.ok(rows.every(r=>r.rate.ipl===17500));
  o.saveRates(db,{lot:'Q7A',period:'2026-12',ipl:18000,sf:1000},actor);
  o.saveRates(db,{lot:'*',period:'2026-12',ipl:19000},actor);
  o.saveRates(db,{lot:'Q7A',period:'2026-12',sf:2000},actor);
  assert.deepEqual(o.rateFor(db,'Q7A','2026-12'),{ipl:18000,sf:2000},'the unit rate wins over the later all-unit rate');
  o.saveRates(db,{lot:'*',period:'2027-01',ipl:20000},actor);
  assert.deepEqual(o.rateFor(db,'Q7A','2027-01'),{ipl:20000,sf:2000},'a newer period still replaces an older unit rate');
  assert.deepEqual(o.rateFor(db,'P7A','2026-12'),{ipl:19000,sf:0});
  assert.deepEqual(o.rateFor(db,'Q7A','2026-11'),{ipl:17500,sf:0});
});

test('renter dates clamp to month end and family stays available in ownership history', () => {
  assert.equal(o.leaseEnd('31/01/2028',1),'2028-02-29');
  const db = setup();
  const owner = o.savePerson(db,{lot:'Q7A',name:'QA Owner',kind:'Pemilik',start:'2026-01-01'},actor);
  o.addMember(db,owner.id,{name:'QA Member',relation:'Anak'},actor);
  o.endPerson(db,owner.id,'2026-02-01',actor,'Pindah');
  assert.equal(db.ownership[0].reason,'Pindah');
  assert.equal(owner.members[0].name,'QA Member');
  assert.equal(owner.endedBy,actor);
  assert.equal(o.lotOf(db,'Q7A').name,'');
});

test('closed WO duration measures the actual work instead of time since ticket creation', () => {
  const duration = d.duration({date:'01/12/2026',closing:{
    startDate:'03/12/2026',startTime:'11:15',closeDate:'03/12/2026',closeTime:'11:38',
  }});
  assert.equal(duration.text,'23 Menit');
});
