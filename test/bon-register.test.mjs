import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../domain.mjs';
import {addCharge,chargeRows,generateDraft,issueRoutine,postDraft,saveMeter,saveUnit,upgrade} from '../operations.mjs';
import {bonRows,saveBon} from '../bon.mjs';
import {cancelBlankBon,registerStatus,setBookRange} from '../bon-register.mjs';
import {requestCorrection,decideCorrection} from '../approvals.mjs';
import {closePeriod} from '../periods.mjs';
import {departmentStatus,enableReports,submitDepartment} from '../readiness.mjs';
import {buildingRun,issueBuilding} from '../monthly.mjs';
import {invoicePrint} from '../invoice-print.mjs';

const lot='Q7A',other='P7A',period='2027-01',date='2026-12-20';
const hk='Petugas HK',tr='Petugas TR',fin='Petugas Finance',gm='GM',eng='Engineering';
const aqua={code:'BON-AQUA',qty:2},gas={code:'BON-GAS',qty:1};
const reason='Kertas sobek sebelum dipakai';
function fixture(t){
  t.mock.timers.enable({apis:['Date'],now:new Date('2027-02-02T06:00Z')});
  const db=enableReports(upgrade(seed()));
  for(const l of [lot,other])saveUnit(db,{lot:l,owner:'Pemilik '+l,status:'Standard ready'},tr);
  return db;
}
const enter=(db,number,extra={},role='hk')=>saveBon(db,{date,lot,number,lines:[aqua],...extra},role==='cs'?tr:hk,role);
const cancel=(db,number,extra={})=>cancelBlankBon(db,{number,date,reason,...extra},hk,'hk');
const range=(db,first,last)=>setBookRange(db,{period,first,last},hk,'hk');
const book=db=>registerStatus(db,period);
const gaps=db=>book(db).series.flatMap(s=>s.gaps.map(g=>[g.first,g.last,g.count])).sort();
const submit=(db,count)=>submitDepartment(db,period,hk,'hk',{count});
const proposeNumber=(db,bon,number)=>requestCorrection(db,'bon-number',{
  id:bon.id,period:bon.period,number,reason:'Nomor salah salin dari bon fisik'
},fin,'fin');
const proposeRange=(db,first,last)=>requestCorrection(db,'bon-range',{
  id:book(db).series.find(s=>s.declared).bookFirst,period,first,last,reason:'Sesuaikan dengan halaman buku fisik'
},fin,'fin');
const approve=(db,request)=>decideCorrection(db,request.id,true,'Bukti diperiksa',gm,'master');
function meters(db){
  for(const l of [lot,other])saveMeter(db,{lot:l,period,cycle:true,date,e0:200,e1:330,w0:55,w1:63},eng,'eng');
  submitDepartment(db,period,eng,'eng');
}
function blocked(db,action){
  const before=structuredClone(db);
  assert.throws(action,e=>e instanceof Error&&!(e instanceof TypeError)&&!(e instanceof ReferenceError));
  assert.deepEqual(db,before,'Rejected actions must not consume numbers, alter signoffs or post to the ledger');
}

test('HK and TR share the same book across units. Each physical ticket counts once, even out of order.',t=>{
  const db=fixture(t);
  enter(db,'000125/HK',{lot:other},'cs');
  enter(db,'000123/HK',{date:'29/11/2026',lines:[aqua,gas]});
  enter(db,'TR-0045',{lot:other});
  enter(db,'TR-0041');
  enter(db,'000124/LAUNDRY');
  assert.equal(book(db).active,5);
  assert.equal(book(db).cancelled,0);
  assert.equal(book(db).missing,4);
  assert.deepEqual(gaps(db),[['000124/HK','000124/HK',1],['TR-0042','TR-0044',3]]);
  enter(db,'000124/HK',{date:'01/12/2026'},'cs');
  cancel(db,'TR-0043');
  assert.deepEqual(gaps(db),[['TR-0042','TR-0042',1],['TR-0044','TR-0044',1]]);
  assert.equal(book(db).missing,2);
  assert.equal(book(db).active,6);
  assert.equal(book(db).cancelled,1);
  assert.deepEqual(book(upgrade(JSON.parse(JSON.stringify(db)))),book(db));
});

test('Plain and year-prefixed books use compact gap ranges and flag references with no serial',t=>{
  const db=fixture(t);
  for(const number of ['00000001','90000000','HK/2026/0008','HK/2026/0010','HK/2025/0017','MANUAL'])enter(db,number);
  assert.deepEqual(book(db).untracked,['MANUAL']);
  assert.deepEqual(gaps(db),[['00000002','89999999',89999998],['HK/2026/0009','HK/2026/0009',1]]);
  assert.equal(book(db).active,6);
  blocked(db,()=>submit(db,6));
});

test('Explicit opening and closing numbers expose missing edges. A smaller range cannot hide them.',t=>{
  const db=fixture(t);
  enter(db,'000123/HK');
  enter(db,'000124/HK');
  assert.equal(book(db).missing,0);
  range(db,'000122/HK','000125/HK');
  assert.ok(book(db).series[0].declared);
  assert.deepEqual(gaps(db),[['000122/HK','000122/HK',1],['000125/HK','000125/HK',1]]);
  blocked(db,()=>range(db,'000123/HK','000124/HK'));
  blocked(db,()=>submit(db,2));
  cancel(db,'000122/HK',{date:'2026-11-22'});
  enter(db,'000125/HK');
  assert.equal(book(db).missing,0);
  blocked(db,()=>submit(db,4));
  submit(db,3);
  assert.ok(departmentStatus(db,period,'hk').complete);
});

test('An amended book or a new cancelled slip requires fresh HK confirmation even if the active count stays unchanged',t=>{
  const db=fixture(t);
  meters(db);
  enter(db,'0123');
  submit(db,1);
  assert.equal(buildingRun(db,period).ready.length,2);
  range(db,'0123','0123');
  assert.equal(buildingRun(db,period).ready.length,0);
  submit(db,1);
  cancel(db,'0124');
  assert.equal(book(db).missing,0);
  assert.ok(book(db).issues.length);
  blocked(db,()=>submit(db,1));
  range(db,'0123','0124');
  submit(db,1);
  assert.equal(buildingRun(db,period).ready.length,2);
  cancel(db,'G-01');
  assert.equal(book(db).issues.length,0);
  assert.equal(buildingRun(db,period).ready.length,0);
  submit(db,1);
  assert.equal(buildingRun(db,period).ready.length,2);
});

test('HK must declare a coherent series and range for an open invoice month',t=>{
  const db=fixture(t);
  for(const role of ['eng','fin','master','cs',''])blocked(db,()=>setBookRange(db,{period,first:'A001',last:'A005'},tr,role));
  for(const [first,last] of [['A005','A001'],['A001','B003'],['A001',''],['X','Y']])blocked(db,()=>range(db,first,last));
  range(db,'B001','B002');
  cancel(db,'B001');
  blocked(db,()=>closePeriod(db,period,'Buku diperiksa',fin,'fin'));
  cancel(db,'B002');
  submit(db,0);
  closePeriod(db,period,'Buku diperiksa',fin,'fin');
  blocked(db,()=>range(db,'A001','A003'));
  blocked(db,()=>cancel(db,'A001'));
  assert.equal(cancel(db,'A001',{date:'2026-12-21'}).period,'2027-02');
});

test('The last number from the prior month, including a spoiled slip, anchors the next sequence',t=>{
  const db=fixture(t);
  enter(db,'000099/HK',{date:'2026-11-18'});
  cancel(db,'000100/HK',{date:'2026-11-20'});
  enter(db,'000102/HK',{date:'2026-11-21',lot:other},'cs');
  assert.equal(registerStatus(db,'2026-12').missing,0);
  assert.deepEqual(gaps(db),[['000101/HK','000101/HK',1]]);
  blocked(db,()=>submit(db,1));
  cancel(db,'000101/HK',{date:'2026-11-21'});
  assert.equal(book(db).missing,0);
  assert.equal(book(db).cancelled,1);
  submit(db,1);
});

test('Blank cancellations require HK, date and reason and preserve the exact number without any unit charge',t=>{
  const db=fixture(t),number='000123/HK';
  const rec={number,date,reason};
  for(const role of ['eng','fin','master','cs',''])blocked(db,()=>cancelBlankBon(db,rec,tr,role));
  blocked(db,()=>cancelBlankBon(db,rec,'   ','hk'));
  for(const invalid of [{reason:''},{reason:'   '},{date:'2027-02-03'},{date:'2026-11-31'},{lot:'UNKNOWN'},
    {number:''},{number:123},{number:' 000123/HK'},{number:'000123/HK\n'}])blocked(db,()=>cancel(db,number,invalid));
  const before=db.audit.length,ledger=chargeRows(db,period);
  const saved=cancel(db,number);
  assert.deepEqual([saved.number,saved.date,saved.period],[number,date,period]);
  assert.ok(db.audit.length>before);
  assert.equal(db.charges.length,0);
  assert.deepEqual(chargeRows(db,period),ledger);
  const [row]=bonRows(db);
  assert.equal(row.number,number);
  assert.equal(row.reason,reason);
  assert.equal(row.actor,hk);
  assert.equal(row.status,'Dibatalkan');
  assert.ok(!row.lot);
  assert.deepEqual(row.lines,[]);
  assert.equal(row.total,0);
  assert.equal(book(db).active,0);
  assert.equal(book(db).cancelled,1);
  const next=cancel(db,'000124/HK',{lot:other});
  assert.equal(bonRows(db).find(b=>b.number===next.number).lot,other);
  meters(db);submit(db,0);
  const [invoice]=issueRoutine(db,period,[other],fin,'fin');
  assert.equal(invoice.charges?.length||0,0);
  assert.doesNotMatch(invoicePrint(db,invoice),/00012[34]\/HK|Kertas sobek/);
});

test('A cancellation cannot be reused or substituted for an existing bon or manual charge',t=>{
  const db=fixture(t);
  const manual=reference=>addCharge(db,{lot:other,code:'BRG-001',period,reference,qty:1},fin);
  cancel(db,'000123/HK');
  for(const ref of ['000123/HK','000123 hk','０００１２３＿ＨＫ','123/HK']){
    blocked(db,()=>cancel(db,ref,{date:'2026-12-21',lot:other}));
    blocked(db,()=>enter(db,ref,{date:'2026-12-21',lot:other},'cs'));
    blocked(db,()=>manual(ref));
  }
  enter(db,'000124/HK',{lines:[aqua,gas]});
  blocked(db,()=>cancel(db,'000124/HK'));
  manual('REF-12');
  blocked(db,()=>cancel(db,'REF-12'));
});

test('GM-approved cancellation retains reasons. Only the last voided line changes the physical ticket count.',t=>{
  const db=fixture(t);
  enter(db,'000123/HK',{lines:[aqua,gas]});
  enter(db,'000124/HK');
  const target=db.charges.filter(c=>c.bonNumber==='000123/HK');
  for(const [index,line] of target.entries()){
    const why='Retur barang sesuai bukti '+(index+1);
    const request=requestCorrection(db,'charge-void',{id:line.id,period,reason:why},fin,'fin');
    assert.equal(book(db).active,2);
    assert.equal(book(db).cancelled,0);
    decideCorrection(db,request.id,true,'Bukti sesuai',gm,'master');
    const history=bonRows(db).find(b=>b.number===line.bonNumber);
    assert.equal(history.lines.find(x=>x.id===line.id).voidReason,why);
    assert.equal(book(db).cancelled,index);
    assert.equal(book(db).active,2-index);
    assert.equal(book(db).missing,0);
  }
  assert.equal(bonRows(db).find(b=>b.number==='000123/HK').status,'Dibatalkan');
  blocked(db,()=>enter(db,'000123/HK',{lot:other}));
  blocked(db,()=>cancel(db,'000123/HK'));
  blocked(db,()=>addCharge(db,{period,lot:other,code:'BRG-001',reference:'000123/HK',qty:1},fin));
  submit(db,1);
});

test('A new unexplained gap after HK submission blocks billing even on a different unit until it is reconciled',t=>{
  const db=fixture(t);
  meters(db);
  enter(db,'000123/HK');
  submit(db,1);
  const original=buildingRun(db,period);
  assert.equal(original.ready.length,2);
  const drafted=structuredClone(db);
  generateDraft(drafted,period,[lot],fin,{scope:'ot'});
  for(const ledger of [db,drafted])enter(ledger,'000125/HK',{lot:other},'cs');
  assert.equal(book(db).missing,1);
  assert.equal(buildingRun(db,period).ready.length,0);
  blocked(db,()=>submit(db,2));
  blocked(db,()=>issueBuilding(db,period,original.token,fin,'fin'));
  blocked(db,()=>issueRoutine(db,period,[lot],fin,'fin'));
  blocked(drafted,()=>postDraft(drafted,period,[lot],fin,{scope:'ot'}));
  cancel(db,'000124/HK');
  submit(db,2);
  const [invoice]=issueRoutine(db,period,[other],fin,'fin');
  assert.equal(invoice.charges.length,1);
  assert.equal(invoice.charges[0].bonNumber,'000125/HK');
  const frozen=invoicePrint(db,invoice);
  blocked(db,()=>cancel(db,'000125/HK'));
  assert.equal(invoicePrint(db,invoice),frozen);
});

test('GM can correct a miscopied number on all unbilled lines. HK must confirm the affected unit again.',t=>{
  const db=fixture(t),number='000123/HK';
  meters(db);
  const bon=enter(db,'000132/HK',{lines:[aqua,gas]},'cs');
  submit(db,1);
  const original=structuredClone(db.charges);
  assert.equal(original.length,2);
  const request=proposeNumber(db,bon,number);
  assert.deepEqual(db.charges,original);
  blocked(db,()=>submit(db,1));
  blocked(db,()=>issueRoutine(db,period,[lot],fin,'fin'));
  blocked(db,()=>decideCorrection(db,request.id,true,'',fin,'master'));
  blocked(db,()=>decideCorrection(db,request.id,true,'',hk,'hk'));
  approve(db,request);
  assert.deepEqual(db.charges,original.map(c=>({...c,bonNumber:number,reference:number})));
  assert.equal(bonRows(db)[0].number,number);
  assert.equal(bonRows(db)[0].total,bon.total);
  assert.deepEqual(departmentStatus(db,period,'hk').changed,[lot]);
  blocked(db,()=>issueRoutine(db,period,[lot],fin,'fin'));
  submit(db,1);
  const [invoice]=issueRoutine(db,period,[lot],fin,'fin');
  assert.deepEqual(invoice.charges.map(c=>c.bonNumber),[number,number]);
  const frozen=invoicePrint(db,invoice);
  blocked(db,()=>proposeNumber(db,bon,'000124/HK'));
  assert.equal(invoicePrint(db,invoice),frozen);
});

test('Corrections cannot assign an active, cancelled or manual reference, or relabel a partially voided ticket',t=>{
  const db=fixture(t);
  const bon=enter(db,'000123/HK',{lines:[aqua,gas]});
  enter(db,'000124/HK',{lot:other});
  const spoiled=cancel(db,'000125/HK');
  addCharge(db,{lot:other,code:'BRG-001',period,reference:'REF-12',qty:1},fin);
  for(const n of ['000124/HK','124 hk','000125/HK','125/HK','REF-12','', ' 000126/HK']){
    blocked(db,()=>proposeNumber(db,bon,n));
  }
  blocked(db,()=>proposeNumber(db,spoiled,'000126/HK'));
  blocked(db,()=>proposeNumber(db,{...bon,period:'2027-02'},'000126/HK'));
  const voidLine=requestCorrection(db,'charge-void',{id:db.charges[0].id,period,reason:'Barang dikembalikan'},fin,'fin');
  approve(db,voidLine);
  blocked(db,()=>proposeNumber(db,bon,'000126/HK'));
  assert.equal(book(db).cancelled,1);
  assert.equal(book(db).active,2);
});

test('Only a GM-approved range correction can remove an incorrect boundary. Recorded and cancelled slips stay inside.',t=>{
  const db=fixture(t);
  range(db,'000120/HK','000129/HK');
  enter(db,'000123/HK');
  cancel(db,'000124/HK');
  const history=structuredClone(bonRows(db));
  blocked(db,()=>range(db,'000123/HK','000124/HK'));
  for(const [first,last] of [['000123/HK','000123/HK'],['000124/HK','000125/HK'],['TR-001','TR-002']]){
    blocked(db,()=>proposeRange(db,first,last));
  }
  const request=proposeRange(db,'000123/HK','000124/HK');
  assert.equal(book(db).missing,8);
  approve(db,request);
  const [series]=book(db).series;
  assert.deepEqual([series.bookFirst,series.bookLast,series.missing],['000123/HK','000124/HK',0]);
  assert.deepEqual(bonRows(db),history);
  blocked(db,()=>enter(db,'000124/HK'));
  submit(db,1);
  assert.ok(departmentStatus(db,period,'hk').complete);
});

test('A pending range change alone stops HK sign-off. GM rejection leaves the reconciled book intact.',t=>{
  const db=fixture(t);
  range(db,'HK-010','HK-011');
  enter(db,'HK-010');
  cancel(db,'HK-011');
  submit(db,1);
  const before=book(db);
  const request=proposeRange(db,'HK-010','HK-012');
  blocked(db,()=>submit(db,1));
  decideCorrection(db,request.id,false,'Buku sudah benar',gm,'master');
  assert.deepEqual(book(db),before);
  submit(db,1);
});

test('GM rechecks numbers and book boundaries against slips recorded after Finance proposed the change',t=>{
  const db=fixture(t);
  range(db,'HK-010','HK-012');
  const bon=enter(db,'HK-011',{lines:[aqua,gas]});
  const renumber=proposeNumber(db,bon,'HK-012');
  cancel(db,'HK-012');
  blocked(db,()=>approve(db,renumber));
  decideCorrection(db,renumber.id,false,'Nomor ternyata batal',gm,'master');
  const shrink=proposeRange(db,'HK-011','HK-012');
  enter(db,'HK-010',{lot:other},'cs');
  blocked(db,()=>approve(db,shrink));
  decideCorrection(db,shrink.id,false,'Bon awal sudah ditemukan',gm,'master');
  assert.equal(book(db).series[0].bookFirst,'HK-010');
  assert.equal(book(db).cancelled,1);
  assert.ok(db.charges.filter(c=>c.bonId===bon.id).every(c=>c.bonNumber===bon.number));
  submit(db,2);
});
