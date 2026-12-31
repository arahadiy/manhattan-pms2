import test from 'node:test';
import assert from 'node:assert/strict';
import {addDays,dateJakarta,dateKey,statuses} from '../domain.mjs';
import {createCase,updateCase} from '../cases.mjs';
import {monthlyReport,collectionRows,syncCollections,collectable,logReminder} from '../collections.mjs';
import {reportPanel,collectionPanel,handleCollection} from '../collections-ui.mjs';

const day=dateJakarta(), asOf=dateKey(day), shift=n=>dateKey(addDays(day,n));
const bill=(n,fields={})=>({id:'ID-'+n,lot:'Q7A',period:asOf.slice(0,7),recipient:'Penghuni lama',party:'Penyewa',
  total:50000,paid:2000,due:shift(-n),...fields});
const fixture=(invoices=[bill(5)])=>({units:[{lot:'Q7A',name:'Pemilik baru',str:true}],invoices,requests:[],orders:[],payments:[],audit:[]});
const fields={contact:'Penerima',via:'Phone',outcome:'none'};

test('Aging counts active balances exactly once and preserves original debtors even after turnover',()=>{
  const db=fixture([0,1,30,31,60,61,90,91,150].map(n=>bill(n)));
  db.invoices.push(bill(152,{voided:{}}),bill(153,{paid:50000}),bill(154,{credited:48000}),bill(-2));
  assert.equal(syncCollections(db),8);
  const saved=structuredClone(db);
  assert.equal(syncCollections(db),0);
  assert.deepEqual(db,saved);
  const rows=collectionRows(db);
  assert.deepEqual(rows.map(r=>r.days),[150,91,90,61,60,31,30,1]);
  assert.deepEqual(rows.map(r=>r.bucket),[3,3,2,2,1,1,0,0]);
  assert.ok(rows.every(r=>r.task.name==='Penghuni lama'&&r.task.reporter==='Penyewa'&&r.task.coordinator==='TR'));
  assert.deepEqual(monthlyReport(db,asOf.slice(0,7)).aging.map(r=>r.total),[96000,96000,96000,96000]);
});

test('An existing human follow-up is reused, never retired by the automatic task handler',()=>{
  const db=fixture();
  const request=createCase(db,{kind:'collection',invoiceId:'ID-5',date:day,due:day,reporter:'Penyewa',
    name:'Penghuni lama',lot:'Q7A',via:'Phone',description:'Tunggakan'},'QA TR','cs');
  assert.equal(syncCollections(db),0);
  assert.equal(collectionRows(db)[0].task.id,request.id);
  db.invoices[0].paid=50000;
  assert.equal(syncCollections(db),0);
  assert.equal(request.status,statuses[2]);
  assert.throws(()=>logReminder(db,'ID-5',fields,'QA TR','cs'),/saldo/);
});

test('Untouched automatic tasks retire on settlement, and a reversal creates one new task without erasing history',()=>{
  const db=fixture();
  syncCollections(db);
  db.invoices[0].paid=50000;
  assert.equal(syncCollections(db),1);
  assert.equal(db.requests[0].status,statuses[3]);
  db.invoices[0].paid=0;
  assert.equal(syncCollections(db),1);
  assert.notEqual(db.requests[0].id,db.requests[1].id);
  assert.equal(syncCollections(db),0);
  db.invoices[0].voided={};
  assert.equal(syncCollections(db),1);
});

test('TR may log actual contacts, invalid dates and unauthorized attempts fail atomically, broken promises surface',()=>{
  const db=fixture();
  syncCollections(db);
  const previous=structuredClone(db);
  for(const role of ['hk','eng',''])assert.throws(()=>logReminder(db,'ID-5',fields,'QA',role));
  for(const promised of ['','31/02/2027',addDays(day,-1)])assert.throws(()=>logReminder(db,'ID-5',{...fields,outcome:'promise',promised},'QA','cs'));
  assert.throws(()=>logReminder(db,'ID-5',{...fields,promised:day},'QA','cs'));
  assert.deepEqual(db,previous);
  logReminder(db,'ID-5',{...fields,outcome:'promise',promised:day,note:'Rencana bayar'},'QA','cs');
  logReminder(db,'ID-5',fields,'QA','fin');
  assert.equal(db.requests[0].events.length,2);
  assert.equal(db.audit.length,2);
  assert.equal(collectionRows(db)[0].broken,false);
  assert.equal(collectionRows(db,shift(1))[0].broken,true);
  db.invoices[0].paid=50000;
  assert.equal(syncCollections(db),0);
  assert.equal(collectionRows(db).length,0);
  assert.equal(db.requests[0].status,statuses[2]);
});

test('Disputes, pending corrections and GM escalations pause reminder workflows',()=>{
  const db=fixture();
  syncCollections(db);
  const r=db.requests[0];
  updateCase(db,r.id,'escalate',{note:'Periksa'},'QA TR','cs');
  assert.throws(()=>collectable(db,'ID-5','cs'),/GM/);
  updateCase(db,r.id,'decide',{note:'Lanjut'},'QA GM','master');
  db.approvals=[{status:'Menunggu',locks:['invoice:ID-5']}];
  assert.throws(()=>collectable(db,'ID-5','master'),/koreksi/);
  db.approvals=[];
  db.requests.push({id:'TR9',kind:'dispute',invoiceId:'ID-5',status:statuses[2],lot:'Q7A',dept:'Finance'});
  assert.throws(()=>collectable(db,'ID-5','fin'),/keberatan/);
  const html=collectionPanel(db,String,asOf.slice(0,7));
  assert.doesNotMatch(html,/data-collect="remind"/);
  assert.match(html,/data-collect="dispute"/);
});

test('Monthly totals separate invoice-month receivables from payments, credits and bank entries dated in that month',()=>{
  const db=fixture([
    bill(5,{period:'2026-02',penalties:[{amount:2000}],credited:2000,credit:500}),
    bill(6,{period:'2026-01',paid:18000}),
    bill(7,{period:'2026-02',voided:{}})
  ]);
  db.payments=[{date:'2026-03-02',amount:2000},{date:'2026-02-05',amount:18000,bankId:'B1'},{date:'2026-02-11',amount:10000,voided:{}}];
  db.bankEntries=[{date:'2026-02-05',amount:25000,id:'B1',lot:'Q7A'},{date:'2026-02-15',amount:5000,id:'B2'}];
  db.creditNotes=[{date:'2026-02-10',amount:2000}];
  db.approvals=[{status:'Disetujui',decidedAt:'2026-01-31T18:00:00Z'}];
  const r=monthlyReport(db,'2026-02');
  assert.equal(r.count,1);
  assert.equal(r.billed,50000);
  assert.equal(r.applied,2000);
  assert.equal(r.credited,2000);
  assert.equal(r.remaining,46000);
  assert.equal(r.prepaid,500);
  assert.equal(r.penalties,2000);
  assert.equal(r.cancelled,50000);
  assert.equal(r.notes,2000);
  assert.equal(r.approved,1);
  assert.equal(r.collected,18000);
  assert.equal(r.bank,30000);
  assert.equal(r.unallocated,7000);
  assert.equal(r.unmatched,5000);
  assert.equal(r.reversed,10000);
  assert.equal(r.overdue,78000);
  assert.match(reportPanel(db,String,r.period),/Denda/);
  let file='';
  const ui={db,period:r.period,E:String,role:'cs',download:(_,csv)=>{file=csv;}};
  assert.throws(()=>handleCollection('report','',ui),/Master/);
  handleCollection('report','',{...ui,role:'fin'});
  assert.match(file,/Sisa tagihan periode ini",46000/);
});

test('Collection actions link the correct invoice and TR case and escape user labels',()=>{
  const db=fixture([bill(5,{recipient:'<b>A</b>'})]);
  syncCollections(db);
  const E=v=>String(v||'').replaceAll('<','&lt;');
  assert.doesNotMatch(collectionPanel(db,E,'2026-12'),/<b>A<\/b>/);
  let linked='';
  const ui={db,role:'fin',E,openCase:id=>{linked=id;},openInvoice:id=>{linked=id;}};
  handleCollection('case','ID-5',ui);
  assert.equal(linked,db.requests[0].id);
  handleCollection('invoice','ID-5',ui);
  assert.equal(linked,'ID-5');
});

test('A matching open bank balance pauses reminders, another owner’s balance does not',()=>{
  const db=fixture();
  syncCollections(db);
  const entry={id:'B1',amount:35000,lot:'Q7A',recipient:'Pemilik baru',party:'Pemilik'};
  db.bankEntries=[entry];
  assert.ok(collectable(db,'ID-5','fin'));
  entry.recipient='Penghuni lama';
  assert.ok(collectable(db,'ID-5','cs'));
  entry.party='Penyewa';
  assert.throws(()=>collectable(db,'ID-5','cs'),/saldo bank/);
  db.payments.push({bankId:'B1',amount:35000});
  assert.ok(collectable(db,'ID-5','fin'));
  assert.throws(()=>logReminder(db,'ID-5',{...fields,via:'Social Media'},'QA','fin'),/komunikasi/);
});
