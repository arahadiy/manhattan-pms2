import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuildingPractice,practiceMatch} from '../building-practice.mjs';
import {bonPage,bonAction,submitBon} from '../bon-ui.mjs';
import {meterPage,meterAction,submitReading,previewReadings,openingMeter} from '../meter-entry.mjs';
import {dateLabel} from '../operations.mjs';

function exercise(t){
  t.mock.timers.enable({apis:['Date'],now:new Date('2027-01-01T03:00Z')});
  const db=createBuildingPractice(487);
  const ui=role=>({db,role,actor:'Petugas '+role,E:String,bonView:{},period:db.practice.period});
  return {db,ui,...db.practice.building};
}
const input=t=>({lot:t.lot,date:dateLabel(t.date),number:t.number,lines:[{code:t.code,qty:t.qty}]});
const csv=tasks=>'lot;date;e0;e1;w0;w1\n'+tasks.map(t=>[t.lot,dateLabel(t.date),'',t.e1,'',t.w1].join(';')).join('\n');

test('Practice sources stay within the department and month, and disappear from the entry queue after saving in any order',async t=>{
  const {db,ui,bons,meters}=exercise(t);
  const hk=()=>bonPage(ui('hk')),eng=()=>meterPage(ui('eng'));
  assert.equal((hk().match(/data-bon="task"/g)||[]).length,3);
  assert.equal((eng().match(/data-reading="task"/g)||[]).length,3);
  for(const ctx of [ui('master'),ui('fin'),{...ui('hk'),period:'2026-12'}])
    assert.doesNotMatch(bonPage(ctx),/data-bon="task"/);
  for(const ctx of [ui('master'),ui('fin'),{...ui('eng'),period:'2026-12'}])
    assert.doesNotMatch(meterPage(ctx),/data-reading="task"/);
  for(const index of [2,0,1]){
    const b=bons[index],m=meters[index];
    assert.ok(hk().includes(b.number)&&bonPage(ui('cs')).includes(dateLabel(b.date)));
    assert.ok(eng().includes('Listrik '+m.e1+' kWh')&&eng().includes('Air '+m.w1+' m³'));
    const prev=openingMeter(db,m.lot,db.practice.period);
    submitReading(db,{lot:m.lot,date:dateLabel(m.date),e0:prev.e0,w0:prev.w0,e1:m.e1,w1:m.w1},'Teknisi','eng');
    submitBon(db,input(b),'Petugas',index===2?'cs':'hk');
    assert.equal(practiceMatch(db,'eng',m),'done');
    assert.equal(practiceMatch(db,'hk',b),'done');
    assert.throws(()=>bonAction({bon:'task',key:String(index)},ui('hk')),/belum dicatat/);
    await assert.rejects(meterAction({reading:'task',key:String(index)},ui('eng')),/belum sesuai/);
  }
  assert.doesNotMatch(hk(),/data-bon="task"/);
  assert.doesNotMatch(eng(),/data-reading="task"/);
  assert.equal((hk().match(/✓ Tercatat/g)||[]).length,3);
  assert.equal((eng().match(/✓ Tercatat/g)||[]).length,3);
});

test('Ordinary HK and TR forms cannot capture a mistaken practice bon but can enter unrelated services',t=>{
  const {db,bons}=exercise(t);
  const b=bons[2],v=input(b),n=db.charges.length;
  const post=diff=>submitBon(db,{...v,...diff},'CS','cs');
  for(const bad of [
    {number:b.number.slice(1)}, {number:b.number.toLowerCase()}, {lot:bons[0].lot}, {date:bons[0].date},
    {lines:[{code:bons[0].code,qty:b.qty}]}, {lines:[{code:b.code,qty:'999'}]},
    {lines:[...v.lines,{code:'BON-SETRIKA',qty:'1'}]}
  ])assert.throws(()=>post(bad),/latihan/);
  assert.equal(db.charges.length,n);
  post({number:'000001/EXTRA',lines:[{code:'BON-SETRIKA',qty:'1,25'}]});
  assert.equal(practiceMatch(db,'hk',b),'missing');
  post({lines:[{code:b.code,qty:String(b.qty).replace(',','.')}]});
  assert.equal(practiceMatch(db,'hk',b),'done');
});

test('Manual and CSV meter practice reject wrong dates, wrong units and transcription errors before writing any data',t=>{
  const {db,meters}=exercise(t);
  const [a,b]=meters;
  const read=v=>submitReading(db,v,'Teknisi','eng');
  const stage=rows=>previewReadings(db,csv(rows),'Teknisi','eng');
  const snapshot=JSON.stringify(db);
  for(const diff of [{date:b.date},{date:'2026-12-25'},{lot:b.lot},{e1:'8888888'},{w1:'22222'}]){
    const v={...a,...diff};
    assert.throws(()=>read(v),/latihan/);
    assert.throws(()=>stage([meters[2],v]),/Baris 3/);
  }
  assert.throws(()=>read({...a,e0:'0'}),/awal/);
  assert.equal(JSON.stringify(db),snapshot);
  const {draft,saved}=stage(meters);
  assert.equal(saved.length,3);
  assert.equal(JSON.stringify(db),snapshot);
  assert.ok(meters.every(m=>practiceMatch(draft,'eng',m)==='done'));
});
