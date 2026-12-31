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
  const count=db.ownership.length;
  o.saveUnit(db,input,actor);
  if(db.ownership.length>count) db.ownership[0].nextOwner=o.lotOf(db,input.lot).name;
}
