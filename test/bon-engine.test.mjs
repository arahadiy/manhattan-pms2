import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,saveItem,addLine} from '../domain.mjs';
import {billingCycle,invoicePeriod,isoDay} from '../cycle.mjs';
import {bonCatalog,bonPeriod,bonRows,saveBon} from '../bon.mjs';
import {requestCorrection,decideCorrection} from '../approvals.mjs';
import {closePeriod} from '../periods.mjs';
import {invoicePrint} from '../invoice-print.mjs';
import * as o from '../operations.mjs';

const lot='Q7A',other='P7A',period='2027-01',number='0007/Hk-A.1';
const hk='Petugas HK',cs='Petugas TR',fin='Finance uji',gm='GM uji',eng='Teknisi';
const aqua={code:'BON-AQUA',qty:2},gas={code:'BON-GAS',qty:1},laundry={code:'BON-LAUNDRY',qty:'2,75'};
const ticket={lot,number,date:'20/12/2026',lines:[aqua,gas,laundry]};
const enter=(db,input={},role='hk',actor=hk)=>saveBon(db,{...ticket,...input},actor,role);
const meter={lot,period,cycle:true,date:'20/12/2026',e0:100,e1:200,w0:10,w1:20};
const issue=db=>o.issueRoutine(db,period,[lot],fin,'fin');
const propose=(db,id)=>requestCorrection(db,'charge-void',{id,period,reason:'Salah catat bon fisik'},fin,'fin');
function setup(t){
  t.mock.timers.enable({apis:['Date'],now:new Date('2027-02-02T06:00Z')});
  const db=o.upgrade(seed());
  for(const l of [lot,other])o.saveUnit(db,{lot:l,owner:'Pemilik '+l,status:'Standard ready'},cs);
  return db;
}
function unchanged(db,operation,error){
  const before=structuredClone(db);
  assert.throws(operation,error);
  assert.deepEqual(db,before);
}

test('January reads November 21–December 20 for HK and meters, December 2–January 1 for parking',()=>{
  assert.deepEqual(billingCycle(period),{
    period,sourcePeriod:'2026-12',start:'2026-11-21',end:'2026-12-20',meterDue:'2026-12-20',
    servicesDue:'2026-12-20',parkingStart:'2026-12-02',parkingDue:'2027-01-01',sendDue:'2027-01-03',due:'2027-01-20'
  });
  for(const [day,expected] of [['20/11/2026','2026-12'],['2026-11-21',period],['20/12/2026',period],['2026-12-21','2027-02']]){
    assert.equal(bonPeriod(day),expected);
    assert.equal(invoicePeriod(day,'meter'),expected);
  }
  for(const [day,expected] of [['2026-12-01','2026-12'],['02/12/2026',period],['2027-01-01',period],['2027-01-02','2027-02']]){
    assert.equal(invoicePeriod(day,'parking'),expected);
  }
  assert.equal(isoDay('29/02/2028'),'2028-02-29');
  for(const day of ['29/02/2027','2026-11-31','2026-13-01','',null])assert.throws(()=>isoDay(day),/tanggal/);
});

test('Only HK or TR can record a physical bon for a registered owner on a real service date',t=>{
  const db=setup(t);
  for(const role of ['fin','eng','master','','guest'])unchanged(db,()=>enter(db,{},role),/Housekeeping|TR/);
  unchanged(db,()=>enter(db,{},'hk','  '),/Housekeeping|TR/);
  unchanged(db,()=>enter(db,{lot:'Q8A'}),/pemilik/);
  unchanged(db,()=>enter(db,{date:'2027-02-03'}),/belum terjadi/);
  for(const invalid of [7,'',' 0007','0007 ','--/','00\n07','00\u200b07','7'.repeat(65)]){
    unchanged(db,()=>enter(db,{number:invalid}),/nomor bon/i);
  }
  const receipt=enter(db,{number:'000007',date:'21/11/2026',lines:[aqua]},'cs',cs);
  assert.equal(receipt.period,period);
  const [row]=o.chargeRows(db,period,lot);
  assert.deepEqual([row.bonRole,row.actor,row.source,row.bonNumber,row.reference,row.serviceDate],
    ['cs',cs,'TR','000007','000007','2026-11-21']);
  unchanged(db,()=>o.issueRoutine(db,period,[lot],cs,'cs'),/Finance/);
  unchanged(db,()=>o.issueRoutine(db,period,[lot],hk,'hk'),/Finance/);
});

test('Physical numbers are unique across units, periods and departments, including manual entry',t=>{
  const db=setup(t);
  enter(db);
  for(const equivalent of [number,'0007 hk a1','０００７＿ＨＫa１','0007\\HK-A.1']){
    unchanged(db,()=>enter(db,{number:equivalent,date:'2026-12-21',lot:other},'cs',cs),/sudah dicatat/);
  }
  const manual={lot:other,period:'2027-02',code:'BRG-001',qty:1,reference:'0007hk_a1'};
  unchanged(db,()=>o.addCharge(db,manual,fin),/bon|referensi/i);
  unchanged(db,()=>o.addCharge(db,{...manual,code:aqua.code,reference:'berbeda'},fin),/bon/i);
  o.addCharge(db,{...manual,reference:'REF-12'},fin);
  unchanged(db,()=>enter(db,{number:'ref / 12'}),/sudah dicatat/);
  unchanged(db,()=>enter(db,{number:db.orders[0].id}),/WO/);
  assert.equal(bonRows(db).length,1);
});

test('An invalid second line leaves no partial ticket, consumed reference or audit record',t=>{
  const db=setup(t);
  saveItem(db,{code:'PARK',description:'Parkir tambahan',price:30000});
  saveItem(db,{code:'FREE',description:'Tanpa tarif',price:0});
  saveItem(db,{code:'INACTIVE',description:'Nonaktif',price:40000,active:false});
  const unavailable=['PARK','HK-BULAN','INACTIVE'];
  assert.ok(!bonCatalog(db,lot).some(item=>unavailable.includes(item.code)));
  const invalid=[aqua,{...gas,qty:1.5},{...gas,qty:0},{...gas,qty:1001},{...laundry,qty:'2,345'},
    ...[...unavailable,'FREE','UNKNOWN'].map(code=>({code,qty:1}))];
  for(const lines of [[],Array(21).fill(gas),...invalid.map(bad=>[aqua,bad])]){
    unchanged(db,()=>enter(db,{lines}),/layanan|tarif|jumlah|referensi/i);
  }
  const saved=enter(db);
  assert.equal(db.audit.filter(a=>a.entity===saved.id).length,1);
  assert.deepEqual(db.audit.at(-1).lines,db.charges.map(c=>c.id));
  assert.equal(new Set(db.charges.map(c=>c.id)).size,3);
});

test('Closing the invoice month blocks backdated HK and meter entries but leaves the next cycle open',t=>{
  const db=setup(t);
  closePeriod(db,period,'Rekonsiliasi selesai',fin,'fin');
  unchanged(db,()=>enter(db),/ditutup/);
  unchanged(db,()=>o.saveMeter(db,meter,eng),/ditutup/);
  assert.equal(enter(db,{date:'2026-12-21'}).period,'2027-02');
});

test('Engineering batch validates every reading against the cycle before posting any of them',t=>{
  const db=setup(t);
  const first={...meter,lot:other,date:'21/11/2026'};
  for(const role of ['hk','fin','cs'])unchanged(db,()=>o.saveMeter(db,meter,cs,role),/Engineering/);
  for(const date of ['20/11/2026','21/12/2026']){
    unchanged(db,()=>o.saveMeterBatch(db,[first,{...meter,date}],eng),/siklus/);
  }
  const rows=o.saveMeterBatch(db,[first,meter],eng);
  assert.deepEqual(rows.map(r=>[r.cycle,r.period,r.date]),[[true,period,'2026-11-21'],[true,period,'2026-12-20']]);
  unchanged(db,()=>o.saveMeter(db,{...meter,edit:rows[1].id,date:'2027-01-01',cycle:false},eng),/siklus/);
});

test('Parking uses its own service date window even if a different invoice month was selected',t=>{
  const db=setup(t);
  for(const [serviceDate,expected] of [['01/12/2026','2026-12'],['02/12/2026',period],['2027-01-01',period],['2027-01-02','2027-02']]){
    o.addCharge(db,{lot,period:'2026-10',code:'PARKIR-TAMBAHAN',qty:1,reference:'P-'+serviceDate,serviceDate},fin);
    assert.equal(db.charges.at(-1).period,expected);
    assert.equal(db.charges.at(-1).serviceDate,isoDay(serviceDate));
  }
});

test('One MC invoice retains each original bon line, including quantities and prices after tariff changes',t=>{
  const db=setup(t);
  o.saveMeter(db,meter,eng);
  const receipt=enter(db,{period:'2026-10',lines:[{...aqua,rate:1,total:2},gas,laundry]});
  assert.equal(receipt.period,period);
  assert.equal(receipt.total,223000);
  assert.equal(bonRows(db)[0].status,'Belum ditagih');
  const item=db.items.find(i=>i.code===aqua.code);
  saveItem(db,{...item,price:30000},item.code);
  const restored=o.upgrade(JSON.parse(JSON.stringify(db)));
  const later=enter(restored,{number:'0008',date:'21/12/2026',lines:[aqua]},'cs',cs);
  assert.equal(later.total,60000);
  assert.equal(later.period,'2027-02');
  const preview=o.routinePreview(restored,lot,period);
  assert.ok(preview.ready&&preview.combined);
  assert.equal(preview.services,223000);
  const invoices=issue(restored);
  assert.equal(invoices.length,1);
  const [bill]=invoices;
  assert.equal(bill.kind,'MC');
  assert.equal(bill.total,preview.issueTotal);
  assert.equal(bill.total,bill.IPL+bill.electricity+bill.water+223000);
  assert.equal(bill.reading.date,'2026-12-20');
  assert.equal(bill.reading.cycle,true);
  assert.deepEqual(bill.charges.map(c=>[c.code,c.qty,c.rate,c.total]),[
    [aqua.code,2,20000,40000],[gas.code,1,150000,150000],[laundry.code,2.75,12000,33000]
  ]);
  for(const c of bill.charges){
    assert.deepEqual([c.bonId,c.bonNumber,c.reference,c.source,c.serviceDate],[receipt.id,number,number,'Housekeeping','2026-12-20']);
  }
  const html=invoicePrint(restored,bill);
  assert.equal(html.split('Bon '+number).length-1,3);
  assert.match(html,/Baca meter 20 Desember 2026/);
  assert.doesNotMatch(html,/Bon 0008/);
  const history=bonRows(restored);
  assert.equal(history.find(t=>t.id===later.id).status,'Belum ditagih');
  const posted=history.find(t=>t.id===receipt.id);
  assert.equal(posted.status,'Terbit');
  assert.ok(posted.lines.every(line=>line.invoice===bill.id));
  unchanged(restored,()=>issue(restored),/terbit/);
  unchanged(restored,()=>propose(restored,bill.charges[0].id),/terbit/);
});

test('Finance requests one correction per line. Only GM approval cancels it and sibling items stay billable',t=>{
  const db=setup(t);
  o.saveMeter(db,meter,eng);
  enter(db);
  enter(db,{number:'0009',lines:[gas]},'cs',cs);
  const [first,,third,trLine]=db.charges;
  for(const row of [first,trLine]){
    const before=structuredClone(db.charges);
    const request=propose(db,row.id);
    assert.deepEqual(db.charges,before);
    assert.ok(request.detail.includes(row.bonNumber));
    assert.equal(request.amount,row.total);
    unchanged(db,()=>issue(db),/menunggu GM/);
    unchanged(db,()=>decideCorrection(db,request.id,true,'OK',fin,'fin'),/GM/);
    unchanged(db,()=>decideCorrection(db,request.id,true,'OK',fin,'master'),/sendiri/);
    decideCorrection(db,request.id,true,'Sesuai bukti',gm,'master');
    assert.equal(row.voided.actor,gm);
    assert.ok(db.audit.some(a=>a.approvalId===request.id&&a.entity===row.id&&a.actor===gm));
    unchanged(db,()=>decideCorrection(db,request.id,true,'OK',gm,'master'),/menunggu/);
  }
  assert.equal(bonRows(db).find(b=>b.number==='0009').status,'Dibatalkan');
  assert.equal(bonRows(db).find(b=>b.number===number).total,183000);
  unchanged(db,()=>enter(db),/sudah dicatat/);
  const denied=propose(db,third.id);
  decideCorrection(db,denied.id,false,'Tagih sesuai bukti',gm,'master');
  assert.ok(!third.voided);
  const [bill]=issue(db);
  assert.deepEqual(bill.charges.map(c=>c.code),[gas.code,laundry.code]);
  assert.equal(bonRows(db).find(b=>b.number===number).status,'Terbit');
});

test('A change of owner holds the bon for review, including the services-only path',t=>{
  const db=setup(t);
  enter(db);
  o.saveMeter(db,meter,eng);
  o.saveUnit(db,{lot,owner:'Pemilik pengganti'},cs);
  unchanged(db,()=>issue(db),/pemilik/i);
  assert.equal(o.billingPreview(db,lot,period,{scope:'ot'}).servicesReady,false);
});

test('Work order lines cannot bill services that require a physical number or the parking cutoff',t=>{
  const db=setup(t);
  const order=db.orders.find(w=>w.type==='EX'&&!w.closing);
  for(const code of [aqua.code,gas.code,laundry.code,'PARKIR-TAMBAHAN']){
    unchanged(db,()=>addLine(db,order.id,{code,qty:1}),/Bon layanan|parkir/);
  }
});

test('The exact bon catalog entry wins over a similarly named product with another price',t=>{
  const db=setup(t);
  saveItem(db,{code:'BONAQUA',description:'Uji alias',price:1});
  const saved=enter(db,{lines:[aqua]});
  assert.equal(saved.total,40000);
  assert.equal(db.charges[0].code,aqua.code);
  unchanged(db,()=>o.addCharge(db,{lot,period,code:aqua.code,qty:1,reference:'pengganti'},fin),/bon/i);
});

test('Voiding an issued invoice through GM reopens the original bon and preserves its history',t=>{
  const db=setup(t);
  o.saveMeter(db,meter,eng);
  enter(db);
  const [first]=issue(db);
  const request=requestCorrection(db,'invoice-void',{id:first.id,reason:'Koreksi dokumen uji'},fin,'fin');
  assert.equal(bonRows(db)[0].status,'Terbit');
  decideCorrection(db,request.id,true,'Disetujui',gm,'master');
  assert.equal(bonRows(db)[0].status,'Belum ditagih');
  unchanged(db,()=>enter(db),/sudah dicatat/);
  const [second]=issue(db);
  assert.notEqual(second.id,first.id);
  assert.deepEqual(second.charges,first.charges);
  assert.ok(bonRows(db)[0].lines.every(l=>l.invoice===second.id));
  assert.equal(second.total,first.total);
});

test('A pending GM correction blocks service-only and combined drafts, including drafts already prepared',t=>{
  const db=setup(t);
  o.saveMeter(db,meter,eng);
  enter(db);
  for(const scope of ['ot','all']){
    const fresh=structuredClone(db);
    propose(fresh,fresh.charges[0].id);
    assert.match(o.billingPreview(fresh,lot,period,{scope}).status,/menunggu GM/);
    unchanged(fresh,()=>o.generateDraft(fresh,period,[lot],fin,{scope}),/siap|GM/);
    const existing=structuredClone(db);
    o.generateDraft(existing,period,[lot],fin,{scope});
    const request=propose(existing,existing.charges[0].id);
    unchanged(existing,()=>o.postDraft(existing,period,[lot],fin,{scope}),/berubah|GM/);
    decideCorrection(existing,request.id,false,'Tetap tagih bon asli',gm,'master');
    const bills=o.postDraft(existing,period,[lot],fin,{scope});
    assert.equal(bills.flatMap(b=>b.charges).length,3);
  }
});

test('A period with unbilled tickets stays open until every active line is invoiced',t=>{
  const db=setup(t);
  enter(db);
  const close=()=>closePeriod(db,period,'Rekonsiliasi selesai',fin,'fin');
  unchanged(db,close,/1 bon layanan/);
  o.saveMeter(db,meter,eng);
  issue(db);
  close();
  assert.equal(db.monthLocks.at(-1).period,period);
});

test('A backdated bon for a previous owner is held before posting against the current owner',t=>{
  const db=setup(t);
  o.saveUnit(db,{lot,owner:'Pemilik baru'},cs);
  unchanged(db,()=>enter(db),/pemilik/);
});
