import test from 'node:test';
import assert from 'node:assert/strict';
import {unitProfile,unitHome,unitMatches,unitResults,unitPersonActions,unitHandoverActions} from '../unit-profile.mjs';
import {upgrade,savePerson,addMember} from '../operations.mjs';
import {money,statuses} from '../domain.mjs';

const E=x=>String(x??'').replaceAll('<','&lt;').replaceAll('"','&quot;');
const lot='Q7A',period='2026-11';
const view=db=>unitProfile(db,lot,'cs',E,period);
function fixture(){
  const db=upgrade({units:[],requests:[],orders:[],items:[]});
  db.practice={normal:{lot,day:'2026-11-09'}};
  savePerson(db,{name:'Pemilik QA',kind:'Pemilik',lot,start:'2026-01-01'},'TR');
  savePerson(db,{name:'Penyewa lama',kind:'Penyewa',lot,start:'2026-02-01',end:'2026-10-01',household:'Mantan penghuni'},'TR');
  const p=savePerson(db,{name:'Ayu',kind:'Penyewa',lot,start:'2026-11-01',end:'2027-02-28',household:'Raya',citizenId:'KTP_SECRET'},'TR');
  addMember(db,p.id,{name:'Niken',relation:'Anak',taxId:'NPWP_SECRET'},'TR');
  savePerson(db,{name:'Penghuni baru',kind:'Penghuni',lot,start:'2026-11-10'},'TR');
  return db;
}
function invoice(changes={}){
  return {lot,period,recipient:'Ayu',party:'Penyewa',kind:'MC',scope:'all',id:'MC-202611-0032',
    total:2200000,paid:0,credited:0,due:'2026-11-20',...changes};
}
test('Unit lookup accepts room, owner, household and active family names. Inactive and future occupants stay in separate lists.',()=>{
  const db=fixture(), html=view(db);
  for(const name of ['q 7-a','Queen 7A','pemilik QA','Ayu','Raya','NIKEN']){
    assert.equal(unitMatches(db,name)[0].lot,lot);
    assert.match(unitResults(db,name,'cs',E),/data-unit-open="Q7A"/);
  }
  for(const name of ['Mantan penghuni','Penyewa lama','Penghuni baru'])assert.equal(unitMatches(db,name).length,0);
  assert.match(html,/Latihan · Q7A/);
  assert.match(html,/Raya, Niken \(Anak\)/);
  assert.match(html,/Riwayat penghuni dan pemilik.*Penyewa lama/);
  assert.match(html,/Akan masuk.*Penghuni baru/);
  assert.doesNotMatch(html,/SECRET/);
  assert.match(unitProfile(db,lot,'master',E,period),/Ayu/);
  for(const role of ['eng','fin','hk','']){
    assert.equal(unitProfile(db,lot,role,E,period),'');
    assert.equal(unitHome(db,role,E),'');
    assert.equal(unitResults(db,'Ayu',role,E),'');
  }
});
test('Issuance, delivery and payment stay distinct. Split bills, new services, credits and voids reconcile per unit.',()=>{
  const db=fixture();
  assert.match(view(db),/Belum terbit/);
  const old=invoice({id:'MC-202610-0001',recipient:'Debitur lama',period:'2026-10',due:'2026-10-20',paid:100000,credited:100000});
  const bill=invoice({scope:'ipl',paid:2200000});
  db.invoices.push(old,bill,invoice({id:'VOID',voided:{}}),invoice({lot:'Q8A',recipient:'Orang lain'}));
  db.payments.push({lot,invoice:bill.id,reference:'PAYMENT_SECRET',date:'2026-11-08'},
    {lot,invoice:bill.id,date:'2026-11-09',voided:{}});
  let html=view(db);
  assert.match(html,/Sebagian terbit · 0 dari 1/);
  assert.match(html,/Belum terbit · air dan listrik/);
  assert.match(html,/Belum ada catatan kirim/);
  assert.match(html,/Debitur lama/);
  assert.match(html,/Lunas/);
  assert.ok(html.includes('Pembayaran terakhir · 08/11/2026'));
  assert.match(html,/Dibatalkan/);
  assert.ok(html.includes(money(2000000)));
  bill.scope='all';
  bill.delivery={at:'2026-11-02T01:00:00Z',channel:'WhatsApp',actor:'Finance QA',recipient:'Ayu',reference:'DELIVERY_SECRET'};
  html=view(db);
  assert.match(html,/Terbit · 1 dari 1 tercatat dikirim/);
  assert.match(html,/02\/11\/2026 08:00 WIB · WhatsApp · Ayu · Finance QA/);
  assert.doesNotMatch(html,/SECRET|Orang lain/);
  db.charges.push({lot,period,id:'CHG',reference:'C1',code:'TEST',total:50});
  assert.match(view(db),/1 layanan belum ditagih/);
  assert.match(view(db),/Sebagian terbit/);
  bill.charges=[{id:'CHG',total:50}];
  assert.doesNotMatch(view(db),/layanan belum ditagih/);
});
test('Requests, work orders and reminders are scoped to the unit and link back to their source records',()=>{
  const db=fixture(),bill=invoice();
  db.invoices.push(bill);
  db.requests.push({id:'TR33',lot,dept:'Engineering',status:statuses[2],woId:'WO12',description:'<script>uji'},
    {id:'TR35',lot:'P7A',description:'UNIT_LAIN'}, {id:'TR34',lot,status:statuses[3],closedDate:'01/11/2026'},
    {id:'COL5',kind:'collection',lot,dept:'Finance',status:statuses[2],invoiceId:bill.id,direct:true,
      events:[{actor:'Tina',at:'2026-11-01T01:00:00Z',reminder:{outcome:'promise',promised:'2026-11-08'}}]},
    {id:'TR36',lot,kind:'dispute',escalated:true,status:statuses[2],invoiceId:bill.id});
  db.orders.push({id:'WO12',lot,requestId:'TR33',dept:'Engineering',staff:['Petugas satu'],description:'Perbaikan'},
    {id:'WO13',lot,dept:'CS',closing:{closeDate:'02/11/2026'},awaitingConfirmation:true},
    {id:'WO14',lot,lines:[],dept:'CS',closing:{closeDate:'01/11/2026'}});
  const before=structuredClone(db),html=view(db);
  for(const key of ['data-unit-case="TR33"','data-unit-wo="WO12"','Petugas satu','Work order · 2 aktif',
    'Pekerjaan selesai (1)','Permintaan selesai (1)','Tina','Lewat janji 08/11/2026','Menunggu GM','&lt;script>'])assert.ok(html.includes(key),key);
  assert.doesNotMatch(html,/UNIT_LAIN|<script>|Catat keberatan/);
  assert.deepEqual(db,before);
});
test('One unit page scopes people and handover actions to the current record and role',()=>{
  const db=fixture(),html=view(db);
  const list=(p,role='cs')=>unitPersonActions(db,lot,role,p).map(([id])=>id);
  const owner=db.people.find(p=>p.kind==='Pemilik');
  const renter=db.people.find(p=>p.name==='Ayu');
  assert.match(html,/data-str-action="unit-edit" data-str-lot="Q7A"/);
  assert.match(html,/data-unit-back/);
  assert.match(html,/data-unit-person="renter-add" data-lot="Q7A"/);
  assert.doesNotMatch(html,/data-unit-manage|Lot Master File/);
  assert.deepEqual(list(null),['person-add','renter-add']);
  assert.deepEqual(list(renter,'master'),['person-details','person-edit','member-add','person-end']);
  assert.deepEqual(list({...renter,inactive:true}),['person-details']);
  assert.deepEqual(list({...renter,lot:'P8A'}),[]);
  assert.ok(!list(owner).includes('person-end'));
  for(const role of ['fin','eng','hk']){
    assert.deepEqual(list(renter,role),[]);
    assert.deepEqual(unitHandoverActions({str:true},1,role),[]);
  }
  const actions=(str,n)=>unitHandoverActions({str},n,'cs').map(([id])=>id);
  assert.ok(actions(false,0).includes('check-handover'));
  assert.ok(actions(false,2).includes('add-invite'));
  assert.ok(!actions(false,3).includes('add-invite'));
  assert.ok(!actions(true,1).includes('check-handover'));
  assert.ok(actions(true,1).includes('print-handover'));
});
