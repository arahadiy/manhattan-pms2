import test from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../domain.mjs';
import * as o from '../operations.mjs';
import { saveEntry } from '../handover.mjs';
import { handleHandover } from '../desk.mjs';
import { saveResident } from '../tenancy.mjs';
import { operationsScreens,operationHandler,previewCSV,csvTemplate } from '../operations-ui.mjs';

const lot='Q7A', actor='QA CS', reason='Koreksi data uji';
const complete={lot,completed:'14/12/2026',checks:o.handoverChecks,pic:'QA Ada',cmgDate:'12/12/2026',ppjbChecked:true,bast:'BA-02'};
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
    today:()=>complete.completed, E:String, textarea:n=>n, focusHandover:x=>{ui.picked=x;}};
  const show=operationHandler(ui);
  const dialog=show('add-handover',undefined,{db,actor,finish:String});
  assert.equal(dialog.body,'<unit>');
  const form=dialog.submit({lot:' q-7a '});
  assert.match(form.title,/Q7A/);
  for(const field of ['cmgDate','pic','ppjbChecked','ppjbDate','ajbChecked','ajbDate','bast','intercom','paidDate','fingerprint','face','providerId']) assert.ok(form.body.includes(field));
  form.submit(complete,{getAll:()=>o.handoverChecks});
  assert.equal(ui.picked,lot);
  assert.equal(o.lotOf(db,lot).str,true);
  assert.match(dialog.submit({lot}).title,/Ubah STR/);
  const grid=operationsScreens.str, row=grid.rows(db).find(r=>r.lot===lot);
  const cols=Object.fromEntries(grid.columns.map(c=>[c.label,c.value(row)]));
  assert.deepEqual([cols['Tgl CMG'],cols.PIC,cols.PPJB,cols.BAST],['12/12/2026','QA Ada','Ya','BA-02']);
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
  saveEntry(db,'checklist',{lot,checks:[],ppjbChecked:true},actor);
  unchanged(db,()=>saveEntry(db,'complete',{...complete,checks:[]},actor),/checklist/);
  saveEntry(db,'complete',complete,actor);
  db.requests.push({lot,date:'16/12/2026'});
  const edit=data=>saveEntry(db,'edit',{lot,reason,...data},'QA Editor');
  unchanged(db,()=>edit({pic:'B',reason:''}),/alasan/);
  unchanged(db,()=>edit({cmgDate:'31/02/2026'}),/CMG/);
  unchanged(db,()=>edit({completed:'17/12/2026'}),/laporan/);
  unchanged(db,()=>edit({checks:['BAST']}),/checklist/);
  const h=edit({completed:'15/12/2026',pic:'QA B',fingerprint:true});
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

test('STR needs only its three operational checks, with access and legal documents optional',t=>{
  const db=setup(t);
  assert.deepEqual(o.handoverChecks,['BAST','Kunci','House Rule']);
  const h=saveEntry(db,'complete',{lot,completed:complete.completed,checks:o.handoverChecks},actor);
  assert.ok(h.complete);
  assert.equal(h.details.fingerprint,false);
  assert.equal(h.details.face,false);
  assert.deepEqual(['accessCard','cards','ppjb','telkom'].filter(k=>k in h.details),[]);
  const unit=o.lotOf(db,lot);
  assert.equal(unit.ppjbChecked,false);
  assert.equal(unit.ajbChecked,false);
  unchanged(db,()=>saveEntry(db,'edit',{lot,reason,ppjbChecked:true,ppjbDate:'31/02/2026'},actor),/PPJB/);
  const edited=saveEntry(db,'edit',{lot,reason,ppjbChecked:true,ajbChecked:true,ajbDate:'20/12/2026',
    fingerprint:'1',face:'0',providerId:'001-A'},actor);
  assert.equal(edited.details.fingerprint,true);
  assert.equal(edited.details.face,false);
  assert.equal(edited.details.providerId,'001-A');
  assert.deepEqual([unit.ppjbChecked,unit.ppjbDate,unit.ajbChecked,unit.ajbDate],[true,'',true,'2026-12-20']);
  for(const key of ['lot-master','checklist','str','handover-list','handover-report']){
    const grid=operationsScreens[key],row=grid.rows(db,'2026-12').find(r=>r.lot===lot);
    const cols=Object.fromEntries(grid.columns.map(c=>[c.label,c.value(row)]));
    assert.deepEqual([cols.PPJB,cols['Tanggal PPJB'],cols.AJB,cols['Tanggal AJB']],['Ya','','Ya','20/12/2026']);
  }
  o.saveUnit(db,{lot,owner:unit.name,ppjbDate:'01/01/2025',ajbChecked:'0',ajbDate:'20/12/2026'},actor);
  const row=operationsScreens.str.rows(db).find(r=>r.lot===lot);
  assert.deepEqual([row.ppjbDate,row.ajbChecked,row.ajbDate],['2025-01-01',false,'']);
  const detail=(k,v)=>k+' '+(v??'')+' ';
  const summary=handleHandover('handover-view',row,{detail,modal:(_,body)=>body});
  assert.match(summary,/PPJB Ya · 01\/01\/2025/);
  assert.match(summary,/ID Provider 001-A/);
  assert.doesNotMatch(summary,/kartu|Telkom|No\. PPJB/i);
});

test('Legacy STR and resident history keep original data without showing card or PPJB numbers',t=>{
  const db=setup(t),unit=o.lotOf(db,lot);
  Object.assign(unit,{legal:'Sertifikat',str:true,strDate:'2026-12-14'});
  delete unit.ppjbChecked;
  delete unit.certificate;
  const legacy={lot,checks:['PPJB','BAST','Kunci','Kartu akses','House Rule'],invitations:[],complete:unit.strDate,
    details:{telkom:'00123',ppjb:'SECRET-PP',accessCard:'SECRET-CARD',cards:2},changes:[{event:'STR',actor,at:'2026-12-14T01:00:00Z',
      changes:[{label:'No. PPJB',to:'SECRET-PP'},{label:'No. kartu akses',to:'SECRET-CARD'},
        {label:'Telkom',to:'00123'},{label:'Checklist',to:'Kunci, Kartu akses'}]}]};
  db.handover.push(legacy);
  const person={lot,id:'RES-OLD',name:'QA Resident',kind:'Penghuni',start:'2026-01-01',telkom:'00900',
    accessCard:'SECRET-CARD',members:[{name:'QA member',telkom:'00901'}],
    profileHistory:[{actor,at:'2026-12-14T01:00:00Z',changes:[{key:'accessCard',to:'SECRET-CARD'},{key:'telkom',to:'00900'}]}]};
  db.people.push(person);
  o.upgrade(db);
  assert.equal(unit.ppjbChecked,true);
  assert.equal(unit.certificate,true);
  assert.equal(legacy.details.providerId,'00123');
  assert.equal(person.providerId,'00900');
  assert.equal(person.members[0].providerId,'00901');
  const row=operationsScreens.str.rows(db).find(r=>r.lot===lot);
  assert.deepEqual(row.checks,o.handoverChecks);
  const detail=(k,v)=>k+' '+(v??'')+' ',modal=(_,body)=>body;
  const show=operationHandler({detail,modal,E:String});
  for(const body of [handleHandover('handover-view',row,{detail,modal}),
    show('handover-history',row,{db,actor}),show('person-details',person,{db,actor})]){
    assert.match(body,/ID Provider/);
    assert.doesNotMatch(body,/kartu|telkom|No\. PPJB|SECRET/i);
  }
  o.saveUnit(db,{lot,owner:unit.name,ppjbChecked:false},actor);
  o.upgrade(db);
  assert.equal(unit.ppjbChecked,false);
  assert.equal(unit.legal,'Sertifikat');
  assert.equal(legacy.details.ppjb,'SECRET-PP');
  assert.equal(legacy.changes[0].changes[0].to,'SECRET-PP');
});

test('Unit CSV accepts old legal statuses and independent new flags. Provider IDs and registration are editable.',t=>{
  const db=setup(t);
  assert.match(csvTemplate('lot-master'),/ppjbChecked,ppjbDate,ajbChecked,ajbDate/);
  const initial=previewCSV(db,'lot-master','lot,owner,legal\nQ7A,QA Owner,AJB',actor).draft;
  const draft=previewCSV(initial,'lot-master','lot,owner,ppjbChecked,ppjbDate,ajbChecked,ajbDate\nQ7A,QA Owner,Ya,05/05/2025,,',actor).draft;
  const unit=o.lotOf(draft,lot);
  assert.deepEqual([unit.ppjbChecked,unit.ppjbDate,unit.ajbChecked,unit.ajbDate],[true,'2025-05-05',true,'']);
  assert.throws(()=>previewCSV(draft,'lot-master','lot,owner,ppjbChecked\nQ7A,QA Owner,PP-123',actor),/Ya atau Tidak/);
  const residents=previewCSV(draft,'active','lot,kind,name,start,providerId,face,fingerprint\nQ7A,Penghuni,QA Resident,01/01/2026,00321,Ya,Tidak',actor).draft;
  const p=residents.people.find(p=>p.name==='QA Resident');
  assert.deepEqual([p.providerId,p.face,p.fingerprint],['00321',true,false]);
  saveResident(residents,{id:p.id,lot,name:p.name,start:p.start,kind:p.kind,face:'0',fingerprint:'1'},actor);
  assert.deepEqual([p.providerId,p.face,p.fingerprint],['00321',false,true]);
  assert.deepEqual(p.profileHistory[0].changes.map(c=>c.key),['fingerprint','face']);
  o.addMember(residents,p.id,{name:'QA Child',relation:'Anak',face:true},actor);
  assert.equal(p.members[0].face,true);
  unchanged(residents,()=>saveResident(residents,{lot,kind:'Pemilik',name:'Test owner',start:p.start,face:'base64-photo'},actor),/Wajah/);
});
