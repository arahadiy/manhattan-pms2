import test from 'node:test';
import assert from 'node:assert/strict';
import * as o from '../operations.mjs';
import { seed } from '../domain.mjs';
import { saveResident, endResident, leaseMonths, saveLot } from '../tenancy.mjs';
import { operationsScreens, previewCSV, operationHandler } from '../operations-ui.mjs';

const reset=()=>o.upgrade(seed());
const actor='QA CS', lot='Q7A';
const lease={lot,name:'Penyewa contoh',kind:'Penyewa',start:'31/01/2028',months:'1',
  dob:'30/01/1995',sex:'Perempuan',religion:'Contoh',address:'Alamat demo',phone:'0800',email:'qa@example.test',
  citizenId:'KTP-QA',taxId:'NPWP-QA'};

test('Penyewa retains the explicit term, supports manual dates and renders the full profile after reload',()=>{
  const db=reset();
  saveResident(db,lease,actor);
  const saved=o.upgrade(JSON.parse(JSON.stringify(db)));
  const [p]=operationsScreens.renters.rows(saved);
  assert.deepEqual([p.months,p.end],[1,'2028-02-29']);
  const display=Object.fromEntries(operationsScreens.renters.columns.map(c=>[c.label,c.value(p)]));
  assert.deepEqual(['Tanggal lahir','Jenis kelamin','Agama','Alamat','HP','Email','KTP (fiktif)','NPWP (fiktif)',
    'Mulai','Masa sewa (bulan)','Akhir kontrak'].map(k=>display[k]),
    [lease.dob,lease.sex,lease.religion,lease.address,lease.phone,lease.email,lease.citizenId,lease.taxId,lease.start,1,'29/02/2028']);
  const revised=saveResident(saved,{...lease,id:p.id,months:'',end:'10/03/2028',phone:'0811'},actor);
  assert.equal(leaseMonths(revised),'');
  assert.equal(revised.end,'2028-03-10');
  assert.deepEqual(revised.profileHistory[0].changes.map(c=>c.key),['phone','months','end']);
  assert.equal(revised.profileHistory[0].actor,actor);
  let body='';
  const handle=operationHandler({modal:(title,html)=>{body=html;},detail:(title,val)=>title+' '+val});
  handle('person-details',revised,{db:saved,actor});
  assert.match(body,/Riwayat perubahan profil/);
  assert.match(body,/29\/02\/2028 → 10\/03\/2028/);
  assert.match(body,/0800 → 0811/);
  assert.throws(()=>saveResident(saved,{...lease,id:p.id,end:'28/02/2028'},actor),/tidak sesuai/);
  assert.equal(p.end,'2028-03-10');
  assert.equal(p.profileHistory.length,1);
});

test('Legacy exact terms are recoverable without inventing a month count for a partial period',()=>{
  assert.equal(leaseMonths({kind:'Penyewa',start:'2028-01-31',end:'2028-02-29'}),1);
  assert.equal(leaseMonths({kind:'Penyewa',start:'2028-01-31',end:'2028-02-20'}),'');
  const db=reset();
  const {draft}=previewCSV(db,'active','lot,name,kind,start,months,dob,taxId\nQ7A,Demo,Penyewa,31/01/2028,1,01/02/1990,NPWP-DEMO',actor);
  assert.deepEqual([draft.people[0].end,draft.people[0].months,draft.people[0].taxId],['2028-02-29',1,'NPWP-DEMO']);
  assert.equal(db.people.length,0);
});

test('Revenue-bearing occupancy dates remain consistent through profile edits, checkout and CSV import',()=>{
  const db=reset();
  saveLot(db,{lot,owner:'Contoh'},actor);
  const initial={lot,kind:'Penyewa',start:'01/02/2026',end:'28/02/2026',name:'Penyewa A'};
  const p=saveResident(db,initial,actor);
  db.invoices.push({id:'QA-1',kind:'MC',period:'2026-02',lot});
  const before=structuredClone(db);
  assert.throws(()=>saveResident(db,{...initial,id:p.id,start:'05/02/2026'},actor),/Finance/);
  assert.throws(()=>endResident(db,p.id,'20/02/2026',actor,'Pindah'),/Finance/);
  assert.deepEqual(db,before);
  saveResident(db,{...initial,id:p.id,end:'31/03/2026',phone:'0000'},actor);
  assert.equal(p.end,'2026-03-31');
  assert.equal(p.phone,'0000');
  endResident(db,p.id,'01/03/2026',actor,'Pindah');
  assert.equal(p.inactive,true);
  assert.equal(p.endedAt,'2026-03-01');
  db.invoices.push({id:'QA-2',kind:'WE',period:'2026-04',lot});
  const csv='lot,name,kind,start,end\nQ7A,Demo,Penyewa,01/04/2026,15/04/2026';
  assert.throws(()=>previewCSV(db,'active',csv,actor),/Finance/);
  db.invoices[1].voided={reason:'Koreksi'};
  assert.equal(previewCSV(db,'active',csv,actor).count,1);
});

test('New ownership history identifies the successor at that transfer and preserves inactive profiles',()=>{
  const db=reset();
  const old=saveResident(db,{lot,kind:'Pemilik',name:'Pemilik A',start:'01/01/2026'},actor);
  saveResident(db,{lot,kind:'Pemilik',name:'Pemilik B',start:'01/03/2026'},actor);
  saveLot(db,{lot,owner:'Pemilik C'},actor);
  assert.equal(old.inactive,true);
  assert.deepEqual(db.ownership.map(x=>[x.name,x.nextOwner]),[['Pemilik B','Pemilik C'],['Pemilik A','Pemilik B']]);
});

test('Ubah Profil reopens the term and allows a manual end date to replace the computed one',async ()=>{
  const db=reset();
  const p=saveResident(db,lease,actor);
  const fields={};
  const field=(name,label,value)=>{
    const handlers={};
    fields[name]={value,addEventListener:(event,fn)=>{handlers[event]=fn;},fire:event=>handlers[event]()};
    return '';
  };
  const empty=()=>'';
  let submit;
  const handle=operationHandler({modal:(title,body,save)=>{submit=save;},input:field,dateField:field,select:empty,detail:empty,
    options:empty,textarea:empty,dialog:{querySelector:()=>({elements:fields})},model:o});
  handle('person-edit',p,{db,actor,finish:empty});
  assert.equal(fields.months.value,1);
  assert.equal(fields.end.value,'29/02/2028');
  fields.months.value='2';
  fields.months.fire('input');
  assert.equal(fields.end.value,'31/03/2028');
  fields.end.value='30/03/2028';
  fields.end.fire('input');
  assert.equal(fields.months.value,'');
  await submit({...lease,months:fields.months.value,end:fields.end.value});
  assert.equal(p.end,'2028-03-30');
  assert.equal(p.months,null);
});
