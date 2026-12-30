import test from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../domain.mjs';
import * as o from '../operations.mjs';
import { saveEntry } from '../handover.mjs';
import { operationsScreens,operationHandler } from '../operations-ui.mjs';

const lot='Q7A', actor='QA CS', reason='Koreksi data uji';
const complete={lot,completed:'14/12/2026',checks:o.handoverChecks,pic:'QA Ada',cmgDate:'12/12/2026',ppjb:'PP-01',bast:'BA-02'};
const payment={paidDate:'12/12/2026',paidPeriod:'2026-12',advanceMonths:3};
function setup(t){
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-30T12:00:00Z')});
  const db=o.upgrade(seed());
  o.saveUnit(db,{lot,owner:'QA Owner'},actor);
  return db;
}
function unchanged(db,tryChange,pattern){
  const saved=structuredClone(db);
  assert.throws(tryChange,pattern);
  assert.deepEqual(db,saved);
}

test('STR entry starts with lot only and leaves updated row selected after saving',t=>{
  const db=setup(t);
  const ui={modal:(title,body,submit)=>({title,body,submit}),lot:()=>'<unit>',input:n=>n,dateField:n=>n,detail:n=>n,
    today:()=>complete.completed, E:String, focusHandover:x=>{ui.picked=x;}};
  const show=operationHandler(ui);
  const dialog=show('add-handover',undefined,{db,actor,finish:String});
  assert.equal(dialog.body,'<unit>');
  const form=dialog.submit({lot:' q-7a '});
  assert.match(form.title,/Q7A/);
  for(const field of ['cmgDate','pic','ppjb','bast','intercom','paidDate']) assert.ok(form.body.includes(field));
  form.submit(complete,{getAll:()=>o.handoverChecks});
  assert.equal(ui.picked,lot);
  assert.equal(o.lotOf(db,lot).str,true);
  assert.throws(()=>dialog.submit({lot}),/sudah selesai/);
  const grid=operationsScreens.str, row=grid.rows(db).find(r=>r.lot===lot);
  const cols=Object.fromEntries(grid.columns.map(c=>[c.label,c.value(row)]));
  assert.deepEqual([cols['Tgl CMG'],cols.PIC,cols.PPJB,cols.BAST],['12/12/2026','QA Ada','PP-01','BA-02']);
});

test('Invitation corrections keep three entries in chronological order and cannot pass STR',t=>{
  const db=setup(t);
  const dates=['01/12/2026','03/12/2026','07/12/2026'];
  for(const invited of dates) saveEntry(db,'invite',{lot,invited},actor);
  const edit=invitations=>saveEntry(db,'invitationEdit',{lot,invitations,reason},actor);
  unchanged(db,()=>edit(dates.slice(1)),/tanpa menghapus/);
  unchanged(db,()=>edit([...dates].reverse()),/setelah undangan/);
  unchanged(db,()=>edit([dates[0],dates[1],dates[1]]),/setelah undangan/);
  saveEntry(db,'complete',complete,actor);
  unchanged(db,()=>edit([dates[0],dates[1],'15/12/2026']),/setelah tanggal STR/);
  const h=edit([dates[0],dates[1],'12/12/2026']);
  assert.equal(h.complete,'2026-12-14');
  assert.equal(h.invitations.length,3);
  assert.equal(h.changes.at(-1).reason,reason);
  assert.match(h.changes.at(-1).changes[0].from,/07\/12\/2026/);
  assert.equal(operationsScreens.invite3.rows(db).find(r=>r.lot===lot).invitations.at(-1),'2026-12-12');
});

test('STR corrections preserve checklist, date and person history and cannot invalidate an earlier request',t=>{
  const db=setup(t);
  saveEntry(db,'checklist',{lot,checks:['PPJB']},actor);
  unchanged(db,()=>saveEntry(db,'complete',{...complete,checks:['PPJB']},actor),/checklist/);
  saveEntry(db,'complete',complete,actor);
  db.requests.push({lot,date:'16/12/2026'});
  const edit=data=>saveEntry(db,'edit',{lot,reason,...data},'QA Editor');
  unchanged(db,()=>edit({pic:'B',reason:''}),/alasan/);
  unchanged(db,()=>edit({cmgDate:'31/02/2026'}),/CMG/);
  unchanged(db,()=>edit({completed:'17/12/2026'}),/laporan/);
  unchanged(db,()=>edit({checks:['BAST']}),/checklist/);
  const h=edit({completed:'15/12/2026',pic:'QA B',accessCard:'QA-001'});
  assert.equal(o.lotOf(db,lot).strDate,'2026-12-15');
  assert.equal(h.details.officer,actor);
  assert.equal(h.details.pic,'QA B');
  assert.equal(h.changes.at(-1).actor,'QA Editor');
  assert.equal(h.changes.at(-1).changes.find(c=>c.label==='PIC').from,complete.pic);
  assert.equal(db.audit.at(-1).reason,reason);
  assert.equal(h.changes.length,3);
});

test('STR edits preserve Finance holds and linked credits while metadata stays editable',t=>{
  const db=setup(t);
  o.saveHandover(db,{...complete,...payment,complete:true},actor);
  const edit=data=>saveEntry(db,'edit',{lot,reason,...data},actor);
  unchanged(db,()=>edit({advanceMonths:0,paidDate:'',paidPeriod:''}),/Finance/);
  assert.ok(o.strHold(db,lot));
  const c=o.saveCredit(db,{lot,start:'2026-12',end:'2027-02',reference:'PR-001',amount:450000},'QA Finance');
  o.reconcileSTR(db,{lot,creditId:c.id,reason},'QA Finance');
  unchanged(db,()=>edit({paidPeriod:'2027-05'}),/Finance/);
  unchanged(db,()=>edit({completed:'17/12/2026'}),/Finance/);
  const corrected=edit({intercom:'100',bast:'BA-002'});
  assert.equal(corrected.details.intercom,'100');
  assert.equal(corrected.details.advanceMonths,3);
  assert.equal(corrected.reconciliations[0].creditId,c.id);
  assert.equal(o.strHold(db,lot),null);
});

test('A new prepayment claim cannot silently change a draft or a posted month',t=>{
  const db=setup(t);
  const current=()=>saveEntry(db,'complete',{...complete,...payment},actor);
  db.drafts.push({lot,period:'2027-01'});
  unchanged(db,current,/Finance/);
  db.drafts[0].voided={reason};
  db.invoices.push({lot,period:'2027-02'});
  unchanged(db,current,/Finance/);
  db.invoices[0].period='2026-11';
  current();
  assert.ok(o.strHold(db,lot,'2027-01'));
});
