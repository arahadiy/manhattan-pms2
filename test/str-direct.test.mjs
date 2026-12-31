import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../domain.mjs';
import * as o from '../operations.mjs';
import {operationHandler,operationsScreens} from '../operations-ui.mjs';
import {saveEntry,handoverActions,handoverButtons} from '../handover.mjs';

const lot='Q7A',owner='Pemilik Uji',actor='QA TR',completed='14/12/2026';
const whole={lot,owner,completed,checks:o.handoverChecks};
const checks={getAll:key=>key==='checks'?o.handoverChecks:[]};
const expectedFailure=e=>e instanceof Error&&!(e instanceof TypeError)&&!(e instanceof ReferenceError);

function setup(t){
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-30T12:00:00Z')});
  const db=o.upgrade(seed()),unit=o.lotOf(db,lot);
  const focused=[];
  const field=(name,label,value='')=>'<input name="'+name+'" value="'+value+'">';
  const handler=operationHandler({
    model:o,modal:(title,body,submit,label)=>({title,body,submit,label}),
    input:field,dateField:field,select:field,textarea:field,detail:(k,v)=>k+' '+v,
    lot:()=>field('lot'),today:()=>completed,E:String,options:x=>x,
    focusHandover:l=>focused.push(l),
  });
  const show=(action,row,screen='str',role='cs')=>handler(action,row,{
    db,role,actor:role==='cs'?actor:'QA '+role,screen,finish:String,
  });
  return {db,unit,focused,show};
}

test('TR can enter the missing owner and complete STR directly, by number or from the unit row',async t=>{
  const {db,unit,focused,show}=setup(t);
  const picker=show('add-handover');
  const form=await picker.submit({lot:' q-7a '});
  assert.match(form.body,/name="owner"/);
  assert.match(show('finish-handover',{lot}).body,/name="owner"/);
  await form.submit({owner,completed,ppjbChecked:'1',providerId:'ID-01'},checks);
  assert.equal(unit.name,owner);
  assert.equal(unit.str,true);
  assert.equal(unit.ppjbChecked,true);
  assert.equal(unit.strDate,'2026-12-14');
  assert.equal(db.handover.find(h=>h.lot===lot).details.providerId,'ID-01');
  assert.equal(operationsScreens['lot-master'].rows(db).find(r=>r.lot===lot).name,owner);
  assert.equal(focused.at(-1),lot);
});

test('A failed handover cannot leave a partial owner, document, audit or checklist change',async t=>{
  const {db,focused,show}=setup(t);
  saveEntry(db,'invite',{lot,invited:'10/12/2026'},actor);
  const before=structuredClone(db);
  const form=show('finish-handover',{lot});
  for(const data of [{owner:'  '},{checks:['Kunci']},{completed:'09/12/2026'},{cmgDate:'31/02/2026'}]){
    const values={...whole,ppjbChecked:'1',...data};
    await assert.rejects(async()=>form.submit(values,{getAll:()=>values.checks}),expectedFailure);
    assert.deepEqual(db,before);
    assert.deepEqual(focused,[]);
  }
});

test('Completed units reopen for audited STR corrections from either the picker or the owner shortcut',async t=>{
  const {db,unit,show}=setup(t);
  o.saveUnit(db,{lot,owner},actor);
  saveEntry(db,'complete',whole,actor);
  const initial=structuredClone(db);
  const picker=show('add-handover');
  const edit=await picker.submit({lot});
  const byOwner=show('owner-handover',{lot,name:'Penyewa Uji'},'active');
  for(const form of [edit,byOwner]){
    assert.match(form.body,/name="reason"/);
    await assert.rejects(async()=>form.submit({pic:'Petugas Uji',reason:''},checks),expectedFailure);
    assert.deepEqual(db,initial);
  }
  const reason='Pembetulan data PIC';
  await byOwner.submit({pic:'Petugas Uji',reason},checks);
  const records=db.handover.filter(h=>h.lot===lot);
  assert.equal(records.length,1);
  assert.equal(records[0].changes.at(-1).reason,reason);
  assert.equal(records[0].details.pic,'Petugas Uji');
  assert.equal(unit.name,owner);
  assert.equal(unit.strDate,'2026-12-14');
});

test('A handover submission cannot replace an existing owner or deactivate their profile',t=>{
  const {db,unit}=setup(t);
  o.savePerson(db,{lot,kind:'Pemilik',name:owner,start:'01/10/2026'},actor);
  const before=structuredClone(db);
  try{
    saveEntry(db,'complete',{...whole,owner:'Nama lain'},actor);
  }catch(error){
    assert.ok(expectedFailure(error));
    assert.deepEqual(db,before);
  }
  assert.equal(unit.name,owner);
  assert.deepEqual(db.people,before.people);
  assert.deepEqual(db.ownership,before.ownership);
});

test('Unit edits from handover screens use current unit data and preserve the existing handover and TR area limits',async t=>{
  const {db,unit,show,focused}=setup(t);
  o.saveUnit(db,{lot,owner},actor);
  for(const day of ['01','03','08'])saveEntry(db,'invite',{lot,invited:day+'/12/2026'},actor);
  saveEntry(db,'complete',{...whole,bast:'BA-07'},actor);
  const {area,gross}=unit;
  for(const screen of ['str','handover-report','invite','invite3','checklist']){
    const row=operationsScreens[screen].rows(db).find(r=>r.lot===lot);
    const form=show('unit-edit',{...row,name:'Data lama'},screen);
    assert.ok(form.body.includes(owner));
    assert.doesNotMatch(form.body,/Data lama|klaster|cluster/i);
    const n=focused.length;
    await form.submit({lot:'Q8A',owner,area:'1',gross:'2',nop:'NOP-'+screen});
    assert.equal(unit.nop,'NOP-'+screen);
    assert.equal(unit.area,area);
    assert.equal(unit.gross,gross);
    assert.equal(focused[n],lot);
    assert.equal(unit.strDate,'2026-12-14');
    const h=db.handover.find(x=>x.lot===lot);
    assert.equal(h.details.bast,'BA-07');
    assert.equal(h.invitations.length,3);
  }
  await show('unit-edit',{lot},'str','master').submit({owner,area:'224',gross:'225'});
  assert.equal(unit.area,224);
  assert.equal(unit.gross,225);
});

test('Handover shortcuts enforce department access and cannot remove a completed unit’s owner',async t=>{
  const {db,focused,show}=setup(t);
  o.saveUnit(db,{lot,owner},actor);
  saveEntry(db,'complete',whole,actor);
  const before=structuredClone(db);
  for(const role of ['fin','hk','eng']){
    assert.throws(()=>show('unit-edit',{lot},'str',role),expectedFailure);
  }
  for(const role of ['cs','master']){
    const form=show('unit-edit',{lot},'handover-report',role);
    await assert.rejects(async()=>form.submit({owner:'  '}),expectedFailure);
  }
  assert.deepEqual(db,before);
  assert.deepEqual(focused,[]);
});

test('Status and role determine which shortcuts appear on each unit, including the dashboard report',()=>{
  const next={lot:'Q7A',invitations:[],str:false},done={...next,str:true};
  const ids=(s,r,who)=>handoverActions(s,r,who).map(([action])=>action);
  for(const screen of ['str','handover-report','invite','invite3','checklist']){
    for(const role of ['cs','master']){
      assert.ok(ids(screen,next,role).includes('unit-edit'));
      assert.ok(ids(screen,done,role).includes('edit-handover'));
    }
    assert.deepEqual(ids(screen,next,'fin'),['handover-view']);
    for(const role of ['eng','hk','unknown'])assert.deepEqual(ids(screen,done,role),[]);
  }
  assert.deepEqual(ids('handover-list',done,'eng'),['handover-view']);
  assert.deepEqual(ids('str',next,'cs'),['finish-handover','unit-edit']);
  assert.deepEqual(ids('str',done,'cs'),['edit-handover','unit-edit']);
  assert.deepEqual(ids('checklist',next,'cs'),['check-handover','unit-edit']);
  assert.deepEqual(ids('invite',{...next,invitations:['2026-11-20']},'cs'),['edit-invite','unit-edit']);
  assert.match(handoverButtons('str',done,'cs',String),/Ubah STR · Q7A.*Ubah unit · Q7A/);
  assert.doesNotMatch(handoverButtons('str',done,'fin',String),/Ubah|Proses/);
});

test('A legacy STR with an unknown date never silently acquires today’s date',t=>{
  const {show}=setup(t);
  const form=show('edit-handover',{lot:'A-0101'});
  assert.match(form.body,/name="completed" value=""/);
});

test('STR change history includes unit changes in the same place without replacing the handover',async t=>{
  const {db,show,unit}=setup(t);
  saveEntry(db,'complete',whole,actor);
  const form=show('unit-edit',{lot});
  await form.submit({nop:'QA-07',ajbChecked:'1',owner});
  const history=show('handover-history',{lot});
  assert.match(history.body,/QA-07/);
  assert.match(history.body,/Serah terima/);
  assert.match(history.body,/AJB/);
  assert.equal(unit.ajbChecked,true);
  assert.equal(db.handover.filter(h=>h.lot===lot).length,1);
});
test('Unit page fixes the lot on new records and invitations and protects the registered owner',async t=>{
  const {show,db,unit}=setup(t);
  const form=show('person-add',{lot},'unit');
  assert.doesNotMatch(form.body,/name="lot"/);
  await form.submit({lot:'P8A',name:'QA Resident',start:completed});
  assert.equal(db.people.find(p=>p.name==='QA Resident').lot,lot);
  const invite=show('add-invite',{lot},'unit');
  await invite.submit({lot:'P8A',invited:completed});
  assert.equal(db.handover.find(h=>h.lot===lot).invitations.length,1);
  o.saveUnit(db,{lot,owner},actor);
  const add=show('owner-add',{lot},'unit');
  assert.doesNotMatch(add.body,/name="name"/);
  await add.submit({name:'Another owner',start:completed});
  assert.equal(unit.name,owner);
  const p=db.people.find(p=>p.lot===lot&&p.kind==='Pemilik');
  assert.equal(p.name,owner);
  assert.throws(()=>show('person-end',p,'unit'),/Ubah unit/);
});
