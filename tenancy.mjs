import * as o from './operations.mjs';
import { dateKey } from './domain.mjs';

export const profileLabels={
  name:'Nama', phone:'HP', email:'Email', dob:'Tanggal lahir', sex:'Jenis kelamin', religion:'Agama',
  citizenId:'KTP (fiktif)', taxId:'NPWP (fiktif)', address:'Alamat', mailingAddress:'Alamat surat',
  intercom:'Interkom', providerId:'ID Provider', fingerprint:'Sidik jari', face:'Wajah', start:'Mulai', months:'Masa sewa (bulan)', end:'Akhir kontrak'
};

// Older profiles stored only the two dates. Never round a partial month into a contractual term.
export function leaseMonths(p) {
  if(p.kind!=='Penyewa'||!p.start||!p.end) return '';
  if(Object.hasOwn(p,'months')) return p.months??'';
  const [y,m]=p.start.split('-').map(Number), [ey,em]=p.end.split('-').map(Number);
  const n=(ey-y)*12+em-m;
  return n>=1&&n<=120&&o.leaseEnd(p.start,n)===p.end?n:'';
}

function snapshot(p) {
  return Object.fromEntries(Object.keys(profileLabels).map(k=>[k,k==='months'?leaseMonths(p):['fingerprint','face'].includes(k)?!!p[k]:p[k]??'']));
}

// The existing ledger is immutable. A correction may affect a new period, but may not
// silently change who owes which days of a period that Finance has already posted.
function changeRenter(db,lot,id,apply) {
  const unit=o.lotOf(db,lot);
  const draft={...db,people:db.people.map(p=>id&&p.id===id?{...p}:p),audit:[]};
  const result=apply(draft);
  const posted=new Set(db.invoices.filter(i=>!i.voided&&i.kind!=='OT'&&i.lot===unit.lot).map(i=>i.period));
  for(const period of posted) {
    if(JSON.stringify(o.occupancy(db,unit,period))!==JSON.stringify(o.occupancy(draft,unit,period))) {
      throw Error('Perubahan mengubah pembagian tagihan '+o.periodLabel(period)+' yang sudah terbit. Koordinasikan koreksi dengan Finance terlebih dahulu.');
    }
  }
  if(id) Object.assign(db.people.find(p=>p.id===id),draft.people.find(p=>p.id===id));
  else db.people.unshift(result);
  db.audit.push(...draft.audit);
  return result;
}

export function saveResident(db,input,actor) {
  const old=input.id&&db.people.find(p=>p.id===input.id);
  const before=old&&snapshot(old);
  let person;
  const count=db.ownership.length;
  if(input.kind==='Penyewa') {
    const months=String(input.months??'').trim();
    if(months) {
      const end=o.leaseEnd(input.start,months);
      if(input.end&&input.end!==end&&dateKey(input.end)!==end) throw Error('Tanggal akhir tidak sesuai masa sewa. Kosongkan jumlah bulan untuk memakai tanggal akhir manual.');
      input={...input,end};
    }
    person=changeRenter(db,input.lot,input.id,draft=>o.savePerson(draft,input,actor));
  } else {
    person=o.savePerson(db,input,actor);
    if(db.ownership.length>count) db.ownership[0].nextOwner=person.name;
  }
  const record=db.people.find(p=>p.id===person.id);
  if(person.kind==='Penyewa') {
    const sameDates=before&&before.start===record.start&&before.end===record.end;
    const months=input.months??(sameDates?before.months:'');
    record.months=Number(months)||null;
  }
  if(before) {
    const after=snapshot(record);
    const changes=Object.keys(before).filter(key=>before[key]!==after[key])
      .map(key=>({key,from:before[key],to:after[key]}));
    if(changes.length) (record.profileHistory??=[]).push({actor,at:new Date().toISOString(),changes});
  }
  return record;
}

export function endResident(db,id,day,actor,reason) {
  const person=db.people.find(p=>p.id===id);
  const end=state=>o.endPerson(state,id,day,actor,reason);
  return person?.kind==='Penyewa'?changeRenter(db,person.lot,id,end):end(db);
}

export function saveLot(db,input,actor) {
  const unit=o.lotOf(db,input.lot);
  if(unit.name&&!String(input.owner??'').trim()&&(unit.str||db.handover?.some(h=>h.lot===unit.lot&&h.complete)))
    throw Error('Nama pemilik unit yang sudah STR tidak boleh dikosongkan.');
  const count=db.ownership.length;
  o.saveUnit(db,input,actor);
  if(db.ownership.length>count) db.ownership[0].nextOwner=unit.name;
}

function unitFields(u){
  return {
    Pemilik:u.name||'',NOP:u.nop||'',Kesiapan:u.status||o.unitStates[0],
    'Luas net (m²)':String(u.area??''),'Luas gross (m²)':String(u.gross??''),
    'Jaminan mulai':o.dateLabel(u.guaranteeStart),'Jaminan akhir':o.dateLabel(u.guaranteeEnd),
    PPJB:o.documentLabel(u,'ppjb'),AJB:o.documentLabel(u,'ajb'),Sertifikat:o.statusLabel(u.certificate)
  };
}

// Both entry points use the same manual form. An owner spelling correction must
// preserve the original profile, whereas a transfer closes it through saveLot.
export function saveUnitEdit(db,input,actor,role){
  if(!['cs','master'].includes(role))throw Error('Hanya TR dan Master yang dapat mengubah unit.');
  actor=String(actor??'').trim();
  if(!actor||actor.length>500)throw Error('Isi nama petugas.');
  const unit=o.lotOf(db,input.lot),before=unitFields(unit);
  const owner=Object.hasOwn(input,'owner')?String(input.owner??'').trim():before.Pemilik;
  if(before.Pemilik&&!owner)throw Error('Nama pemilik tidak boleh dikosongkan.');
  const changedOwner=!!before.Pemilik&&owner!==before.Pemilik;
  const reason=String(input.reason??'').trim();
  if(changedOwner&&!['spelling','transfer'].includes(input.ownerAction))
    throw Error('Pilih koreksi nama atau pergantian pemilik.');
  if((changedOwner&&reason.length<5)||reason.length>500)
    throw Error('Isi alasan perubahan sepanjang 5–500 karakter.');
  const values={lot:unit.lot,owner,reason};
  const keys=['nop','status','ppjbChecked','ppjbDate','ajbChecked','ajbDate','certificate','guaranteeStart','guaranteeEnd'];
  if(role==='master') keys.push('area','gross');
  for(const key of keys)if(Object.hasOwn(input,key))values[key]=input[key];
  const spelling=changedOwner&&input.ownerAction==='spelling';
  const at=new Date().toISOString();
  const edit={...db,audit:[]};
  if(spelling){
    const profiles=db.people.filter(p=>p.lot===unit.lot&&p.kind==='Pemilik'&&!p.inactive);
    if(profiles.some(p=>p.name!==unit.name)||profiles.length>1)
      throw Error('Periksa profil pemilik aktif sebelum mengoreksi nama.');
    // Validate all fields on a copy before changing the unit or its contacts.
    const draft={...unit,name:owner};
    o.saveUnit({units:[draft],audit:edit.audit},values,actor);
    Object.assign(unit,draft);
    const profile=profiles[0];
    if(profile){
      (profile.profileHistory??=[]).push({actor,at,reason,changes:[{key:'name',from:profile.name,to:owner}]});
      profile.name=owner;
    }
  }else saveLot(edit,values,actor);
  const after=unitFields(unit);
  const changes=Object.keys(before).filter(k=>before[k]!==after[k]).map(label=>({label,from:before[label],to:after[label]}));
  if(changes.length){
    const event=spelling?'Koreksi nama pemilik':changedOwner?'Pergantian pemilik':'Ubah unit';
    const entry={event,entity:unit.lot,actor,at,reason};
    (unit.unitChanges??=[]).push({...entry,changes});
    db.audit.push(entry);
  }
  return unit;
}
