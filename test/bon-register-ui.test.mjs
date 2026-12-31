import test from 'node:test';
import assert from 'node:assert/strict';
import {savePerson,upgrade} from '../operations.mjs';
import {requestCorrection,decideCorrection} from '../approvals.mjs';
import {bonAction,bonPage} from '../bon-ui.mjs';
import {bonRows,saveBon} from '../bon.mjs';
import {createBuildingPractice} from '../building-practice.mjs';

const E=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const field=(name,label,value,required=true)=>'<input name="'+name+'" value="'+E(value)+'"'+(required?' required':'')+'>';
function setup(t){
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-31T06:00Z')});
  const db=upgrade({units:[],orders:[],requests:[],items:[]});
  savePerson(db,{lot:'Q7A',name:'Uji pemilik',kind:'Pemilik',start:'2026-01-01'},'TR');
  const ui={db,E,role:'hk',actor:'Petugas HK',period:'2026-12',bonView:{},finish:()=>{},
    input:(name,label,value,opts)=>field(name,label,value,!!opts.required),dateField:field,textarea:field,
    modal:(title,body,submit,button)=>({title,body,submit,button})};
  const post=number=>saveBon(db,{lot:'Q7A',number,date:'10/11/2026',lines:[{code:'BON-AQUA',qty:1}]},ui.actor,'hk');
  return {db,ui,post};
}

test('A register is visible across the billing team, while only HK manages the physical book',t=>{
  const {ui,db,post}=setup(t);
  post('0001/HK');post('0003/HK');post('A<XYZ>');
  for(const role of ['hk','cs','master','fin']){
    const context={...ui,role},html=bonPage(context);
    assert.match(html,/0001\/HK – 0003\/HK/);
    assert.match(html,/1 nomor belum tercatat/);
    assert.match(html,/Periksa manual.*A&lt;XYZ>/);
    assert.doesNotMatch(html,/A<XYZ>/);
    assert.equal(html.includes('data-bon="gap" data-key="0002/HK"'),['hk','cs'].includes(role));
    assert.equal(html.includes('data-bon="cancel" data-key="0002/HK"'),role==='hk');
    assert.equal(html.includes('data-bon="range"'),role==='hk');
    if(role!=='hk')for(const bon of ['cancel','range'])assert.throws(()=>bonAction({bon},context),/HK/);
  }
  db.monthLocks=[{period:ui.period}];
  assert.doesNotMatch(bonPage(ui),/data-bon="(?:gap|range|cancel)"/);
  for(const bon of ['cancel','range','gap'])assert.throws(()=>bonAction({bon},ui),/ditutup/);
});

test('HK declares the edges of the book and accounts for a spoiled sheet without adding a bill',async t=>{
  const {ui,db,post}=setup(t);
  post('0001/HK');post('0003/HK');
  const range=bonAction({bon:'range',key:'0'},ui);
  assert.match(range.body,/name="first" value="0001\/HK" required/);
  assert.match(range.body,/name="last" value="0003\/HK" required/);
  await range.submit({first:'0001/HK',last:'0004/HK'});
  await assert.rejects(range.submit({first:'0001/HK',last:'0003/HK'}),/dipersempit/);
  assert.match(bonPage(ui),/2 nomor belum tercatat.*0004\/HK/);
  const blank=bonAction({bon:'cancel',key:'0002/HK'},ui);
  assert.match(blank.body,/name="number" value="0002\/HK" required/);
  assert.match(blank.body,/name="date" value="" required/);
  assert.match(blank.body,/name="reason" value="" required/);
  assert.match(blank.body,/name="lot" value="">/);
  const values={date:'11/11/2026',number:'0002/HK',reason:'Lembar <rusak>',lot:''};
  await assert.rejects(blank.submit({...values,date:'21/11/2026'}),/bulan pemeriksaan/);
  await assert.rejects(blank.submit({...values,reason:''}),/Alasan/);
  await blank.submit(values);
  assert.equal(db.charges.length,2);
  assert.equal(bonRows(db).find(b=>b.number===values.number).total,0);
  assert.throws(()=>post(values.number),/batal/);
  assert.equal(ui.bonView.query,values.number);
  const html=bonPage({...ui,bonView:{query:'RUSAK',status:'Dibatalkan'}});
  assert.match(html,/2 aktif · 1 batal/);
  assert.match(html,/1 nomor belum tercatat/);
  assert.match(html,/1 bon.*Tanpa unit.*Alasan pembatalan.*Lembar &lt;rusak>/);
  assert.doesNotMatch(html,/<rusak>/);
});

test('Approved cancellations retain the reason and GM in searchable history',t=>{
  const {db,ui,post}=setup(t);
  post('0010/HK');
  const request=requestCorrection(db,'charge-void',{id:db.charges[0].id,period:ui.period,reason:'Keliru unit'},'Finance','fin');
  decideCorrection(db,request.id,true,'Sesuai bukti','Cynthia','master');
  const html=bonPage({...ui,role:'fin',bonView:{query:'keliru'}});
  assert.match(html,/0 aktif · 1 batal/);
  assert.match(html,/1 bon.*Dibatalkan.*Keliru unit.*Disetujui GM Cynthia/);
});

test('A month change resets the history with the register, while practice reserves the assigned slips',t=>{
  const {ui}=setup(t);
  globalThis.document={getElementById:id=>id==='bon-book-month'?{value:'2027-01'}:null};
  t.after(()=>delete globalThis.document);
  Object.assign(ui.bonView,{page:3,status:'Dibatalkan',query:'Rusak'});
  bonAction({bon:'month'},{...ui,changePeriod:period=>{ui.period=period;}});
  assert.equal(ui.period,'2027-01');
  assert.deepEqual(ui.bonView,{period:'2027-01',page:1,query:'',status:''});
  const db=createBuildingPractice(487);
  const page=bonPage({...ui,db,period:db.practice.period});
  assert.doesNotMatch(page,/id="bon-book-month"/);
  assert.equal((page.match(/data-bon="task"/g)||[]).length,3);
  assert.match(page,/3 nomor belum tercatat/);
  assert.match(page,/Nomor latihan yang belum dicatat/);
  assert.match(page,/1 batal/);
  const cancelled=bonPage({...ui,db,period:db.practice.period,bonView:{status:'Dibatalkan'}});
  assert.ok(cancelled.includes(db.cancelledBons[0].reason));
  assert.match(cancelled,/Tanpa unit/);
  for(const {number} of db.practice.building.bons){
    assert.ok(page.includes(number));
    assert.equal(page.includes('data-bon="cancel" data-key="'+number+'"'),false);
  }
});

test('Edge gaps from the previous month are visible separately from the boundaries HK declared',async t=>{
  const {db,ui,post}=setup(t);
  post('0100/TR');
  saveBon(db,{lot:'Q7A',number:'0001/HK',date:'18/10/2026',lines:[{code:'BON-AQUA',qty:1}]},ui.actor,'hk');
  post('0003/HK');post('0004/HK');
  const values={first:'0003/HK',last:'0004/HK'};
  await bonAction({bon:'range'},ui).submit(values);
  const page=bonPage(ui);
  assert.match(page,/0002\/HK – 0004\/HK.*Batas buku fisik · 0003\/HK – 0004\/HK/);
  assert.ok(page.indexOf('0002/HK')<page.indexOf('0100/TR'));
  const key=page.match(/data-bon="range" data-key="(\d+)"/)[1];
  assert.match(bonAction({bon:'range',key},ui).body,/Batas tersimpan · 0003\/HK – 0004\/HK/);
});

test('Only Finance can propose a number change for an active unbilled bon and GM must approve it',async t=>{
  const {db,ui,post}=setup(t);
  const {id}=post('0099/HK');
  const fin={...ui,role:'fin',actor:'Finance'};
  const action={bon:'bon-number',key:id};
  for(const role of ['cs','master','hk']){
    assert.doesNotMatch(bonPage({...ui,role}),/Ajukan koreksi nomor/);
    assert.throws(()=>bonAction(action,{...ui,role}),/Finance/);
  }
  assert.match(bonPage(fin),/Ajukan koreksi nomor/);
  db.monthLocks=[{period:ui.period}];
  assert.doesNotMatch(bonPage(fin),/Ajukan koreksi nomor/);
  assert.throws(()=>bonAction(action,fin),/ditutup/);
  db.monthLocks=[];
  db.invoices.push({id:'INV-001',charges:[db.charges[0]]});
  assert.doesNotMatch(bonPage(fin),/Ajukan koreksi nomor/);
  assert.throws(()=>bonAction(action,fin),/belum ditagih/);
  db.invoices[0].voided=true;
  assert.doesNotMatch(bonPage(fin),/Ajukan koreksi nomor/);
  assert.throws(()=>bonAction(action,fin),/belum ditagih/);
  db.invoices.pop();
  const modal=bonAction(action,fin);
  assert.match(modal.body,/Saat ini · 0099\/HK.*name="number".*name="reason" value="" required/);
  await modal.submit({number:'0001/HK',reason:'Salah salin nomor bon fisik'});
  assert.equal(bonRows(db)[0].number,'0099/HK');
  assert.match(bonPage(fin),/Menunggu persetujuan GM/);
  decideCorrection(db,db.approvals.at(-1).id,true,'Sesuai buku','GM','master');
  assert.equal(bonRows(db)[0].number,'0001/HK');
  const cancel=requestCorrection(db,'charge-void',{id:db.charges[0].id,period:ui.period,reason:'Salah data layanan'},'Finance','fin');
  decideCorrection(db,cancel.id,true,'Sesuai bukti','GM','master');
  assert.doesNotMatch(bonPage(fin),/Ajukan koreksi nomor/);
  assert.throws(()=>bonAction(action,fin),/belum ditagih/);
});

test('A correction to declared boundaries stays within its series and waits for GM',async t=>{
  const {db,ui,post}=setup(t);
  post('0001/HK');post('0002/HK');
  const action={bon:'bon-range',key:'0001/HK'};
  const fin={...ui,role:'fin',actor:'Finance'};
  assert.doesNotMatch(bonPage(fin),/Koreksi batas/);
  await bonAction({bon:'range'},ui).submit({first:'0001/HK',last:'0020/HK'});
  for(const role of ['cs','master','hk']){
    assert.doesNotMatch(bonPage({...ui,role}),/Koreksi batas/);
    assert.throws(()=>bonAction(action,{...ui,role}),/Finance/);
  }
  db.monthLocks=[{period:ui.period}];
  assert.doesNotMatch(bonPage(fin),/Koreksi batas/);
  assert.throws(()=>bonAction(action,fin),/ditutup/);
  db.monthLocks=[];
  assert.match(bonPage(fin),/Koreksi batas/);
  const modal=bonAction(action,fin);
  assert.match(modal.body,/Saat ini · 0001\/HK – 0020\/HK.*name="first".*name="last".*name="reason" value="" required/);
  const reason='Angka terakhir tertukar saat disalin';
  await assert.rejects(modal.submit({first:'0001/TR',last:'0002/TR',reason}));
  await modal.submit({first:'0001/HK',last:'0002/HK',reason});
  assert.equal(db.bonBooks[0].last,'0020/HK');
  assert.match(bonPage(fin),/Menunggu persetujuan GM/);
  decideCorrection(db,db.approvals.at(-1).id,true,'Sesuai buku','GM','master');
  assert.equal(db.bonBooks[0].last,'0002/HK');
});
