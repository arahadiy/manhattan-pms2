import test from 'node:test';
import assert from 'node:assert/strict';
import {upgrade,saveUnit,confirmMeter,issueRoutine,routinePreview} from '../operations.mjs';
import {openingMeter,submitReading,previewReadings,meterAction,meterPage,meterHome} from '../meter-entry.mjs';

const source={lot:'Q7A',date:'20/11/2026',e0:'100',e1:'201,25',w0:'10',w1:'15,5'};
const header='lot;date;e0;e1;w0;w1\r\n';
const manual=(db,v={},key)=>submitReading(db,{...source,...v},'Petugas','eng',key);
const csv=(db,rows)=>previewReadings(db,header+rows,'Petugas','eng');
const ui=db=>({db,role:'eng',actor:'Petugas',E:String,period:'2026-12'});
function setup(t){
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-31T03:00:00Z')});
  const db=upgrade({units:[],requests:[],orders:[],items:[]});
  saveUnit(db,{lot:'Q7A',owner:'QA',status:'Standard ready'},'TR');
  return db;
}

test('Engineering readings drive monthly utility lines and lock when issued',t=>{
  const db=setup(t);
  assert.equal(openingMeter(db,'Q7A','2026-12'),null);
  const row=manual(db);
  assert.deepEqual([row.period,row.date,row.cycle],['2026-12','2026-11-20',true]);
  assert.deepEqual(openingMeter(db,'q-7a','2027-01'),{period:'2026-12',e0:'201,25',w0:'15,5'});
  assert.throws(()=>manual(db),/sudah ada/);
  assert.throws(()=>manual(db,{date:'21/11/2026'},row.id),/semula/);
  const corrected=manual(db,{e1:'201'},row.id);
  assert.equal(corrected.history[0].e1,20125);
  const [bill]=issueRoutine(db,'2026-12',['Q7A'],'Finance','fin');
  assert.equal(bill.electricity,101*bill.tariffs.electricity);
  assert.equal(bill.water,5.5*bill.tariffs.water);
  assert.ok(bill.IPL>0);
  assert.throws(()=>manual(db,{},row.id),/terkunci/);
  assert.doesNotMatch(meterPage(ui(db)),/data-reading="edit"/);
});

test('CSV carries forward readings even out of order, respects cutoff and does not write during preview',t=>{
  const db=setup(t),before=structuredClone(db);
  const {draft,saved}=csv(db,'Q7A;2026-11-21;;244,5;;22\nQ-7-A;20/11/2026;100;201,25;10;15,5');
  assert.deepEqual(db,before);
  assert.deepEqual(saved.map(r=>r.period),['2027-01','2026-12']);
  assert.deepEqual([saved[0].e0,saved[0].w0,saved[0].e1],[20125,1550,24450]);
  assert.equal(draft.meters.length,2);
  assert.equal(routinePreview(draft,'Q7A','2026-12').ready,true);
  const next=csv(draft,'Q7A;21/12/2026;;255;;25');
  assert.equal(next.saved[0].period,'2027-02');
  assert.equal(next.saved[0].e0,24450);
  assert.equal(draft.meters.length,2);
});

test('CSV rejects an incomplete baseline, repeats, malformed files and misplaced billing months atomically',t=>{
  const db=setup(t),before=structuredClone(db),first='Q7A;20/11/2026;100;201,25;10;15,5\n';
  assert.throws(()=>csv(db,'Q7A;20/11/2026;;200;10;13'),/awal/);
  assert.throws(()=>csv(db,first+'q7a;15/11/2026;100;200;10;13'),/Baris 3.*ganda/);
  assert.throws(()=>csv(db,first+'Q7A;21/11/2026;;160;;23'),/Baris 3.*kurang/);
  assert.throws(()=>csv(db,first+'Q7A;31/11/2026;;222;;23'),/Baris 3.*tanggal/);
  assert.throws(()=>csv(db,first+'Q7A;01/01/2027;;222;;23'),/Baris 3.*hari ini/);
  assert.throws(()=>previewReadings(db,'lot,date,e0,e1,w0,w1,period\nQ7A,20/11/2026,0,1,2,3,2026-11','Petugas','eng'),/12\/2026/);
  assert.deepEqual(db,before);
});

test('Flagged usage puts billing on hold until independent confirmation',async t=>{
  const db=setup(t);
  const row=manual(db,{e1:'2222'});
  assert.equal(routinePreview(db,'Q7A',row.period).ready,false);
  assert.match(meterPage(ui(db)),/Perlu tinjauan/);
  assert.doesNotMatch(meterPage(ui(db)),/data-reading="review"/);
  await assert.rejects(meterAction({reading:'review',key:row.id},ui(db)),/sendiri/);
  assert.match(meterPage({...ui(db),role:'master',actor:'GM'}),/data-reading="review"/);
  confirmMeter(db,row.id,'Sudah cocok dengan foto meter','GM','master');
  assert.equal(routinePreview(db,'Q7A',row.period).ready,true);
});

test('Other departments cannot write readings or view the Engineering controls',async t=>{
  const db=setup(t);
  assert.match(meterHome(ui(db)),/Catat meter/);
  for(const role of ['tr','fin','hk']){
    const ctx={...ui(db),role};
    assert.equal(meterHome(ctx),'');
    assert.equal(meterPage(ctx),'');
    await assert.rejects(meterAction({reading:'new'},ctx),/Engineering/);
    assert.throws(()=>submitReading(db,source,'A',role),/Engineering/);
    assert.throws(()=>previewReadings(db,header,'A',role),/Engineering/);
  }
  assert.equal(db.meters.length,0);
});

test('Engineering history offers a shortcut until that unit has a reading',t=>{
  const db=setup(t);
  assert.match(meterPage(ui(db)),/data-key="2026-12" data-lot="Q7A"/);
  manual(db);
  assert.doesNotMatch(meterPage(ui(db)),/data-key="2026-12" data-lot="Q7A"/);
  assert.match(meterPage(ui(db)),/data-reading="edit" data-key="Q7A\|2026-12"/);
});

test('A building-wide import stages two complete months without writing to the live ledger',t=>{
  const db=setup(t);
  const csvRows=['20/11/2026;100;200;10;15','20/12/2026;;300;;20'].map(data=>
    db.units.map(u=>u.lot+';'+data).join('\n')).join('\n');
  const {draft,saved}=csv(db,csvRows);
  assert.equal(saved.length,616);
  assert.equal(draft.meters.length,616);
  assert.equal(draft.audit.length,db.audit.length+616);
  assert.ok(saved.every(m=>m.flags.length===0&&m.e1-m.e0===10000&&m.w1-m.w0===500));
  assert.deepEqual(db.meters,[]);
});
