import {registerScope,assertBonFree} from './bon-register.mjs';
import {handoffHold} from './readiness.mjs';
import {invoicePeriod,isBonItem,isParking,isoDay} from './cycle.mjs';
import {assertOpen,openRange,closure} from './periods.mjs';
import {applyPenalties,penaltyLines,penaltyHolds} from './penalties.mjs';
import {isImageProof} from './proofs.mjs';
import { dateJakarta, dateKey, parseMoney, saveItem, itemRate, isPackage, isBillable, legacyUnitTypes } from './domain.mjs';

export const unitStates = ['Belum siap', 'Standard ready', 'Furnished ready', 'Show unit', 'Jaminan sewa'];
export const peopleTypes = ['Pemilik', 'Penyewa', 'Penghuni'];
export const handoverChecks = ['BAST', 'Kunci', 'House Rule'];
const areas = { A:221.21, C1:109.76, C2:115.15, C3:105.05, C4:105.26, D1:76.94, D2:62.38,
  D3:79.97, S1:66.73, S2:66.73, E1:102.09, E2:102.09, P1:230, P2:230 };
const fields = ['units','people','ownership','handover','meters','invoices','charges','credits','payments','rates','audit','contracts','lotTypes','creditNotes','utilityRates','drafts','approvals'];
const baseTariffs = {electricity:1870,water:7150,ppn:0};
const today = () => dateKey(dateJakarta());
export const currentPeriod = () => dateKey(dateJakarta()).slice(0,7);
export const dateLabel = (iso) => iso ? iso.split('-').reverse().join('/') : '';
export const periodLabel = (period) => /^\d{4}-\d{2}$/.test(period||'') ? period.slice(5)+'/'+period.slice(0,4) : (period||'');
const text = (v) => String(v ?? '').trim();
function need(v, name) {
  const value = text(v);
  if (!value || value.length > 500) throw Error(name + ' wajib diisi (maks. 500 karakter).');
  return value;
}
export const normalizeCode = (v) => text(v).toUpperCase().replace(/[′‘’]/g, "'").replace(/[\s._-]/g,'');
const same = (a,b) => normalizeCode(a) === normalizeCode(b);
export function lotOf(db, lot) {
  const found = db.units.find(u=>u.lot===lot)||db.units.find(u=>same(u.lot,lot));
  if (!found) throw Error('Pilih unit yang terdaftar.');
  return found;
}
function formation(floor) {
  if (floor < 16) return ['A','B1','B2','D1','D2','D3'];
  if (floor < 28) return ['B1','B2','C1','C2','C3','C4'];
  if (floor === 28) return ["B1'","B2'",'S1','S2'];
  if (floor < 37) return ['Ba1','Ba2','E1','E2'];
  return ['P1','P2'];
}
export function inventory() {
  const floors = Array.from({length:32},(_,i)=>i+7).filter(f=>f!==13&&f!==14);
  return ['Queen','Prince'].flatMap(tower=>floors.flatMap(floor=>formation(floor).map(type=>{
    const area = areas[type] ?? (type.startsWith('Ba') ? 127.26 : type.endsWith("'") ? 158.85 : floor < 16 ? 137.38 : 140);
    return { lot:tower[0]+floor+type,tower,floor,type,area,lotType:type+'|'+area,name:'',str:false,status:'Belum siap' };
  })));
}
export function upgrade(db) {
  for (const k of fields) db[k] ??= [];
  const lots = new Map(db.units.map(u=>[normalizeCode(u.lot),u]));
  for (const unit of inventory()) {
    const existing=lots.get(normalizeCode(unit.lot));
    if(existing) existing.lotType??=unit.lotType;
    else db.units.push(unit);
  }
  for (const [lot,type] of Object.entries(legacyUnitTypes)) {
    const existing=lots.get(normalizeCode(lot));
    if(existing) existing.type??=type;
  }
  // Keep archived details intact. A later explicit uncheck takes precedence over old STR data.
  const provider=p=>{if(p?.telkom!=null) p.providerId??=p.telkom;};
  for(const p of db.people){
    provider(p);
    for(const m of p.members||[]) provider(m);
  }
  for(const h of db.handover){
    provider(h.details);
    const unit=lots.get(normalizeCode(h.lot));
    if(unit&&(h.checks?.includes('PPJB')||text(h.details?.ppjb))) unit.ppjbChecked??=true;
  }
  for(const unit of db.units){
    if(unit.legal==='PPJB') unit.ppjbChecked??=true;
    if(unit.legal==='AJB') unit.ajbChecked??=true;
    if(unit.legal==='Sertifikat') unit.certificate??=true;
  }
  if (!db.utilityRates.length) db.utilityRates.push({id:'UTL-2026-01',period:'2026-01',...baseTariffs,actor:'Data awal',voided:null});
  for (const sample of [
    {code:'HK-GREASE',description:'Pencucian greasetrap (demo)',group:'Cleaning',price:20000},
    {code:'HK-MINGGU',description:'Cleaning Mingguan (demo)',group:'Paket mingguan',quota:2,price:150000},
    {code:'HK-BULAN',description:'Cleaning Bulanan (demo)',group:'Paket bulanan',quota:8,price:550000},
  ]) {
    if (!db.items.some(item=>item.code===sample.code)) saveItem(db,sample);
  }
  if(!db.bonCatalogVersion){
    // Example rates for the demo. A saved catalogue, including disabled items, is authoritative.
    for(const [code,description,price,quantityUnit] of [
      ['BON-AQUA','Aqua isi ulang 19 L',20000,'galon'],
      ['BON-GAS','Gas isi ulang 5,5 kg',150000,'tabung'],
      ['BON-LAUNDRY','Laundry cuci & lipat',12000,'kg'],
      ['BON-SETRIKA','Laundry cuci & setrika',16000,'kg'],
      ['PARKIR-TAMBAHAN','Parkir tambahan',250000,'kendaraan'],
    ])if(!db.items.some(item=>same(item.code,code)||same(item.description,description)))
      saveItem(db,{code,description,price,quantityUnit});
    db.bonCatalogVersion=1;
  }
  return db;
}
export function unitSearch(unit, query) {
  const q = text(query).normalize('NFKD').replace(/[\u0300-\u036f]/g,'');
  if (!q) return true;
  const numeric = /^(queen|prince|q|p)?[\s-]*(\d{1,2})(?:[\s-]*([a-z][a-z0-9'′’]*))?$/i.exec(q);
  if (numeric && unit.tower) {
    const [,tower,floor,type] = numeric;
    return (!tower || unit.tower.toLowerCase().startsWith(tower.toLowerCase()))
      && Number(floor) === unit.floor && (!type || normalizeCode(unit.type).startsWith(normalizeCode(type)));
  }
  if (/^(q|p|queen|prince)$/i.test(q)) return Boolean(unit.tower?.toLowerCase().startsWith(q.toLowerCase()));
  if (/^[a-z]{1,2}[0-9]?'?$/i.test(q) && unit.type) return normalizeCode(unit.type).startsWith(normalizeCode(q));
  const key = normalizeCode(q);
  return [unit.lot,unit.name,unit.type,unit.tower].some(value=>normalizeCode(value).includes(key));
}
function date(v, label, optional=false) {
  const raw = text(v);
  if (!raw && optional) return '';
  const key = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? dateKey(dateLabel(raw)) : dateKey(raw);
  if (!key) throw Error(label + ' tidak valid.');
  return key;
}
function amount(v, label, min=0) {
  const n = parseMoney(v);
  if (!Number.isSafeInteger(n) || n < min || n > 9e10) throw Error(label + ' harus Rupiah bulat yang valid.');
  return n;
}
function meter(v) {
  const value = text(v).replace(',','.');
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) throw Error('Meter wajib diisi dengan angka, maksimal dua desimal.');
  return Math.round(Number(value)*100);
}
function writeAudit(db,event,entity,actor,reason) {
  db.audit.push({event,entity,actor:need(actor,'Nama petugas'),at:new Date().toISOString(),...(reason?{reason}:{})});
}
// Reversals never delete: the record stays with who cancelled it, when and why.
function voidMark(reason,actor) {
  const why=need(reason,'Alasan');
  if(why.length<5) throw Error('Alasan minimal 5 karakter.');
  return {reason:why,actor:need(actor,'Nama petugas'),at:new Date().toISOString()};
}
function shiftDay(key,days) {
  const then=new Date(key+'T00:00:00Z');
  then.setUTCDate(then.getUTCDate()+days);
  return then.toISOString().slice(0,10);
}
const daysInclusive=(from,to)=>(Date.parse(to)-Date.parse(from))/86400000+1;
const earlier=(a,b)=>a<b?a:b;
const later=(a,b)=>a>b?a:b;
function dateWithin(value,label,{min,minReason,max=today(),maxReason='tidak boleh di masa depan'}) {
  const key=date(value,label);
  if(key<min) throw Error(label+' '+minReason+'.');
  if(key>max) throw Error(label+' '+maxReason+'.');
  return key;
}
const tenYearsAgo=()=>(Number(today().slice(0,4))-10)+today().slice(4,8)+'01';
// Start once per synchronous write so a full-year batch need not rescan every prior ID per invoice.
function sequence(rows) {
  let last=0;
  for(const r of rows){
    const key=String(r.id);
    last=Math.max(last,Number(key.slice(key.lastIndexOf('-')+1))||0);
  }
  return prefix=>prefix+'-'+String(++last).padStart(4,'0');
}
const id=(rows,prefix)=>sequence(rows)(prefix);
function areaValue(input,label,optional=false) {
  const raw=text(input).replace(',','.');
  if(!raw&&optional) return null;
  if(!/^\d{1,4}(?:\.\d{1,2})?$/.test(raw)||Number(raw)<=0) throw Error(label+' harus angka positif dengan maksimal dua desimal.');
  return Number(raw);
}
const typeKey=u=>u.lotType || u.type+'|'+u.area;
export function lotTypeRows(db) {
  const rows=new Map();
  for (const unit of db.units.filter(u=>u.type&&u.area)) {
    const id=typeKey(unit);
    const row=rows.get(id)||{id,type:unit.type,area:Number(id.split('|').at(-1)),gross:null,ipl:17500,sf:0,count:0};
    row.count++;
    rows.set(id,row);
  }
  for (const entry of db.lotTypes.filter(t=>!t.archived)) rows.set(entry.id,{count:0,...rows.get(entry.id),...entry});
  return [...rows.values()];
}
export function saveLotType(db,input,actor) {
  const type=need(input.type,'Kode tipe').toUpperCase();
  const area=areaValue(input.area,'Luas net');
  const gross=areaValue(input.gross,'Luas gross',true);
  if (gross!==null&&gross<area) throw Error('Luas gross harus setidaknya sama dengan luas net.');
  const id=input.id||type+'|'+area;
  const existing=lotTypeRows(db).find(row=>row.id===id);
  if (!input.id&&existing) throw Error('Tipe dengan luas tersebut sudah terdaftar.');
  const details={id,type,area,gross,ipl:amount(input.ipl,'Tarif IPL'),sf:amount(input.sf,'Tarif SF')};
  if(existing?.count&&existing.type.toUpperCase()!==type) throw Error('Kode tipe yang sudah digunakan tidak dapat diganti.');
  if(existing?.count&&existing.area!==area) throw Error('Luas unit yang sudah terdaftar diubah dari Lot Master File.');
  const entry=db.lotTypes.find(x=>x.id===id);
  if(entry) Object.assign(entry,details,{archived:null}); else db.lotTypes.push(details);
  writeAudit(db,'tipe unit',id,actor);
}
export function archiveLotType(db,id,reason,actor) {
  if(db.units.some(u=>typeKey(u)===id)) throw Error('Tipe ini masih dipakai oleh unit.');
  const entry=db.lotTypes.find(r=>r.id===id&&!r.archived);
  if(!entry) throw Error('Tipe unit tidak ditemukan.');
  entry.archived=voidMark(reason,actor);
  writeAudit(db,'arsip tipe unit',id,actor,entry.archived.reason);
}
function checked(value,label) {
  const flag=text(value).toLowerCase();
  if(['1','ya','true','on'].includes(flag))return true;
  if(['','0','tidak','false','off'].includes(flag))return false;
  throw Error(label+' harus Ya atau Tidak.');
}
export const statusLabel=flag=>flag?'Ya':'—';
export function documentLabel(unit,key) {
  return unit?.[key+'Checked']?[statusLabel(true),dateLabel(unit[key+'Date'])].filter(Boolean).join(' · '):'—';
}
// Single source of truth for both Lot Master and STR. Old CSVs may still supply legal.
export function unitDocuments(unit,input={}) {
  const legacy=text(input.legal);
  if(legacy&&!['PPJB','AJB','Sertifikat'].includes(legacy))throw Error('Status dokumen tidak valid.');
  const result={};
  for(const key of ['ppjb','ajb']){
    const label=key.toUpperCase(),flag=key+'Checked',day=key+'Date';
    const enabled=input[flag]!=null?checked(input[flag],label):
      legacy===label||!!text(input[day])||(unit[flag]??(unit.legal===label));
    if(!enabled&&text(input[day])&&text(input[day])!==dateLabel(unit[day])&&input[day]!==unit[day])
      throw Error('Centang '+label+' untuk menyimpan tanggalnya.');
    result[flag]=enabled;
    result[day]=enabled?date(input[day]??unit[day],'Tanggal '+label,true):'';
  }
  result.certificate=checked(input.certificate??(legacy==='Sertifikat'||(unit.certificate??(unit.legal==='Sertifikat'))),'Sertifikat');
  result.legal=result.certificate?'Sertifikat':result.ajbChecked?'AJB':result.ppjbChecked?'PPJB':'';
  return result;
}
export function saveUnit(db, input, actor) {
  const u=lotOf(db,input.lot);
  const name=text(input.owner);
  if (name.length>120) throw Error('Nama pemilik maksimal 120 karakter.');
  const status=text(input.status)||u.status||unitStates[0];
  if (!unitStates.includes(status)) throw Error('Status unit tidak valid.');
  const docs=unitDocuments(u,input);
  const guaranteeStart=status==='Jaminan sewa'?date(input.guaranteeStart??u.guaranteeStart,'Awal jaminan'):'';
  const guaranteeEnd=status==='Jaminan sewa'?date(input.guaranteeEnd??u.guaranteeEnd,'Akhir jaminan'):'';
  if (guaranteeEnd<guaranteeStart) throw Error('Akhir jaminan harus setelah tanggal mulai.');
  const cluster=Object.hasOwn(input,'cluster')?text(input.cluster).slice(0,80):u.cluster;
  const nop=Object.hasOwn(input,'nop')?text(input.nop).slice(0,80):u.nop;
  const area=Object.hasOwn(input,'area')?areaValue(input.area,'Luas net',!u.tower):u.area;
  const gross=Object.hasOwn(input,'gross')?areaValue(input.gross,'Luas gross',true):u.gross;
  if(gross!=null&&area!=null&&gross<area) throw Error('Luas gross harus setidaknya sama dengan luas net.');
  if (u.name&&u.name!==name) {
    const endedAt=dateKey(dateJakarta());
    db.ownership.unshift({id:id(db.ownership,'OWN'),lot:u.lot,name:u.name,end:endedAt,reason:text(input.reason)||'Perubahan pemilik',actor});
    for (const p of db.people.filter(p=>p.lot===u.lot&&p.kind==='Pemilik'&&!p.inactive&&p.name===u.name)) {
      Object.assign(p,{inactive:true,endedAt,endReason:text(input.reason)||'Perubahan pemilik',endedBy:actor});
    }
  }
  Object.assign(u,{name,status,...docs,guaranteeStart,guaranteeEnd,area,gross,cluster,nop});
  writeAudit(db,'unit',u.lot,actor);
}
export function leaseEnd(start,months) {
  const key=date(start,'Tanggal mulai');
  const n=Number(months);
  if(!Number.isInteger(n)||n<1||n>120) throw Error('Masa sewa harus 1–120 bulan.');
  const [y,m,day]=key.split('-').map(Number);
  const last=new Date(Date.UTC(y,m-1+n+1,0)).getUTCDate();
  return new Date(Date.UTC(y,m-1+n,Math.min(last,day))).toISOString().slice(0,10);
}
const profileKeys=['email','phone','address','mailingAddress','intercom','providerId','citizenId','taxId','sex','religion'];
function profile(input,previous={}) {
  return {...Object.fromEntries(profileKeys.map(key=>[key,text(input[key]??previous[key]).slice(0,200)])),
    fingerprint:checked(input.fingerprint??previous.fingerprint,'Sidik jari'),
    face:checked(input.face??previous.face,'Wajah')};
}
export function savePerson(db,input,actor) {
  const unit=lotOf(db,input.lot);
  const kind=input.kind;
  if (!peopleTypes.includes(kind)) throw Error('Pilih jenis penghuni.');
  const name=need(input.name,'Nama penghuni');
  const start=date(input.start,'Tanggal mulai');
  const end=date(input.end,'Tanggal akhir',kind!=='Penyewa');
  if (end&&end<start) throw Error('Tanggal akhir mendahului tanggal mulai.');
  const former=db.people.find(p=>p.id===input.id);
  if (input.id&&!former) throw Error('Data penghuni tidak ditemukan.');
  if (former?.inactive) throw Error('Penghuni nonaktif tersimpan di riwayat.');
  if(former&&(former.lot!==unit.lot||former.kind!==kind)) throw Error('Unit dan peran penghuni tetap. Catat keluar dahulu untuk pindah.');
  if(kind==='Penyewa'&&db.people.some(p=>p.id!==input.id&&p.lot===unit.lot&&p.kind==='Penyewa'&&p.start<=end&&(p.endedAt||p.end)>=start)){
    throw Error('Periode penyewa bertumpang tindih pada unit ini.');
  }
  const household=Object.hasOwn(input,'household')?text(input.household).split('\n').map(s=>s.trim()).filter(Boolean):former?.household||[];
  if(household.length>15||household.some(s=>s.length>120)) throw Error('Maksimal 15 anggota keluarga.');
  if(kind==='Pemilik'&&db.people.some(p=>p.id!==input.id&&p.lot===unit.lot&&p.kind==='Pemilik'&&!p.inactive&&p.name===name)) {
    throw Error('Pemilik sudah tercatat. Pilih Ubah Profil.');
  }
  const dob=date(input.dob??former?.dob,'Tanggal lahir',true);
  const details=profile(input,former);
  if(kind==='Pemilik'&&unit.name!==name) saveUnit(db,{...unit,owner:name},actor);
  const person={id:former?.id||id(db.people,'RES'),lot:unit.lot,kind,name,start,end,household,dob,
    ...details,members:former?.members||[],inactive:false,endedAt:'',endReason:'',endedBy:''};
  if (former) Object.assign(former,person); else db.people.unshift(person);
  writeAudit(db,'penghuni',person.id,actor);
  return person;
}
export function addMember(db,identifier,input,actor) {
  const p=db.people.find(row=>row.id===identifier&&!row.inactive);
  if(!p) throw Error('Pilih penghuni aktif.');
  const name=need(input.name,'Nama anggota');
  const members=p.members||[];
  if(members.length+(p.household?.length||0)>=15||members.some(m=>m.name.toLowerCase()===name.toLowerCase())||
    p.household?.some(n=>n.toLowerCase()===name.toLowerCase())) throw Error('Anggota sudah tercatat atau keluarga sudah mencapai batas 15 orang.');
  p.members=[...members,{name,relation:need(input.relation,'Hubungan keluarga'),dob:date(input.dob,'Tanggal lahir',true),...profile(input)}];
  writeAudit(db,'anggota keluarga',identifier,actor);
}
export function endPerson(db, identifier, day, actor, reason='Akhir masa tinggal') {
  const p=db.people.find(row=>row.id===identifier&&!row.inactive);
  if(!p) throw Error('Pilih penghuni aktif.');
  const endedAt=date(day,'Tanggal keluar');
  if(endedAt<p.start || (p.end&&endedAt>p.end)||endedAt>dateKey(dateJakarta())) throw Error('Tanggal keluar di luar masa tinggal atau belum terjadi.');
  const endReason=need(reason,'Alasan keluar');
  if(p.kind==='Pemilik') {
    const u=lotOf(db,p.lot);
    if(u.name===p.name) {
      saveUnit(db,{...u,owner:'',reason:endReason},actor);
      const history=db.ownership.find(r=>r.lot===p.lot&&r.name===p.name);
      if(history) history.end=endedAt;
    }
  }
  Object.assign(p,{inactive:true,endedAt,endReason,endedBy:actor});
  writeAudit(db,'keluar',p.id,actor);
}
export function activePerson(p, at=dateKey(dateJakarta())) {
  return p.start<=at && (!p.end||p.end>=at) && (!p.endedAt||p.endedAt>=at) && !p.inactive;
}
export function saveHandover(db,input,actor) {
  const u=lotOf(db,input.lot);
  const first=db.handover.find(h=>h.lot===u.lot);
  const h=first||{lot:u.lot,invitations:[],checks:[]};
  if (input.invite) {
    const invited=dateWithin(input.invited,'Tanggal undangan',{min:tenYearsAgo(),minReason:'terlalu lama. Periksa tahunnya',
      max:leaseEnd(today(),12),maxReason:'lebih dari satu tahun ke depan. Periksa tahunnya'});
    if(h.complete) throw Error('Serah terima sudah selesai.');
    if(h.invitations.length>=3) throw Error('Tiga undangan telah dicatat.');
    if(h.invitations.length&&invited<=h.invitations.at(-1)) throw Error('Undangan baru harus setelah undangan terakhir.');
    h.invitations.push(invited);
  } else {
    if (h.complete) throw Error('Serah terima sudah selesai.');
    const docs=unitDocuments(u,input);
    const checks=handoverChecks.filter(x=>input.checks?.includes(x));
    if (input.complete) {
      if(!u.name||checks.length!==handoverChecks.length) throw Error('Lengkapi nama pemilik dan checklist terlebih dahulu.');
      const invited=h.invitations.at(-1);
      const completed=dateWithin(input.completed,'Tanggal STR',invited
        ? {min:invited,minReason:'tidak boleh sebelum tanggal undangan '+dateLabel(invited)}
        : {min:tenYearsAgo(),minReason:'terlalu lama. Periksa tahunnya'});
      const number=(value,label)=>{
        const raw=text(value)||'0';
        if(!/^\d{1,3}$/.test(raw)) throw Error(label+' harus bilangan bulat 0–999.');
        return Number(raw);
      };
      const paidDate=text(input.paidDate)?dateWithin(input.paidDate,'Tanggal bayar IPL/SF',
        {min:tenYearsAgo(),minReason:'terlalu lama. Periksa tahunnya'}):'';
      if(input.paidPeriod) monthBounds(input.paidPeriod);
      h.details={officer:need(actor,'Petugas STR'),paidDate,paidPeriod:input.paidPeriod||'',
        advanceMonths:number(input.advanceMonths,'Periode dibayar'),nextMonths:number(input.nextMonths,'Bulan berikutnya'),
        keys:number(input.keys,'Kunci'),fingerprint:checked(input.fingerprint,'Sidik jari'),face:checked(input.face,'Wajah'),
        intercom:text(input.intercom).slice(0,80),providerId:text(input.providerId).slice(0,200)};
      h.complete=completed;
      u.str=true;
      u.strDate=h.complete;
    }
    Object.assign(u,docs);
    h.checks=checks;
  }
  if (!first) db.handover.push(h);
  writeAudit(db,input.invite?'undangan':'serah terima',u.lot,actor);
}
export function monthBounds(period) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(period)) throw Error('Periode tagihan tidak valid.');
  const [y,m]=period.split('-').map(Number);
  const d=new Date(Date.UTC(y,m,0)).getUTCDate();
  const next=period+'-20';
  return {start:period+'-01',end:period+'-'+d,days:d,due:next};
}
export function saveRates(db,input,actor) {
  assertOpen(db,input.period);
  const lot=input.lot==='*'?'*':lotOf(db,input.lot).lot;
  monthBounds(input.period);
  const row={id:lot+'|'+input.period,lot,period:input.period};
  for(const kind of ['ipl','sf']) {
    if(text(input[kind])) row[kind]=amount(input[kind],'Tarif '+kind.toUpperCase());
  }
  if(!Object.hasOwn(row,'ipl')&&!Object.hasOwn(row,'sf')) throw Error('Isi setidaknya satu tarif.');
  const before=db.rates.find(x=>x.id===row.id);
  const latest={...before,...row};
  for (const kind of ['ipl','sf']) {
    if(Object.hasOwn(row,kind)) latest[kind+'Updated']=db.rates.reduce((n,r)=>Math.max(n,r[kind+'Updated']||0),0)+1;
  }
  if(before) Object.assign(before,latest); else db.rates.push(latest);
  writeAudit(db,'tarif',row.id,actor);
}
export function rateFor(db,lot,period) {
  const unit=db.units.find(u=>u.lot===lot);
  const type=unit&&db.lotTypes.find(t=>t.id===typeKey(unit));
  const eligible=db.rates.filter(r=>r.period<=period&&(r.lot===lot||r.lot==='*'&&unit?.tower));
  // Latest period first; within one period the unit's own rate wins over the rate for all units.
  const get=kind=>eligible.filter(r=>r[kind]!=null)
    .sort((a,b)=>b.period.localeCompare(a.period)||Number(b.lot===lot)-Number(a.lot===lot)||(b[kind+'Updated']||0)-(a[kind+'Updated']||0))[0]?.[kind]??type?.[kind];
  return {ipl:get('ipl')??17500,sf:get('sf')??0};
}
export function utilityRateFor(db,period) {
  const rows=db.utilityRates.filter(r=>!r.voided).sort((a,b)=>b.period.localeCompare(a.period));
  return rows.find(r=>r.period<=period)||null;
}
export function saveUtilityRate(db,input,actor) {
  assertOpen(db,input.period);
  monthBounds(input.period);
  const percent=text(input.ppn).replace(',','.')||'0';
  if(!/^\d{1,2}(?:\.\d{1,2})?$/.test(percent)) throw Error('PPN harus 0–99,99 persen.');
  const values={electricity:amount(input.electricity,'Tarif listrik'),water:amount(input.water,'Tarif air'),ppn:Number(percent)};
  // Optional monthly amounts in Rupiah. They are not inferred from electricity consumption.
  values.fixed=amount(text(input.fixed)||'0','Beban tetap');
  values.pju=amount(text(input.pju)||'0','PJU');
  const ppju=text(input.ppju).replace(',','.')||'0';
  if(!/^\d{1,2}(?:\.\d{1,2})?$/.test(ppju)||Number(ppju)&&values.pju)throw Error('Pilih PJU tetap atau PPJU listrik dalam persen, bukan keduanya.');
  values.ppju=Number(ppju);
  const id='UTL-'+input.period, before=db.utilityRates.find(r=>r.id===id);
  const row={id,period:input.period,...values,actor:need(actor,'Nama petugas'),at:new Date().toISOString(),voided:null};
  if(before) {
    const {history=[],...previous}=before;
    Object.assign(before,row,{history:[...history,previous]});
  } else db.utilityRates.push(row);
  writeAudit(db,'tarif utilitas',id,actor);
}
export function archiveUtilityRate(db,identifier,reason,actor) {
  const row=db.utilityRates.find(r=>r.id===identifier&&!r.voided);
  if(!row) throw Error('Pilih tarif yang masih berlaku.');
  assertOpen(db,row.period);
  if(db.utilityRates.filter(r=>!r.voided).length===1) throw Error('Setidaknya satu tarif utilitas harus berlaku. Tambahkan tarif pengganti dahulu.');
  row.voided=voidMark(reason,actor);
  writeAudit(db,'arsip tarif utilitas',identifier,actor,row.voided.reason);
}
export const contractPackages = db => db.items.filter(i=>isPackage(i)&&i.active!==false);
export function saveContract(db,input,actor) {
  const unit=lotOf(db,input.lot);
  const pkg=contractPackages(db).find(x=>x.code===input.code);
  if(!pkg) throw Error('Pilih paket aktif dari Master Data.');
  const start=date(input.start,'Mulai kontrak'), end=date(input.end,'Akhir kontrak');
  openRange(db,start,end);
  if(start>end||db.contracts.some(x=>!x.voided&&x.lot===unit.lot&&x.start<=end&&x.end>=start)) {
    throw Error('Tanggal kontrak tidak valid atau bertumpang tindih.');
  }
  const rate=itemRate(pkg,unit);
  if(!Number.isSafeInteger(rate)) throw Error('Tarif paket untuk tipe unit ini belum tersedia.');
  const row={id:id(db.contracts,'HK'),lot:unit.lot,code:pkg.code,packageName:pkg.description,
    group:pkg.group,quota:pkg.quota,rate,start,end,actor};
  db.contracts.push(row);
  writeAudit(db,'kontrak kebersihan',row.id,actor);
}
// A contract end date is inclusive. Compare payable cycles, not simply dates.
// A GM can remove an earned cycle only while its invoice is still unissued.
function checkContractChange(db,row,end,role){
  if(!['master','cs','hk'].includes(role))throw Error('Tidak berwenang mengubah kontrak Housekeeping.');
  openRange(db,end?shiftDay(end,1):row.start,row.end);
  const next={...row,end};
  const billed=db.invoices.find(i=>!i.voided&&i.charges?.some(c=>c.contract===row.id&&
    (!end||contractCycles(next,c.period||i.period)!==c.qty)));
  if(billed)throw Error('Kontrak sudah ditagih di '+billed.id+'. Koordinasikan koreksi invoice dengan Finance terlebih dahulu.');
  const through=earlier(row.end,today());
  if(role==='master'||row.start>through||end>=through)return;
  // Both weekly and monthly plans start at least one cycle in each full
  // intervening month. Inspect the two partial months at the boundaries.
  const from=end.slice(0,7),to=through.slice(0,7);
  const earned={...row,end:through};
  if(!end||monthIndex(to)-monthIndex(from)>1||
    [from,to].some(period=>contractCycles(earned,period)>contractCycles(next,period))){
    throw Error('Hanya GM (Master) yang dapat membatalkan siklus Housekeeping yang sudah dimulai.');
  }
}
export function endContract(db,identifier,input,actor,role) {
  const row=db.contracts.find(x=>x.id===identifier&&!x.endedBy&&!x.voided);
  const end=date(input.end,'Akhir kontrak');
  if(!row||end<row.start||end>=row.end) throw Error('Pilih tanggal yang lebih awal dalam masa kontrak.');
  checkContractChange(db,row,end,role);
  const mark=voidMark(input.reason,actor);
  Object.assign(row,{originalEnd:row.end,end,endedBy:mark.actor,endedAt:mark.at,reason:mark.reason});
  writeAudit(db,'akhiri kontrak',identifier,mark.actor,row.originalEnd+' → '+end+' · '+mark.reason);
}
export function voidContract(db,identifier,reason,actor,role) {
  const row=db.contracts.find(x=>x.id===identifier&&!x.voided);
  if(!row) throw Error('Pilih kontrak yang belum dibatalkan.');
  checkContractChange(db,row,'',role);
  row.voided=voidMark(reason,actor);
  writeAudit(db,'batal kontrak',identifier,actor,row.voided.reason);
}
export function saveBreak(db,input,actor) {
  const u=lotOf(db,input.lot);
  const from=date(input.from,'Mulai IPL break',true), until=date(input.until,'Akhir IPL break',true);
  if ((from||until)&&(!from||!until||until<from)) throw Error('Isi kedua tanggal IPL break dengan urutan yang benar.');
  openRange(db,from,until);
  openRange(db,u.iplBreak?.from,u.iplBreak?.until);
  u.iplBreak=from?{from,until}:null;
  writeAudit(db,'IPL break',u.lot,actor);
}
export function saveCredit(db,input,actor) {
  const u=lotOf(db,input.lot);
  monthBounds(input.start);
  monthBounds(input.end);
  openRange(db,input.start,input.end);
  const reference=need(input.reference,'Referensi');
  const component=input.component??'ipl';
  if(!['ipl','sf'].includes(component)) throw Error('Pilih komponen prabayar IPL atau SF.');
  // One STR receipt may cover both balances. Reject a second entry for the same component.
  if(input.end<input.start || db.credits.some(r=>!r.voided&&r.lot===u.lot&&(r.component||'ipl')===component&&same(r.reference,reference))) throw Error('Periksa periode atau referensi prabayar ganda.');
  const paid=amount(input.amount,'Prabayar',1);
  db.credits.push({id:id(db.credits,component.toUpperCase()),lot:u.lot,component,start:input.start,end:input.end,amount:paid,balance:paid,reference,actor:need(actor,'Nama petugas')});
  writeAudit(db,'prabayar',u.lot,actor);
  return db.credits.at(-1);
}

// A handover form records a claim, never a cash receipt. Only Finance can match it to a
// separately recorded credit. Without a complete period, keep the claim visible in all periods.
const monthIndex=period=>Number(period.slice(0,4))*12+Number(period.slice(5))-1;
function strClaim(db,lot) {
  const h=db.handover.find(x=>x.lot===lot&&x.complete);
  const d=h?.details;
  if(!d||!(d.paidDate||d.paidPeriod||d.advanceMonths)) return null;
  return h;
}
function coversClaim(credit,claim,component) {
  const {paidPeriod,advanceMonths}=claim.details;
  return credit&&!credit.voided&&(credit.component||'ipl')===component&&credit.lot===claim.lot&&(!paidPeriod||
    (credit.start<=paidPeriod&&monthIndex(credit.end)>=monthIndex(paidPeriod)+(advanceMonths||1)-1));
}
export function strHold(db,lot,period) {
  const h=strClaim(db,lot);
  if(!h) return null;
  const {paidPeriod,advanceMonths}=h.details;
  if(period&&paidPeriod&&advanceMonths) {
    const index=monthIndex(period)-monthIndex(paidPeriod);
    if(index<0||index>=advanceMonths) return null;
  }
  // Voiding a linked credit restores the hold and requires a fresh review.
  const review=h.reconciliations?.at(-1);
  const matches=(id,component)=>id==='none'||coversClaim(db.credits.find(c=>c.id===id),h,component);
  if(review&&matches(review.creditId,'ipl')&&matches(review.sfCreditId??'none','sf')) return null;
  return h.details;
}
export function reconcileSTR(db,input,actor) {
  const {lot}=lotOf(db,input.lot);
  if(!strHold(db,lot)) throw Error('Tidak ada pembayaran STR yang menunggu rekonsiliasi untuk '+lot+'.');
  const h=strClaim(db,lot), creditId=need(input.creditId,'Keputusan rekonsiliasi');
  const sfCreditId=need(input.sfCreditId??'none','Keputusan rekonsiliasi SF');
  if(h.details.paidPeriod)assertOpen(db,h.details.paidPeriod);
  if(h.details.paidDate)assertOpen(db,h.details.paidDate);
  const row={...voidMark(input.reason,actor),creditId,sfCreditId};
  for(const [component,key] of [['ipl','creditId'],['sf','sfCreditId']]) {
    if(row[key]==='none') continue;
    const credit=db.credits.find(c=>c.id===row[key]);
    if(!coversClaim(credit,h,component)||credit.balance<=0&&h.reconciliations?.at(-1)?.[key]!==row[key]) {
      throw Error('Pilih prabayar '+component.toUpperCase()+' aktif untuk unit dan seluruh periode STR yang masih memiliki saldo.');
    }
    const snapshot={reference:credit.reference,amount:credit.amount,balance:credit.balance};
    if(component==='ipl') Object.assign(row,snapshot);
    else row.sf=snapshot;
  }
  (h.reconciliations??=[]).push(row);
  const links=[creditId,sfCreditId].filter(id=>id!=='none').join(' + ');
  writeAudit(db,'rekonsiliasi STR',lot,actor,(links||'Tanpa prabayar')+' · '+row.reason);
  return row;
}
// Invoices issued before creditUse was recorded only say how much IPL credit they consumed.
const usesCredit=(inv,credit)=>inv.creditUse?inv.creditUse.some(x=>x.id===credit.id)
  :credit.component!=='sf'&&inv.credit>0&&inv.lot===credit.lot&&credit.start<=inv.period&&credit.end>=inv.period;
export function voidCredit(db,identifier,reason,actor) {
  const row=db.credits.find(x=>x.id===identifier&&!x.voided);
  if(!row) throw Error('Pilih prabayar yang belum dibatalkan.');
  openRange(db,row.start,row.end);
  const invoice=db.invoices.find(i=>!i.voided&&usesCredit(i,row));
  if(invoice) throw Error('Prabayar sudah dipakai di '+invoice.id+'. Batalkan invoice tersebut dahulu.');
  row.voided=voidMark(reason,actor);
  writeAudit(db,'batal prabayar',identifier,actor,row.voided.reason);
}
function meterFlags(row,previous) {
  const e=row.e1-row.e0, w=row.w1-row.w0, names=[];
  if(previous&&(previous.e1!==row.e0||previous.w1!==row.w0)) names.push('Meter awal berbeda dari catatan terakhir');
  if(e>200000||w>5000) names.push('Pemakaian melewati ambang');
  if(previous) {
    const priorE=previous.e1-previous.e0, priorW=previous.w1-previous.w0;
    if((e>=2*priorE&&e-priorE>=10000)||(w>=2*priorW&&w-priorW>=500)) names.push('Pemakaian melonjak');
  }
  return names;
}
// A corrected reading changes what the next month should open with, so an earlier approval no longer holds.
function recheckNextMeter(db,row,actor,next) {
  if(!next) return;
  const flags=meterFlags(next,row);
  if(!flags.length&&!next.flags.length) return;
  if(next.confirmed) next.reviews=[...(next.reviews||[]),{confirmed:next.confirmed,confirmedBy:next.confirmedBy,flags:next.flags}];
  Object.assign(next,{flags,confirmed:'',confirmedBy:''});
  writeAudit(db,'periksa ulang meter',next.id,actor,'Koreksi periode '+row.period);
}
export const meterPhoto=f=>isImageProof(f)||typeof f?.data==='string'&&/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(f.data);
export function saveMeter(db,input,actor,role='eng') {
  if(!['eng','master'].includes(role)) throw Error('Hanya Engineering atau GM yang dapat mencatat meter.');
  assertOpen(db,input.period);
  const u=lotOf(db,input.lot);
  const bound=monthBounds(input.period);
  if(activeInvoices(db,u.lot,input.period).some(r=>coversComponent(r,'we'))) throw Error('Tagihan telah diterbitkan. Meter periode ini terkunci.');
  const readDate=date(input.date,'Tanggal baca');
  if(input.cycle===true){
    if(readDate>today()||invoicePeriod(readDate,'meter')!==input.period)throw Error('Tanggal baca di luar siklus invoice atau belum terjadi.');
  }else if (readDate<bound.start||readDate>bound.end) throw Error('Tanggal baca di luar periode.');
  const e0=meter(input.e0),e1=meter(input.e1),w0=meter(input.w0),w1=meter(input.w1);
  if (e1<e0||w1<w0) throw Error('Meter akhir tidak boleh kurang dari meter awal.');
  const photos=[input.ePhoto||null,input.wPhoto||null];
  if(photos.some(f=>f&&!meterPhoto(f))) throw Error('Foto meter harus berupa gambar JPG, PNG, GIF atau WebP.');
  const key=u.lot+'|'+input.period;
  let previous,old,next;
  for(const reading of db.meters){
    if(reading.lot!==u.lot)continue;
    if(reading.id===key)old=reading;
    if(reading.period<input.period&&(!previous||reading.period>previous.period))previous=reading;
    if(reading.period>input.period&&(!next||reading.period<next.period))next=reading;
  }
  if(old&&!!old.cycle!==(input.cycle===true))throw Error('Koreksi meter melalui siklus asalnya.');
  if(input.cycle===true&&(previous?.date>=readDate||next?.date<=readDate))throw Error('Tanggal baca bertumpuk dengan periode lain. Periksa riwayat meter unit.');
  if(old&&!input.edit) throw Error('Meter periode ini sudah ada. Pilih Koreksi.');
  if(input.edit&&input.edit!==key) throw Error('Koreksi hanya berlaku untuk unit dan periode yang dipilih.');
  const row={id:key,lot:u.lot,period:input.period,date:readDate,...(input.cycle===true?{cycle:true}:{}),e0,e1,w0,w1,flags:meterFlags({e0,e1,w0,w1},previous),actor,actorRole:role,
    confirmed:'',confirmedBy:'',photos,
    history:old?[...(old.history||[]),{date:old.date,e0:old.e0,e1:old.e1,w0:old.w0,w1:old.w1,actor:old.actor,confirmed:old.confirmed,photos:old.photos}]:[]};
  const changed=!old||['e0','e1','w0','w1'].some(k=>old[k]!==row[k]);
  // Check before mutating either reading. A later invoice depends on this baseline.
  if(changed) {
    if(next)assertOpen(db,next.period);
    const locked=next&&activeInvoices(db,u.lot,next.period).find(i=>coversComponent(i,'we'));
    if(locked) throw Error('Rekonsiliasi meter '+next.period+' diperlukan. Batalkan invoice '+locked.id+' sebelum mengubah periode sebelumnya.');
  }
  if (old) Object.assign(old,row); else db.meters.push(row);
  writeAudit(db,old?'koreksi meter':'baca meter',key,actor);
  if(changed) recheckNextMeter(db,row,actor,next);
  return row;
}
// CSV batches use the same checks as manual entry. A correction may flag the next
// reading, so stage those rows as well. Never mutate the live ledger on a failed import.
export function saveMeterBatch(db,inputs,actor,role='eng') {
  const stage={...db,meters:db.meters.map(m=>({...m})),audit:[]};
  const byLot=billingByLot(stage,['meters','invoices']);
  const rows=[], errors=[];
  for(const [index,input] of inputs.entries()){
    try{
      const lot=lotOf(stage,input.lot).lot;
      const unit=byLot.get(lot);
      const saved=saveMeter(unit,input,actor,role);
      if(!input.edit) stage.meters.push(saved);
      rows.push(saved);
    }catch(e){
      errors.push('Baris '+(index+2)+': '+e.message);
      if(errors.length===5)break;
    }
  }
  if(errors.length)throw Error(errors.join(' · '));
  db.meters=stage.meters;
  for(const entry of stage.audit) db.audit.push(entry);
  return rows;
}
// Only Engineering could log meters before actorRole was stored, so an unlabelled reading is theirs.
export function meterReviewBlock(r,actor,role) {
  if(!r?.flags.length||r.confirmed) return 'Pilih meter yang ditahan.';
  if(!['eng','master'].includes(role)) return 'Hanya Master atau Engineering yang dapat meninjau meter.';
  if(actor===r.actor||role===(r.actorRole||'eng')) {
    return 'Pembacaan ini dicatat oleh '+r.actor+'. '+(role==='master'?'Engineering':'SPV / Master')+' harus meninjaunya; pencatat tidak dapat mengonfirmasi sendiri.';
  }
  return '';
}
export function confirmMeter(db,key,reason,actor,role) {
  const r=db.meters.find(x=>x.id===key);
  const blocked=meterReviewBlock(r,actor,role);
  if(blocked) throw Error(blocked);
  assertOpen(db,r.period);
  if(text(reason).length<10) throw Error('Alasan minimal 10 karakter.');
  r.confirmed=need(reason,'Alasan');
  r.confirmedBy=actor;
  writeAudit(db,'konfirmasi meter',key,actor,r.confirmed);
}
export function addCharge(db,input,actor,opts={}) {
  const u=lotOf(db,input.lot);
  const item=db.items.find(x=>x.code===input.code)||(!opts.ticket&&db.items.find(x=>same(x.code,input.code)));
  if(!item||item.active===false||isPackage(item)) throw Error('Pilih barang atau jasa aktif dari katalog.');
  const serviceDate=input.serviceDate?isoDay(input.serviceDate):'';
  if(serviceDate>today())throw Error('Tanggal layanan belum terjadi.');
  const period=serviceDate?invoicePeriod(serviceDate,isParking(item)?'parking':'service'):input.period;
  assertOpen(db,period);
  monthBounds(period);
  if(!opts.ticket&&!opts.sample&&isBonItem(item))throw Error('Minta HK atau TR mencatat nomor bon fisik di Bon layanan.');
  const rate=itemRate(item,u);
  if(!Number.isSafeInteger(rate)) throw Error('Tarif untuk tipe unit ini belum tersedia.');
  const raw=text(input.qty).replace(',','.');
  const qty=Number(raw), reference=need(input.reference,'Referensi');
  if(!opts.ticket)assertBonFree(db,reference,true);
  const validQty=(item.quantityUnit?.toLowerCase()==='kg'?/^\d+(?:\.\d{1,2})?$/:/^\d+$/).test(raw)&&qty>0&&qty<=1000;
  if (!validQty||db.charges.some(x=>!x.voided&&x.lot===u.lot&&x.period===period&&x.code===item.code&&same(x.reference,reference))) throw Error('Jumlah atau referensi layanan tidak valid.');
  // A manual line cannot pre-empt confirmation or revive a waived WO line.
  const order=db.orders.find(x=>same(x.id,reference));
  if(order) throw Error('Gunakan referensi layanan terpisah. Biaya '+order.id+' ditagih otomatis setelah WO selesai dan dikonfirmasi.');
  const total=Math.round(qty*rate);
  db.charges.push({id:id(db.charges,'OT'),lot:u.lot,period,...(serviceDate?{serviceDate}:{}),code:item.code,label:item.description,
    quantityUnit:item.quantityUnit||'kali',qty,rate,total,reference,actor});
  writeAudit(db,'layanan',u.lot,actor);
}
// Packages are billed in full in the month each package week or month starts.
export function contractCycles(contract,period) {
  const b=monthBounds(period), last=earlier(b.end,contract.end);
  if(contract.start>last) return 0;
  if(contract.group==='Paket mingguan') {
    const skipped=Math.max(0,Math.ceil((Date.parse(b.start)-Date.parse(contract.start))/604800000));
    const first=shiftDay(contract.start,skipped*7);
    return first>last?0:Math.floor((daysInclusive(first,last)-1)/7)+1;
  }
  const day=period+'-'+String(Math.min(Number(contract.start.slice(8)),b.days)).padStart(2,'0');
  return day>=contract.start&&day<=last?1:0;
}
// Every service charge of a month: Finance entries, billable lines of closed WOs, and package contracts.
export function chargeRows(db,period,lot='') {
  monthBounds(period);
  const wanted=x=>!lot||x.lot===lot;
  const billed=new Map();
  for(const i of db.invoices) if(!i.voided&&i.charges?.length) for(const c of i.charges)billed.set(c.id,i.id);
  // Also hold any matching unposted legacy entries while a resident case is unresolved.
  const onHold=new Set(db.orders.filter(x=>x.type==='EX'&&(!x.closing||x.awaitingConfirmation)).map(x=>normalizeCode(x.id)));
  const rows=db.charges.filter(c=>c.period===period&&wanted(c)&&(c.bonId||billed.has(c.id)||!onHold.has(normalizeCode(c.reference))))
    .map(c=>({...c,source:c.bonId?(c.bonRole==='hk'?'Housekeeping':'TR'):'Manual'}));
  const keyed=new Set(db.charges.filter(c=>!c.voided&&!c.bonId).map(c=>[c.lot,normalizeCode(c.reference),c.code].join('|')));
  for(const order of db.orders.filter(x=>x.closing&&!x.awaitingConfirmation&&wanted(x)&&dateKey(x.closing.closeDate).startsWith(period))) {
    for(const line of order.lines) {
      if(line.removed||!isBillable(order,line)||keyed.has([order.lot,normalizeCode(order.id),line.code].join('|'))) continue;
      rows.push({id:order.id+'-'+line.id,lot:order.lot,period,code:line.code,label:line.description,quantityUnit:line.quantityUnit||'kali',
        qty:line.qty,rate:line.price,total:line.total??Math.round(line.qty*line.price),reference:order.id,source:'Work Order',voided:line.waived});
    }
  }
  for(const c of db.contracts.filter(x=>!x.voided&&wanted(x))) {
    const qty=contractCycles(c,period);
    if(qty) rows.push({id:c.id+'|'+period,contract:c.id,lot:c.lot,period,code:c.code,label:c.packageName,
      quantityUnit:c.group==='Paket mingguan'?'minggu':'bulan',qty,rate:c.rate,total:qty*c.rate,reference:c.id,source:'Housekeeping',voided:c.waived?.[period]});
  }
  return rows.map(r=>({...r,invoice:billed.get(r.id)||'',status:r.voided?'Dibatalkan':billed.has(r.id)?'Terbit':'Belum ditagih'}));
}
export function voidCharge(db,identifier,period,reason,actor) {
  assertOpen(db,period);
  const row=chargeRows(db,period).find(r=>r.id===identifier);
  if(!row||row.voided) throw Error('Pilih layanan yang belum dibatalkan.');
  if(row.invoice) throw Error('Layanan sudah terbit di '+row.invoice+'. Batalkan invoice atau buat nota kredit.');
  const mark=voidMark(reason,actor);
  if(row.source==='Manual'||row.bonId) db.charges.find(c=>c.id===identifier).voided=mark;
  else if(row.source==='Work Order') {
    const order=db.orders.find(x=>x.id===row.reference);
    order.lines.find(l=>order.id+'-'+l.id===identifier).waived=mark;
  } else {
    const contract=db.contracts.find(c=>c.id===row.contract);
    contract.waived={...contract.waived,[period]:mark};
  }
  writeAudit(db,'batal layanan',identifier,actor,mark.reason);
}
const payableDays=(unit,from,to)=>{
  const pause=unit.iplBreak;
  const first=later(from,pause?.from||'9999-12-31'), last=earlier(to,pause?.until||'0000-01-01');
  return daysInclusive(from,to)-(first<=last?daysInclusive(first,last):0);
};
export const activeInvoices=(db,lot,period)=>db.invoices.filter(i=>!i.voided&&i.lot===lot&&i.period===period);
// MC invoices saved before separate runs contain both components, even if one was zero.
export const coversComponent=(invoice,component)=>component==='ot'
  ? invoice.kind==='OT'||!!invoice.charges?.length
  : invoice.kind!=='OT'&&['ipl','we'].includes(component)&&(!invoice.scope||invoice.scope==='all'||invoice.scope===component);
export const outstanding=i=>i.voided?0:i.total-(i.credited||0)-i.paid;
export const invoiceStatus=i=>i.voided?'Dibatalkan':outstanding(i)<=0?'Lunas':i.paid?'Dibayar sebagian':'Belum dibayar';

// Who is liable for each day of the month: renters for their stay, the owner for the days in between.
export function occupancy(db,unit,period) {
  const b=monthBounds(period), parts=[];
  const renters=db.people.filter(p=>p.lot===unit.lot&&p.kind==='Penyewa'&&p.start<=b.end&&(p.endedAt||p.end)>=b.start)
    .sort((x,y)=>x.start.localeCompare(y.start));
  const add=(name,kind,from,to)=>{
    if(from>to) return;
    const last=parts.at(-1);
    if(last?.name===name&&last.kind===kind) last.to=to; else parts.push({name,kind,from,to});
  };
  let cursor=b.start;
  for(const p of renters) {
    const from=later(p.start,cursor), to=earlier(p.endedAt||p.end,b.end);
    add(unit.name,'Pemilik',cursor,shiftDay(from,-1));
    add(p.name,'Penyewa',from,to);
    if(to>=cursor) cursor=shiftDay(to,1);
  }
  add(unit.name,'Pemilik',cursor,b.end);
  return parts.map(p=>({...p,days:daysInclusive(p.from,p.to)}));
}
// Shares follow running totals, so rounding never adds or loses a Rupiah.
function allocate(total,weights) {
  const sum=weights.reduce((n,w)=>n+w,0);
  let seen=0, given=0;
  return weights.map(w=>{
    seen+=w;
    const upTo=sum?Math.round(total*seen/sum):0, share=upTo-given;
    given=upTo;
    return share;
  });
}
const sumOf=(rows,key)=>rows.reduce((n,r)=>n+(r[key]||0),0);
const chargeTotal=rows=>rows.reduce((n,x)=>n+(x.total??Math.round(x.qty*x.rate)),0);
const components=['IPL','SF','credit','electricity','water','tax','fixed','pju'];

function mainBill(db,u,period,m,parties,scope) {
  const ipl=scope!=='we', we=scope!=='ipl';
  const b=monthBounds(period), rate=ipl?rateFor(db,u.lot,period):{ipl:0,sf:0};
  const tariff=we?utilityRateFor(db,period):{electricity:0,water:0};
  const perMonth=value=>ipl?Math.round(Math.round(u.area*100)*value/100):0;
  const days=parties.map(p=>p.days), iplDays=parties.map(p=>payableDays(u,p.from,p.to));
  const IPL=Math.round(perMonth(rate.ipl)*iplDays.reduce((n,x)=>n+x,0)/b.days);
  const credits=ipl?db.credits.filter(r=>!r.voided&&r.lot===u.lot&&r.start<=period&&r.end>=period&&r.balance>0):[];
  const creditRows=credits.filter(c=>c.component!=='sf'), sfRows=credits.filter(c=>c.component==='sf');
  const electricity=we?Math.round((m.e1-m.e0)*tariff.electricity/100):0;
  const water=we?Math.round((m.w1-m.w0)*tariff.water/100):0;
  const fixed=tariff.fixed||0, pju=tariff.ppju?Math.round(electricity*tariff.ppju/100):tariff.pju||0;
  const shares={IPL:allocate(IPL,iplDays),SF:allocate(perMonth(rate.sf),days),
    fixed:allocate(fixed,days),pju:allocate(pju,days),electricity:allocate(electricity,days),water:allocate(water,days)};
  shares.credit=allocate(Math.min(IPL,sumOf(creditRows,'balance')),shares.IPL);
  shares.sfCredit=allocate(Math.min(perMonth(rate.sf),sumOf(sfRows,'balance')),shares.SF);
  shares.tax=allocate(Math.round((electricity+water)*Math.round((tariff.ppn||0)*100)/10000),parties.map((_,i)=>shares.electricity[i]+shares.water[i]));
  const parts=parties.map((p,i)=>{
    const bill=Object.fromEntries(components.map(k=>[k,shares[k][i]]));
    if(shares.sfCredit[i]) bill.sfCredit=shares.sfCredit[i];
    return {...p,...bill,total:bill.IPL+bill.SF+bill.electricity+bill.water+bill.tax+bill.fixed+bill.pju-bill.credit-shares.sfCredit[i]};
  });
  if(ipl)applyPenalties(db,u.lot,period,parts);
  return {parts,creditRows:creditRows.map(x=>x.id),...(sfRows.length?{sfCreditRows:sfRows.map(x=>x.id)}:{}),
    ...(ipl?{rates:rate,area:u.area}:{}),
    ...(we?{tariffs:{electricity:tariff.electricity,water:tariff.water,ppn:tariff.ppn||0,...(fixed||pju?{fixed,pju}:{}),...(tariff.ppju?{ppju:tariff.ppju}:{})},
      reading:{e0:m.e0,e1:m.e1,w0:m.w0,w1:m.w1,...(m.cycle?{cycle:true,date:m.date}:{})}}:{})};
}
const dayRange=p=>p.name+' tgl '+Number(p.from.slice(8))+'–'+Number(p.to.slice(8))+' ('+p.days+' hari)';
const scopeNames={all:'Gabungan',ipl:'IPL/SF',we:'WE',ot:'OT'};
function calculatePreview(db,lot,period,scope) {
  const u=lotOf(db,lot), b=monthBounds(period);
  const all=scope==='all', ipl=all||scope==='ipl', we=all||scope==='we', ot=all||scope==='ot';
  const issued=activeInvoices(db,u.lot,period).filter(i=>all||coversComponent(i,scope));
  const main=scope==='ot'?[]:issued.filter(x=>x.kind!=='OT');
  const services=ot?issued.filter(x=>coversComponent(x,'ot')):[];
  // The service view projects just its share of a combined monthly invoice.
  const billedServices=services.reduce((n,i)=>n+(i.kind==='OT'?i.total:chargeTotal(i.charges)),0);
  const m=we&&db.meters.find(x=>x.lot===u.lot&&x.period===period);
  const parties=occupancy(db,u,period);
  const charges=ot?chargeRows(db,period,u.lot).filter(x=>x.status==='Belum ditagih'):[];
  const pendingSTR=(ipl||ot)&&Boolean(strHold(db,u.lot,period));
  const correctionHold=ot&&db.approvals.some(a=>a.status==='Menunggu'&&a.action==='charge-void'&&a.lot===u.lot&&a.payload?.period===period);
  const ownerHold=charges.some(c=>c.bonId&&c.bonOwner!==u.name);
  const held=correctionHold?'Koreksi menunggu GM':ownerHold?'Periksa pemilik pada bon':pendingSTR?'Rekonsiliasi STR':parties.some(p=>!p.name)?'Lengkapi penghuni':ipl&&!u.area?'Luas belum tersedia':
    we&&!m?'Meter belum ada':we&&m.flags.length&&!m.confirmed?'Tinjau SPV':we&&!utilityRateFor(db,period)?'Tarif utilitas belum tersedia':'';
  const mainReady=(ipl||we)&&!main.length&&!held;
  const servicesReady=Boolean(!pendingSTR&&!correctionHold&&!ownerHold&&charges.length&&u.name&&(!m||mainReady||main.length));
  const mainState=main.length?'Terbit':held||'Siap';
  const servicesState=correctionHold||ownerHold?held:charges.length?(servicesReady?'Siap':u.name?'Tertahan':'Lengkapi pemilik'):services.length?'Terbit':'';
  let state=mainReady||servicesReady?'Siap':issued.length&&!charges.length&&(main.length||!m)?'Terbit':main.length?'Lengkapi penghuni':mainState;
  let status=!servicesState?(main.length?'MC Terbit':mainState):mainState===servicesState?'MC + OT '+mainState:'MC '+mainState+' · OT '+servicesState;
  if(scope==='ot') state=status=servicesState||'Tidak ada layanan';
  if(all&&main.length) {
    const missing=['ipl','we'].find(c=>!main.some(i=>coversComponent(i,c)));
    if(missing) {
      status='Pilih '+scopeNames[missing]+(servicesState?' · OT '+servicesState:'');
      if(!servicesReady) state=status;
    }
  }
  const pending=mainReady?mainBill(db,u,period,m,parties,scope):{parts:[],creditRows:[]};
  const toIssue=servicesReady?charges:[];
  const known=mainReady||main.length>0;
  const names=scope==='ot'?[...services.map(i=>i.recipient),u.name]:main.length?main.map(i=>i.recipient):!mainReady&&servicesReady?[u.name]:parties.map(p=>p.name);
  // Project old combined invoices onto the requested component without counting their full value twice.
  const sfCredit=ipl?sumOf(main,'sfCredit')+sumOf(pending.parts,'sfCredit'):0;
  const mainAmounts=Object.fromEntries(components.map(k=>{
    const applies=['IPL','SF','credit'].includes(k)?ipl:we;
    return [k,known&&applies?sumOf(main,k)+sumOf(pending.parts,k):null];
  }));
  const issueTotal=sumOf(pending.parts,'total')+chargeTotal(toIssue);
  const fee=rows=>rows.reduce((n,i)=>n+(i.penalties||[]).reduce((m,x)=>m+x.amount,0),0);
  const penalty=ipl?fee(main)+fee(pending.parts):0;
  const issuedTotal=scope==='ot'?billedServices:main.length&&!all?(ipl?penalty+mainAmounts.IPL+mainAmounts.SF-mainAmounts.credit-sfCredit:
    mainAmounts.electricity+mainAmounts.water+mainAmounts.tax+mainAmounts.fixed+mainAmounts.pju):sumOf(issued,'total');
  const handoff=handoffHold(db,u,period,scope);
  // Applies to both fresh previews and the second check when posting a draft.
  // Preserve more specific holds, such as a pending GM decision.
  const gate=handoff&&state==='Siap'&&!correctionHold&&!ownerHold&&!pendingSTR;
  return {lot:u.lot,period,recipient:[...new Set(names)].filter(Boolean).join(' + '),owner:u.name,strHold:pendingSTR,
    ...mainAmounts,...(penalty?{penalty}:{}),...(sfCredit?{sfCredit}:{}),...(all?{}:{scope}),
    services:servicesState?chargeTotal(charges)+billedServices:null,
    total:state==='Siap'||issued.length?issuedTotal+issueTotal:null,issueTotal,issuedTotal:issued.length?issuedTotal:null,
    invoices:issued.map(i=>i.id),charges:toIssue,...pending,due:b.due,
    state:correctionHold||ownerHold?held:pendingSTR?'Rekonsiliasi STR':state,status:correctionHold||ownerHold?held:pendingSTR?'Rekonsiliasi STR':status,mainReady,servicesReady,
    ...(handoff?{handoff}:{}),
    ...(gate?{state:handoff,status:handoff,mainReady:false,servicesReady:false}:{}),
    note:scope!=='ot'&&!main.length&&parties.length>1?'Pergantian penghuni: '+parties.map(p=>p.name?dayRange(p):dayRange({...p,name:'Pemilik belum diisi'})).join(' · ')+'. Biaya dibagi per hari.':''};
}

// Every month has its own due date, effective rates, debtors and credit allocation.
// Multi-month IPL batches must be reviewed and posted in exactly the range generated.
function batchRange(period,{scope='all',months=1}={}) {
  monthBounds(period);
  if(typeof scope!=='string'||!Object.hasOwn(scopeNames,scope)) throw Error('Jenis penagihan tidak valid.');
  if(!['number','string'].includes(typeof months)||!/^(?:[1-9]|1[0-2])$/.test(String(months))||scope!=='ipl'&&Number(months)!==1)
    throw Error('Pilih 1–12 bulan untuk IPL/SF atau satu bulan untuk tagihan lain.');
  const periods=Array.from({length:Number(months)},(_,offset)=>{
    const n=monthIndex(period)+offset;
    return Math.floor(n/12)+'-'+String(n%12+1).padStart(2,'0');
  });
  monthBounds(periods.at(-1));
  return {scope,start:period,months:periods.length,periods};
}
function draftGroup(db,lot,range) {
  const {scope,start,months,periods}=range;
  const open=(db.drafts||[]).filter(r=>!r.voided&&!r.postedAt&&r.lot===lot&&periods.includes(r.period)&&
    (scope==='all'||(r.scope||'all')==='all'||r.scope===scope));
  const overlap=open.find(r=>(r.scope||'all')!==scope||(r.start||r.period)!==start||(r.months||1)!==months);
  const drafts=periods.map(p=>open.find(r=>r.period===p)).filter(Boolean);
  return {drafts,overlap:overlap||((drafts.length!==months||open.length!==months)&&open[0])};
}
function summarize(monthly) {
  if(monthly.length===1) return monthly[0];
  const first=monthly[0], blocked=monthly.find(r=>r.state!=='Siap');
  const state=monthly.every(r=>r.state==='Terbit')?'Terbit':blocked?periodLabel(blocked.period)+' · '+blocked.state:'Siap';
  const amounts=[...components,'penalty','sfCredit','issueTotal','issuedTotal','total'];
  return {...first,months:monthly.length,monthly,state,status:state,strHold:monthly.some(r=>r.strHold),
    recipient:[...new Set(monthly.map(r=>r.recipient))].join(' + '),mainReady:!blocked,
    ...Object.fromEntries(amounts.map(key=>[key,monthly.some(r=>r[key]!=null)?sumOf(monthly,key):null])),
    invoices:monthly.flatMap(r=>r.invoices),parts:monthly.flatMap(r=>r.parts),
    note:monthly.filter(r=>r.note).map(r=>periodLabel(r.period)+' · '+r.note).join(' / ')};
}
export function activeDraft(db,lot,period,options) {
  const range=batchRange(period,options);
  const {drafts,overlap}=draftGroup(db,lotOf(db,lot).lot,range);
  if(overlap||!drafts.length) return undefined;
  return drafts.length===1?drafts[0]:{...drafts[0],preview:summarize(drafts.map(d=>d.preview))};
}
function useBalances(db,row,part) {
  const uses=[];
  for(const [amount,ids] of [[part.credit,row.creditRows],[part.sfCredit,row.sfCreditRows]]) {
    let remaining=amount||0;
    for(const ref of ids||[]) {
      if(!remaining) break;
      const credit=db.credits.find(x=>x.id===ref);
      const used=Math.min(remaining,credit.balance);
      if(!used) continue;
      credit.balance-=used;
      remaining-=used;
      uses.push({id:ref,amount:used});
    }
    if(remaining) throw Error('Saldo prabayar berubah. Periksa ulang tagihan.');
  }
  return uses;
}
function monthlyPreviews(db,lot,range) {
  // A preview never mutates balances. Apply each month's credit to a temporary ledger so
  // a small balance cannot be counted in full by several months within the same run.
  const shadow=range.months>1?{...db,credits:db.credits.filter(c=>c.lot===lot).map(c=>({...c}))}:db;
  return range.periods.map(period=>{
    const row=calculatePreview(shadow,lot,period,range.scope);
    if(shadow!==db) for(const part of row.parts) useBalances(shadow,row,part);
    return row;
  });
}
const changed=(draft,preview)=>JSON.stringify(draft.preview)!==JSON.stringify(preview);
export function billingPreview(db,lot,period,options) {
  const range=batchRange(period,options);
  const monthly=monthlyPreviews(db,lotOf(db,lot).lot,range);
  const row=summarize(monthly);
  const locked=range.periods.find(p=>closure(db,p));
  if(locked&&row.state!=='Terbit')return {...row,state:'Buku ditutup',status:'Buku ditutup · '+periodLabel(locked),draftId:'',stale:false};
  const {drafts,overlap}=draftGroup(db,row.lot,range);
  if(overlap) {
    const status='Draf '+scopeNames[overlap.scope||'all']+' · '+periodLabel(overlap.start||overlap.period)+' · '+(overlap.months||1)+' bulan';
    return {...row,state:status,status,draftId:'',stale:false};
  }
  if(!drafts.length) return {...row,draftId:'',stale:false};
  const stale=drafts.some((draft,i)=>changed(draft,monthly[i]));
  const state=stale?'Draf berubah':'Draf';
  return {...row,draftId:drafts[0].id,stale,state,status:state+(row.strHold?' · Rekonsiliasi STR':'')};
}
function batchLots(db,period,lots,actor) {
  need(actor,'Nama petugas');
  monthBounds(period);
  if(!Array.isArray(lots)||!lots.length) throw Error('Pilih tagihan siap atau draf terlebih dahulu.');
  return [...new Set(lots.map(lot=>lotOf(db,lot).lot))];
}
// One short-lived index per grid or transaction. Keep record references so that
// posting and undo preserve history. Rebuild on each call after changes or reloads.
// Full history for a single lot matters for service deduplication and rollover credits.
const billingTables=['invoices','meters','drafts','credits','charges','contracts','orders','people','handover'];
export function billingByLot(db,tables=billingTables) {
  const byLot=new Map();
  const holds=db.penaltyPolicy?.enabled?penaltyHolds(db):null;
  const register=registerScope(db);
  for(const unit of db.units){
    const scoped={...db,...register,units:[unit],penaltyHolds:holds};
    for(const key of tables) scoped[key]=[];
    byLot.set(unit.lot,scoped);
  }
  for(const key of tables) for(const row of db[key]||[]){
    if(key==='drafts'&&(row.postedAt||row.voided))continue;
    byLot.get(row.lot)?.[key].push(row);
  }
  return byLot;
}
function readyRows(db,period,lots,actor,range=batchRange(period)) {
  for(const p of range.periods)assertOpen(db,p);
  const selected=batchLots(db,period,lots,actor);
  const index=selected.length>1?billingByLot(db):null;
  const rows=selected.map(lot=>billingPreview(index?.get(lot)||db,lot,period,range));
  if(rows.some(r=>r.state!=='Siap')) throw Error('Pilih tagihan siap. Muat ulang untuk melihat perubahan.');
  if(!Number.isSafeInteger(sumOf(rows,'issueTotal'))||rows.some(r=>!Number.isSafeInteger(r.issueTotal)||r.issueTotal<0)) throw Error('Nilai tagihan melampaui batas Rupiah.');
  return rows.flatMap(({draftId,stale,...preview})=>preview.monthly||[preview]);
}
export function generateDraft(db,period,lots,actor,options) {
  const range=batchRange(period,options);
  const rows=readyRows(db,period,lots,actor,range);
  const at=new Date().toISOString(), next=sequence(db.drafts);
  return rows.map(preview=>{
    const record={id:next('DRF-'+preview.period.replace('-','')),lot:preview.lot,period:preview.period,at,actor,
      scope:range.scope,start:period,months:range.months,preview:structuredClone(preview)};
    db.drafts.push(record);
    writeAudit(db,'generate draf',record.id,actor,record.lot);
    return record;
  });
}
function selectedDrafts(db,period,lots,actor,range,index) {
  for(const p of range.periods)assertOpen(db,p);
  return batchLots(db,period,lots,actor).flatMap(lot=>{
    const {drafts,overlap}=draftGroup(index.get(lot),lot,range);
    if(overlap||!drafts.length) throw Error('Pilih draf aktif. Draf '+lot+' tidak ada, berbeda periode atau sudah diproses.');
    return drafts;
  });
}
export function undoDraft(db,period,lots,reason,actor,options) {
  const rows=selectedDrafts(db,period,lots,actor,batchRange(period,options),billingByLot(db,['drafts'])), mark=voidMark(reason,actor);
  for(const draft of rows) {
    draft.voided={...mark};
    writeAudit(db,'undo generate',draft.id,actor,mark.reason);
  }
  return rows;
}
export function postDraft(db,period,lots,actor,options) {
  return finalizeDraft(db,period,lots,actor,batchRange(period,options),false);
}
function finalizeDraft(db,period,lots,actor,range,routine) {
  const byLot=billingByLot(db);
  const drafts=selectedDrafts(db,period,lots,actor,range,byLot);
  // Recompute all selected units and months before any invoice, audit event or balance change.
  const rows=[...new Set(drafts.map(d=>d.lot))].flatMap(lot=>monthlyPreviews(byLot.get(lot),lot,range));
  for(const [i,row] of rows.entries()) {
    if(row.state!=='Siap'||changed(drafts[i],row)) throw Error('Draf '+row.lot+' berubah. Lakukan Undo Generate, tinjau dan Generate ulang.');
  }
  if(!Number.isSafeInteger(sumOf(rows,'issueTotal'))) throw Error('Nilai tagihan melampaui batas Rupiah.');
  if(routine){
    for(const [index,row] of rows.entries()){
      includeEarlierServices(byLot.get(row.lot),row);
      drafts[index].preview=structuredClone(row);
    }
    if(!Number.isSafeInteger(sumOf(rows,'issueTotal')))throw Error('Periksa nilai total tagihan.');
  }
  const saved=issueRows(db,rows,actor,routine);
  const postedAt=new Date().toISOString(), groups=new Map();
  for(const inv of saved){
    const key=inv.lot+'|'+inv.period;
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(inv);
  }
  for(const draft of drafts) {
    const invoices=groups.get(draft.lot+'|'+draft.period)||[];
    for(const invoice of invoices) invoice.draftId=draft.id;
    Object.assign(draft,{postedAt,postedBy:actor,invoices:invoices.map(i=>i.id)});
    writeAudit(db,'post draf',draft.id,actor,draft.invoices.join(', '));
  }
  return saved;
}

// The service debtor is the owner. A tenant with the same name, or a change
// of occupants during the month, still requires separate documents.
const combineServices=row=>row.servicesReady&&row.parts.length===1&&
  row.parts[0].kind==='Pemilik'&&row.parts[0].name===row.owner;
function routineHold(db,row){
  const {lot,period}=row;
  if(row.invoices.length)return row.servicesReady?'Sudah terbit · proses layanan susulan di OT':
    row.mainReady||row.state!=='Terbit'?'Sebagian terbit · periksa rincian':'Sudah terbit';
  if(row.state!=='Siap'||!row.mainReady)return row.status;
  if(!row.owner)return 'Lengkapi pemilik';
  if(row.charges.length&&db.ownership.some(x=>x.lot===lot&&x.end>=period+'-01'))return 'Periksa pemilik untuk layanan periode ini';
  if(db.orders.some(w=>w.lot===lot&&w.awaitingConfirmation&&dateKey(w.closing?.closeDate).startsWith(period)&&
    w.lines.some(l=>!l.removed&&!l.waived&&isBillable(w,l))))return 'WO berbiaya menunggu konfirmasi TR';
  if(db.approvals.some(a=>a.lot===lot&&a.status==='Menunggu'&&(
    a.action==='charge-void'&&a.payload?.period===period||
    a.action==='credit-save'&&a.payload?.start<=period&&a.payload?.end>=period||
    a.action==='credit-void'&&[...row.creditRows,...row.sfCreditRows||[]].includes(a.target)||
    ['break-save','verify-str'].includes(a.action))))return 'Koreksi menunggu GM';
  if(!Number.isSafeInteger(row.issueTotal)||row.issueTotal<0||
    [...row.parts,...row.charges].some(r=>!Number.isSafeInteger(r.total)||r.total<0))return 'Periksa nilai tagihan';
  return '';
}
// A late service can follow the original owner into the next open run. Never move
// invoices or modify a prior posting. Preserve the source cycle on every charge.
export function earlierServices(db,lot,period,owner){
  const periods=new Set(), billed=new Set(), eligible=[], review=[];
  for(const i of db.invoices)if(i.lot===lot&&!i.voided)for(const c of i.charges||[])billed.add(c.id);
  for(const c of db.charges)if(c.lot===lot&&!c.voided&&c.period<period&&!billed.has(c.id))periods.add(c.period);
  for(const w of db.orders)if(w.lot===lot&&w.closing&&!w.awaitingConfirmation){
    const p=dateKey(w.closing.closeDate).slice(0,7);
    if(p&&p<period&&w.lines.some(l=>!l.removed&&!l.waived&&isBillable(w,l)&&!billed.has(w.id+'-'+l.id)))periods.add(p);
  }
  for(const c of db.contracts)if(c.lot===lot&&!c.voided){
    const last=Math.min(monthIndex(c.end.slice(0,7)),monthIndex(period)-1);
    for(let n=monthIndex(c.start.slice(0,7));n<=last;n++){
      const p=Math.floor(n/12)+'-'+String(n%12+1).padStart(2,'0');
      if(!billed.has(c.id+'|'+p)&&!c.waived?.[p])periods.add(p);
    }
  }
  for(const p of [...periods].sort()){
    const unbilled=chargeRows(db,p,lot).filter(c=>c.status==='Belum ditagih');
    if(!unbilled.length)continue;
    const known=db.people.some(x=>x.lot===lot&&x.kind==='Pemilik'&&x.name===owner&&!x.inactive&&
       x.start<=p+'-01'&&(!x.end||x.end>=monthBounds(period).end))||
       db.invoices.some(i=>i.lot===lot&&!i.voided&&i.period===p&&i.recipient===owner&&(i.party||'Pemilik')==='Pemilik');
    const changed=db.ownership.some(x=>x.lot===lot&&x.end>=p+'-01');
    const stale=unbilled.some(c=>c.bonId)&&handoffHold(db,lotOf(db,lot),p,'ot');
    const hold=closure(db,p)?'Buku ditutup':stale||(!known||changed||unbilled.some(c=>c.bonId&&c.bonOwner!==owner)?'Periksa pemilik':
      db.drafts.some(x=>x.lot===lot&&!x.voided&&!x.postedAt&&x.period===p&&(!x.scope||['ot','all'].includes(x.scope)))?'Draf aktif':
      db.approvals.some(a=>a.lot===lot&&a.status==='Menunggu'&&a.payload?.period===p)?'Menunggu GM':
      strHold(db,lot,p)?'Rekonsiliasi STR':'');
    if(hold)review.push({period:p,count:unbilled.length,reason:hold});
    else for(const c of unbilled)eligible.push({...c,label:c.label+' · '+periodLabel(p)});
  }
  return {eligible,review};
}
function includeEarlierServices(db,row){
  const {eligible,review}=earlierServices(db,row.lot,row.period,row.owner);
  if(review.length)row.reviewEarlier=review;
  if(!eligible.length||!row.mainReady||row.invoices.length||row.state!=='Siap')return;
  const extra=chargeTotal(eligible);
  row.charges=[...row.charges,...eligible];
  row.servicesReady=true;
  row.services=(row.services||0)+extra;
  row.issueTotal+=extra;
  row.total+=extra;
}
export function routinePreview(db,lot,period){
  const row=billingPreview(db,lot,period);
  includeEarlierServices(db,row);
  const reason=routineHold(db,row),combined=combineServices(row);
  const invoiceCount=reason?row.invoices.length:row.parts.length+Number(row.servicesReady&&!combined);
  return {...row,ready:!reason,reason,combined:!reason&&combined,invoiceCount,multiple:invoiceCount>1};
}

// Stage the newly generated drafts, payments against prepaid balances and audit
// events together. A failed batch never leaves a partial run or stranded draft.
export function issueRoutine(db,period,lots,actor,role){
  if(!['fin','master'].includes(role))throw Error('Hanya Finance atau GM dapat menerbitkan tagihan.');
  assertOpen(db,period);
  const selected=batchLots(db,period,lots,actor);
  if(selected.length!==lots.length)throw Error('Unit dipilih lebih dari satu kali.');
  const byLot=billingByLot(db);
  for(const lot of selected){
    const row=routinePreview(byLot.get(lot),lot,period);
    if(!row.ready)throw Error(lot+' · '+row.reason);
  }
  const stage={...db,drafts:[...db.drafts],invoices:[...db.invoices],credits:db.credits.map(c=>({...c})),audit:[]};
  const drafts=generateDraft(stage,period,selected,actor);
  const bills=finalizeDraft(stage,period,selected,actor,batchRange(period),true);
  for(const [i,c] of stage.credits.entries())db.credits[i].balance=c.balance;
  db.drafts.push(...drafts);
  db.invoices.push(...bills);
  db.audit.push(...stage.audit);
  return bills;
}
// Direct issuance is retained for the historical practice fixtures only.
export function issueMonth(db,period,lots,actor) {
  return issueRows(db,readyRows(db,period,lots,actor),actor);
}
function issueRows(db,rows,actor,routine=false) {
  const saved=[], next=sequence(db.invoices);
  const issue=(kind,bill)=>{
    const inv={...bill,kind,id:next(kind+'-'+bill.period.replace('-','')),issuer:actor,issuedAt:new Date().toISOString()};
    db.invoices.push(inv);
    saved.push(inv);
    writeAudit(db,'terbit',inv.id,actor);
    return inv;
  };
  for(const row of rows){
    const common={lot:row.lot,period:row.period,due:row.due,paid:0,credited:0,...(routine?{routine:true}:{})};
    const merge=routine&&combineServices(row);
    const charges=row.charges.map(({status,invoice,voided,...c})=>c);
    if(row.mainReady){
      const group=row.parts.map(({name,kind:party,...part})=>{
        const creditUse=useBalances(db,row,part);
        return issue('MC',{...common,scope:row.scope||'all',recipient:name,party,...part,creditUse,
          charges:merge?charges:[],total:part.total+(merge?chargeTotal(charges):0),
          rates:row.rates,area:row.area,tariffs:row.tariffs,reading:row.reading});
      });
      if(group.length>1) for(const inv of group) inv.split=group.map(i=>i.id);
    }
    if(row.servicesReady&&!merge) issue('OT',{...common,scope:'ot',recipient:row.owner,...(routine?{party:'Pemilik'}:{}),
      IPL:0,SF:0,credit:0,electricity:0,water:0,tax:0,fixed:0,pju:0,charges,total:chargeTotal(charges)});
  }
  return saved;
}
function openInvoice(db,identifier) {
  const inv=db.invoices.find(x=>x.id===identifier);
  if(!inv) throw Error('Pilih invoice yang terdaftar.');
  if(inv.voided) throw Error('Invoice '+inv.id+' sudah dibatalkan.');
  return inv;
}
// Shares of a split month come from one reading, so they are cancelled and re-issued together.
export const voidGroup=(db,inv)=>db.invoices.filter(i=>!i.voided&&(i.id===inv.id||inv.split?.includes(i.id)));
export function invoiceVoidBlock(db,inv) {
  if(inv.voided) return 'Invoice '+inv.id+' sudah dibatalkan.';
  const paid=voidGroup(db,inv).find(i=>i.paid>0);
  return paid?'Invoice '+paid.id+' sudah menerima pembayaran. Batalkan pembayarannya dahulu atau buat nota kredit.':'';
}
export function voidInvoice(db,identifier,reason,actor) {
  const inv=openInvoice(db,identifier), blocked=invoiceVoidBlock(db,inv);
  if(blocked) throw Error(blocked);
  const mark=voidMark(reason,actor), group=voidGroup(db,inv);
  for(const row of group){
    assertOpen(db,row.period);
    for(const n of db.creditNotes)if(n.invoice===row.id&&!n.voided)assertOpen(db,n.date);
    const dependent=db.invoices.find(i=>!i.voided&&i.penalties?.some(p=>p.sourceId===row.id));
    if(dependent)throw Error('Periksa dan batalkan dahulu invoice denda terkait '+dependent.id+'.');
  }
  for(const row of group) {
    const legacy=!row.creditUse&&row.credit>0?db.credits.find(c=>!c.voided&&usesCredit(row,c)):null;
    for(const use of row.creditUse||(legacy?[{id:legacy.id,amount:row.credit}]:[])) {
      db.credits.find(c=>c.id===use.id).balance+=use.amount;
    }
    for(const note of db.creditNotes.filter(n=>n.invoice===row.id&&!n.voided)) note.voided={...mark};
    Object.assign(row,{voided:{...mark},credited:0});
    writeAudit(db,'batal invoice',row.id,actor,mark.reason);
  }
  return group.map(i=>i.id);
}
export function addCreditNote(db,input,actor) {
  const inv=openInvoice(db,input.invoice), value=amount(input.amount,'Nota kredit',1);
  assertOpen(db,inv.period);assertOpen(db,today());
  if(value>outstanding(inv)) throw Error('Nota kredit melebihi sisa tagihan. Untuk tagihan yang sudah dibayar, batalkan pembayarannya dahulu.');
  const mark=voidMark(input.reason,actor);
  const row={id:id(db.creditNotes,'CN-'+inv.period.replace('-','')),invoice:inv.id,lot:inv.lot,recipient:inv.recipient,period:inv.period,
    amount:value,date:today(),...mark};
  db.creditNotes.push(row);
  inv.credited=(inv.credited||0)+value;
  writeAudit(db,'nota kredit',row.id,actor,mark.reason);
  return row;
}
export function voidCreditNote(db,identifier,reason,actor) {
  const row=db.creditNotes.find(x=>x.id===identifier&&!x.voided);
  if(!row) throw Error('Pilih nota kredit yang belum dibatalkan.');
  assertOpen(db,row.period);assertOpen(db,row.date);
  row.voided=voidMark(reason,actor);
  db.invoices.find(i=>i.id===row.invoice).credited-=row.amount;
  writeAudit(db,'batal nota kredit',identifier,actor,row.voided.reason);
}
export function paymentBlock(inv) {
  if(inv.voided) return 'Invoice '+inv.id+' sudah dibatalkan.';
  return outstanding(inv)<=0?'Invoice '+inv.id+' sudah lunas. Tidak ada sisa tagihan.':'';
}
export function pay(db,input,actor) {
  const inv=openInvoice(db,input.invoice), blocked=paymentBlock(inv);
  if(blocked) throw Error(blocked);
  if(db.approvals?.some(a=>a.status==='Menunggu'&&a.locks?.includes('invoice:'+inv.id)))throw Error('Koreksi invoice menunggu keputusan GM.');
  const reference=need(input.reference,'Referensi pembayaran');
  if(!normalizeCode(reference))throw Error('Isi referensi pembayaran yang valid.');
  const value=amount(input.amount,'Pembayaran',1);
  const start=monthBounds(inv.period).start;
  const paidOn=dateWithin(input.date,'Tanggal bayar',{min:start,minReason:'tidak boleh sebelum periode tagihan ('+dateLabel(start)+')'});
  if(value>outstanding(inv)) throw Error('Pembayaran melebihi sisa tagihan.');
  if(db.payments.some(p=>!p.voided&&p.invoice===inv.id&&same(p.reference,reference))) throw Error('Referensi pembayaran ganda untuk invoice ini.');
  assertOpen(db,paidOn);
  if((db.bankEntries||[]).some(e=>!e.voided&&same(e.reference,reference))||db.payments.some(p=>!p.voided&&same(p.reference,reference)))throw Error('Referensi pembayaran ganda. Gunakan rekonsiliasi untuk alokasi lintas invoice.');
  inv.paid+=value;
  const row={id:id(db.payments,'PAY'),invoice:inv.id,lot:inv.lot,recipient:inv.recipient,reference,amount:value,date:paidOn,actor};
  db.payments.push(row);
  writeAudit(db,'bayar',inv.id,actor);
  return row;
}
export function reversePayment(db,identifier,reason,actor) {
  const row=db.payments.find(p=>p.id===identifier&&!p.voided);
  if(!row) throw Error('Pilih pembayaran yang belum dibatalkan.');
  assertOpen(db,row.date);
  if(row.bankId){
    const entry=db.bankEntries?.find(e=>e.id===row.bankId&&!e.voided);
    if(!entry||entry.lot!==row.lot||!same(entry.reference,row.reference)||entry.date>row.date)throw Error('Tautan mutasi bank tidak cocok.');
  }
  row.voided=voidMark(reason,actor);
  db.invoices.find(i=>i.id===row.invoice).paid-=row.amount;
  writeAudit(db,'batal pembayaran',identifier,actor,row.voided.reason);
}

// For IPL issued in advance, never rewrite a posted invoice. Use a separate
// dated supplemental bill for the same debtor and source stage.
export function postSupplement(db,period,sourceId,expected,actor,role){
  if(!['fin','master'].includes(role)||!db.penaltyPolicy?.enabled)throw Error('Denda belum diaktifkan oleh GM.');
  const source=openInvoice(db,sourceId);
  assertOpen(db,period);
  const line=penaltyLines(db,period,source.lot).find(l=>l.sourceId===sourceId);
  if(!line||JSON.stringify(line)!==expected)throw Error('Denda berubah atau sudah terbit. Periksa kembali.');
  if(!db.invoices.some(i=>i.lot===source.lot&&i.period===period&&!i.voided&&coversComponent(i,'ipl')))
    throw Error('Terbitkan denda bersama invoice IPL bulan ini.');
  const {name,party,lot,...fee}=line;
  const inv={kind:'OT',scope:'ot',id:id(db.invoices,'OT-'+period.replace('-','')),period,lot,recipient:name,party,
    due:monthBounds(period).due,paid:0,credited:0,charges:[],total:fee.amount,penalties:[fee],issuer:need(actor,'Petugas'),issuedAt:new Date().toISOString()};
  db.invoices.push(inv);
  writeAudit(db,'terbit denda susulan',inv.id,actor,sourceId);
  return inv;
}
