import { dateJakarta, dateKey, parseMoney, saveItem, itemRate, isPackage, isBillable, legacyUnitTypes } from './domain.mjs';

export const unitStates = ['Belum siap', 'Standard ready', 'Furnished ready', 'Show unit', 'Jaminan sewa'];
export const peopleTypes = ['Pemilik', 'Penyewa', 'Penghuni'];
export const handoverChecks = ['PPJB', 'BAST', 'Kunci', 'Kartu akses', 'House Rule'];
const areas = { A:221.21, C1:109.76, C2:115.15, C3:105.05, C4:105.26, D1:76.94, D2:62.38,
  D3:79.97, S1:66.73, S2:66.73, E1:102.09, E2:102.09, P1:230, P2:230 };
const fields = ['units','people','ownership','handover','meters','invoices','charges','credits','payments','rates','audit','contracts','lotTypes','creditNotes','utilityRates','drafts'];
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
  const found = db.units.find(u => same(u.lot,lot));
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
  if (!db.utilityRates.length) db.utilityRates.push({id:'UTL-2026-01',period:'2026-01',...baseTariffs,actor:'Data awal',voided:null});
  for (const sample of [
    {code:'HK-GREASE',description:'Pencucian greasetrap (demo)',group:'Cleaning',price:20000},
    {code:'HK-MINGGU',description:'Cleaning Mingguan (demo)',group:'Paket mingguan',quota:2,price:150000},
    {code:'HK-BULAN',description:'Cleaning Bulanan (demo)',group:'Paket bulanan',quota:8,price:550000},
  ]) {
    if (!db.items.some(item=>item.code===sample.code)) saveItem(db,sample);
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
function id(rows,prefix) {
  const max = rows.reduce((n,row)=>Math.max(n, Number(String(row.id).split('-').at(-1))||0),0);
  return prefix+'-'+String(max+1).padStart(4,'0');
}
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
export function saveUnit(db, input, actor) {
  const u=lotOf(db,input.lot);
  const name=text(input.owner);
  if (name.length>120) throw Error('Nama pemilik maksimal 120 karakter.');
  const status=text(input.status)||u.status||unitStates[0];
  if (!unitStates.includes(status)) throw Error('Status unit tidak valid.');
  const legal=text(input.legal??u.legal);
  if (legal&&!['PPJB','AJB','Sertifikat'].includes(legal)) throw Error('Status dokumen tidak valid.');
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
  Object.assign(u,{name,status,legal,guaranteeStart,guaranteeEnd,area,gross,cluster,nop});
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
const profileKeys=['email','phone','address','mailingAddress','accessCard','intercom','telkom','citizenId','taxId','sex','religion'];
function profile(input,previous={}) {
  return Object.fromEntries(profileKeys.map(key=>[key,text(input[key]??previous[key]).slice(0,200)]));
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
  if(kind==='Pemilik'&&unit.name!==name) saveUnit(db,{...unit,owner:name},actor);
  const person={id:former?.id||id(db.people,'RES'),lot:unit.lot,kind,name,start,end,household,dob,
    ...profile(input,former),members:former?.members||[],inactive:false,endedAt:'',endReason:'',endedBy:''};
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
        keys:number(input.keys,'Kunci'),cards:number(input.cards,'Kartu akses'),
        accessCard:text(input.accessCard).slice(0,80),intercom:text(input.intercom).slice(0,80),telkom:text(input.telkom).slice(0,80)};
      h.complete=completed;
      u.str=true;
      u.strDate=h.complete;
    }
    h.checks=checks;
  }
  if (!first) db.handover.push(h);
  writeAudit(db,input.invite?'undangan':'serah terima',u.lot,actor);
}
export function monthBounds(period) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(period)) throw Error('Periode tagihan tidak valid.');
  const [y,m]=period.split('-').map(Number);
  const d=new Date(Date.UTC(y,m,0)).getUTCDate();
  const next=new Date(Date.UTC(y,m,20)).toISOString().slice(0,10);
  return {start:period+'-01',end:period+'-'+d,days:d,due:next};
}
export function saveRates(db,input,actor) {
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
  monthBounds(input.period);
  const percent=text(input.ppn).replace(',','.')||'0';
  if(!/^\d{1,2}(?:\.\d{1,2})?$/.test(percent)) throw Error('PPN harus 0–99,99 persen.');
  const values={electricity:amount(input.electricity,'Tarif listrik'),water:amount(input.water,'Tarif air'),ppn:Number(percent)};
  // Optional monthly amounts in Rupiah. They are not inferred from electricity consumption.
  values.fixed=amount(text(input.fixed)||'0','Beban tetap');
  values.pju=amount(text(input.pju)||'0','PJU');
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
export function endContract(db,identifier,input,actor) {
  const row=db.contracts.find(x=>x.id===identifier&&!x.endedBy&&!x.voided);
  const end=date(input.end,'Akhir kontrak');
  const reason=need(input.reason,'Alasan');
  if(!row||end<row.start||end>=row.end) throw Error('Pilih tanggal yang lebih awal dalam masa kontrak.');
  Object.assign(row,{originalEnd:row.end,end,endedBy:actor,reason});
  writeAudit(db,'akhiri kontrak',identifier,actor);
}
export function voidContract(db,identifier,reason,actor) {
  const row=db.contracts.find(x=>x.id===identifier&&!x.voided);
  if(!row) throw Error('Pilih kontrak yang belum dibatalkan.');
  const invoice=db.invoices.find(i=>!i.voided&&i.charges?.some(c=>c.contract===identifier));
  if(invoice) throw Error('Kontrak sudah ditagih di '+invoice.id+'. Batalkan invoice dahulu atau pilih Akhiri Lebih Awal.');
  row.voided=voidMark(reason,actor);
  writeAudit(db,'batal kontrak',identifier,actor,row.voided.reason);
}
export function saveBreak(db,input,actor) {
  const u=lotOf(db,input.lot);
  const from=date(input.from,'Mulai IPL break',true), until=date(input.until,'Akhir IPL break',true);
  if ((from||until)&&(!from||!until||until<from)) throw Error('Isi kedua tanggal IPL break dengan urutan yang benar.');
  u.iplBreak=from?{from,until}:null;
  writeAudit(db,'IPL break',u.lot,actor);
}
export function saveCredit(db,input,actor) {
  const u=lotOf(db,input.lot);
  monthBounds(input.start);
  monthBounds(input.end);
  const reference=need(input.reference,'Referensi');
  if(input.end<input.start || db.credits.some(r=>!r.voided&&r.lot===u.lot&&same(r.reference,reference))) throw Error('Periksa periode atau referensi prabayar ganda.');
  const paid=amount(input.amount,'Prabayar',1);
  db.credits.push({id:id(db.credits,'IPL'),lot:u.lot,start:input.start,end:input.end,amount:paid,balance:paid,reference,actor});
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
function coversClaim(credit,claim) {
  const {paidPeriod,advanceMonths}=claim.details;
  return credit&&!credit.voided&&credit.lot===claim.lot&&(!paidPeriod||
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
  if(review&&(review.creditId==='none'||coversClaim(db.credits.find(c=>c.id===review.creditId),h))) return null;
  return h.details;
}
export function reconcileSTR(db,input,actor) {
  const {lot}=lotOf(db,input.lot);
  if(!strHold(db,lot)) throw Error('Tidak ada pembayaran STR yang menunggu rekonsiliasi untuk '+lot+'.');
  const h=strClaim(db,lot), creditId=need(input.creditId,'Keputusan rekonsiliasi');
  const row={...voidMark(input.reason,actor),creditId};
  if(creditId!=='none') {
    const credit=db.credits.find(c=>c.id===creditId);
    if(!coversClaim(credit,h)||credit.balance<=0) throw Error('Pilih prabayar IPL aktif untuk unit dan seluruh periode STR yang masih memiliki saldo.');
    Object.assign(row,{reference:credit.reference,amount:credit.amount,balance:credit.balance});
  }
  (h.reconciliations??=[]).push(row);
  writeAudit(db,'rekonsiliasi STR',lot,actor,(creditId==='none'?'Tanpa prabayar':creditId)+' · '+row.reason);
  return row;
}
// Invoices issued before creditUse was recorded only say how much IPL credit they consumed.
const usesCredit=(inv,credit)=>inv.creditUse?inv.creditUse.some(x=>x.id===credit.id)
  :inv.credit>0&&inv.lot===credit.lot&&credit.start<=inv.period&&credit.end>=inv.period;
export function voidCredit(db,identifier,reason,actor) {
  const row=db.credits.find(x=>x.id===identifier&&!x.voided);
  if(!row) throw Error('Pilih prabayar yang belum dibatalkan.');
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
function recheckNextMeter(db,row,actor) {
  const next=db.meters.filter(r=>r.lot===row.lot&&r.period>row.period).sort((a,b)=>a.period.localeCompare(b.period))[0];
  if(!next) return;
  const flags=meterFlags(next,row);
  if(!flags.length&&!next.flags.length) return;
  if(next.confirmed) next.reviews=[...(next.reviews||[]),{confirmed:next.confirmed,confirmedBy:next.confirmedBy,flags:next.flags}];
  Object.assign(next,{flags,confirmed:'',confirmedBy:''});
  writeAudit(db,'periksa ulang meter',next.id,actor,'Koreksi periode '+row.period);
}
export const meterPhoto=f=>typeof f?.data==='string'&&/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(f.data);
export function saveMeter(db,input,actor,role='eng') {
  const u=lotOf(db,input.lot);
  const bound=monthBounds(input.period);
  if(activeInvoices(db,u.lot,input.period).some(r=>r.kind!=='OT')) throw Error('Tagihan telah diterbitkan. Meter periode ini terkunci.');
  const readDate=date(input.date,'Tanggal baca');
  if (readDate<bound.start||readDate>bound.end) throw Error('Tanggal baca di luar periode.');
  const e0=meter(input.e0),e1=meter(input.e1),w0=meter(input.w0),w1=meter(input.w1);
  if (e1<e0||w1<w0) throw Error('Meter akhir tidak boleh kurang dari meter awal.');
  const photos=[input.ePhoto||null,input.wPhoto||null];
  if(photos.some(f=>f&&!meterPhoto(f))) throw Error('Foto meter harus berupa gambar JPG, PNG, GIF atau WebP.');
  const previous=db.meters.filter(r=>r.lot===u.lot&&r.period<input.period).sort((a,b)=>b.period.localeCompare(a.period))[0];
  const key=u.lot+'|'+input.period;
  const old=db.meters.find(x=>x.id===key);
  if(old&&!input.edit) throw Error('Meter periode ini sudah ada. Pilih Koreksi.');
  if(input.edit&&input.edit!==key) throw Error('Koreksi hanya berlaku untuk unit dan periode yang dipilih.');
  const row={id:key,lot:u.lot,period:input.period,date:readDate,e0,e1,w0,w1,flags:meterFlags({e0,e1,w0,w1},previous),actor,actorRole:role,
    confirmed:'',confirmedBy:'',photos,
    history:old?[...(old.history||[]),{date:old.date,e0:old.e0,e1:old.e1,w0:old.w0,w1:old.w1,actor:old.actor,confirmed:old.confirmed}]:[]};
  const changed=!old||['e0','e1','w0','w1'].some(k=>old[k]!==row[k]);
  // Check before mutating either reading. A later invoice depends on this baseline.
  if(changed) {
    const next=db.meters.filter(r=>r.lot===u.lot&&r.period>row.period).sort((a,b)=>a.period.localeCompare(b.period))[0];
    const locked=next&&activeInvoices(db,u.lot,next.period).find(i=>i.kind!=='OT');
    if(locked) throw Error('Rekonsiliasi meter '+next.period+' diperlukan. Batalkan invoice '+locked.id+' sebelum mengubah periode sebelumnya.');
  }
  if (old) Object.assign(old,row); else db.meters.push(row);
  writeAudit(db,old?'koreksi meter':'baca meter',key,actor);
  if(changed) recheckNextMeter(db,row,actor);
  return row;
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
  if(text(reason).length<10) throw Error('Alasan minimal 10 karakter.');
  r.confirmed=need(reason,'Alasan');
  r.confirmedBy=actor;
  writeAudit(db,'konfirmasi meter',key,actor,r.confirmed);
}
export function addCharge(db,input,actor) {
  const u=lotOf(db,input.lot);
  monthBounds(input.period);
  const item=db.items.find(x=>same(x.code,input.code)&&x.active!==false&&!isPackage(x));
  if(!item) throw Error('Pilih barang atau jasa aktif dari katalog.');
  const rate=itemRate(item,u);
  if(!Number.isSafeInteger(rate)) throw Error('Tarif untuk tipe unit ini belum tersedia.');
  const raw=text(input.qty).replace(',','.');
  const qty=Number(raw), reference=need(input.reference,'Referensi');
  const validQty=(item.quantityUnit==='kg'?/^\d+(?:\.\d{1,2})?$/:/^\d+$/).test(raw)&&qty>0&&qty<=1000;
  if (!validQty||db.charges.some(x=>!x.voided&&x.lot===u.lot&&x.period===input.period&&x.code===item.code&&x.reference===reference)) throw Error('Jumlah atau referensi layanan tidak valid.');
  const order=db.orders.find(x=>x.lot===u.lot&&same(x.id,reference));
  if(order?.lines.some(l=>l.code===item.code&&!l.removed&&!l.waived&&isBillable(order,l))) {
    throw Error('Item ini sudah tercatat di '+order.id+' dan ditagih otomatis setelah WO ditutup.');
  }
  const total=Math.round(qty*rate);
  db.charges.push({id:id(db.charges,'OT'),lot:u.lot,period:input.period,code:item.code,label:item.description,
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
  const billed=new Map(db.invoices.filter(i=>!i.voided).flatMap(i=>(i.charges||[]).map(c=>[c.id,i.id])));
  const rows=db.charges.filter(c=>c.period===period&&wanted(c)).map(c=>({...c,source:'Manual'}));
  const keyed=new Set(db.charges.filter(c=>!c.voided).map(c=>[c.lot,normalizeCode(c.reference),c.code].join('|')));
  for(const order of db.orders.filter(x=>x.closing&&wanted(x)&&dateKey(x.closing.closeDate).startsWith(period))) {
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
  const row=chargeRows(db,period).find(r=>r.id===identifier);
  if(!row||row.voided) throw Error('Pilih layanan yang belum dibatalkan.');
  if(row.invoice) throw Error('Layanan sudah terbit di '+row.invoice+'. Batalkan invoice atau buat nota kredit.');
  const mark=voidMark(reason,actor);
  if(row.source==='Manual') db.charges.find(c=>c.id===identifier).voided=mark;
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

function mainBill(db,u,period,m,parties) {
  const b=monthBounds(period), rate=rateFor(db,u.lot,period), tariff=utilityRateFor(db,period);
  const perMonth=value=>Math.round(Math.round(u.area*100)*value/100);
  const days=parties.map(p=>p.days), iplDays=parties.map(p=>payableDays(u,p.from,p.to));
  const IPL=Math.round(perMonth(rate.ipl)*iplDays.reduce((n,x)=>n+x,0)/b.days);
  const creditRows=db.credits.filter(r=>!r.voided&&r.lot===u.lot&&r.start<=period&&r.end>=period&&r.balance>0);
  const electricity=Math.round((m.e1-m.e0)*tariff.electricity/100), water=Math.round((m.w1-m.w0)*tariff.water/100);
  const fixed=tariff.fixed||0, pju=tariff.pju||0;
  const shares={IPL:allocate(IPL,iplDays),SF:allocate(perMonth(rate.sf),days),
    fixed:allocate(fixed,days),pju:allocate(pju,days),electricity:allocate(electricity,days),water:allocate(water,days)};
  shares.credit=allocate(Math.min(IPL,sumOf(creditRows,'balance')),shares.IPL);
  shares.tax=allocate(Math.round((electricity+water)*Math.round((tariff.ppn||0)*100)/10000),parties.map((_,i)=>shares.electricity[i]+shares.water[i]));
  const parts=parties.map((p,i)=>{
    const bill=Object.fromEntries(components.map(k=>[k,shares[k][i]]));
    return {...p,...bill,total:bill.IPL+bill.SF+bill.electricity+bill.water+bill.tax+bill.fixed+bill.pju-bill.credit};
  });
  return {parts,creditRows:creditRows.map(x=>x.id),rates:rate,area:u.area,
    tariffs:{electricity:tariff.electricity,water:tariff.water,ppn:tariff.ppn||0,...(fixed||pju?{fixed,pju}:{})},
    reading:{e0:m.e0,e1:m.e1,w0:m.w0,w1:m.w1}};
}
const dayRange=p=>p.name+' tgl '+Number(p.from.slice(8))+'–'+Number(p.to.slice(8))+' ('+p.days+' hari)';
function calculatePreview(db,lot,period) {
  const u=lotOf(db,lot), b=monthBounds(period);
  const issued=activeInvoices(db,u.lot,period);
  const main=issued.filter(x=>x.kind!=='OT'), services=issued.filter(x=>x.kind==='OT');
  const m=db.meters.find(x=>x.lot===u.lot&&x.period===period);
  const parties=occupancy(db,u,period);
  const charges=chargeRows(db,period,u.lot).filter(x=>x.status==='Belum ditagih');
  const pendingSTR=Boolean(strHold(db,u.lot,period));
  const held=pendingSTR?'Rekonsiliasi STR':parties.some(p=>!p.name)?'Lengkapi penghuni':!u.area?'Luas belum tersedia':!m?'Meter belum ada':m.flags.length&&!m.confirmed?'Tinjau SPV':!utilityRateFor(db,period)?'Tarif utilitas belum tersedia':'';
  const mainReady=!main.length&&!held;
  const servicesReady=Boolean(!pendingSTR&&charges.length&&u.name&&(!m||mainReady||main.length));
  const mainState=main.length?'Terbit':held||'Siap';
  const servicesState=charges.length?(servicesReady?'Siap':u.name?'Tertahan':'Lengkapi pemilik'):services.length?'Terbit':'';
  const state=mainReady||servicesReady?'Siap':issued.length&&!charges.length&&(main.length||!m)?'Terbit':main.length?'Lengkapi penghuni':mainState;
  const status=!servicesState?(main.length?'MC Terbit':mainState):mainState===servicesState?'MC + OT '+mainState:'MC '+mainState+' · OT '+servicesState;
  const pending=mainReady?mainBill(db,u,period,m,parties):{parts:[],creditRows:[]};
  const toIssue=servicesReady?charges:[];
  const known=mainReady||main.length>0;
  const names=main.length?main.map(i=>i.recipient):!mainReady&&servicesReady?[u.name]:parties.map(p=>p.name);
  const issueTotal=sumOf(pending.parts,'total')+chargeTotal(toIssue), issuedTotal=sumOf(issued,'total');
  return {lot:u.lot,period,recipient:[...new Set(names)].filter(Boolean).join(' + '),owner:u.name,strHold:pendingSTR,
    ...Object.fromEntries(components.map(k=>[k,known?sumOf(main,k)+sumOf(pending.parts,k):null])),
    services:servicesState?chargeTotal(charges)+sumOf(services,'total'):null,
    total:state==='Siap'||issued.length?issuedTotal+issueTotal:null,issueTotal,issuedTotal:issued.length?issuedTotal:null,
    invoices:issued.map(i=>i.id),charges:toIssue,...pending,due:b.due,
    state:pendingSTR?'Rekonsiliasi STR':state,status:pendingSTR?'Rekonsiliasi STR':status,mainReady,servicesReady,
    note:!main.length&&parties.length>1?'Pergantian penghuni: '+parties.map(p=>p.name?dayRange(p):dayRange({...p,name:'Pemilik belum diisi'})).join(' · ')+'. Biaya dibagi per hari.':''};
}

// IPL/SF and WE are two views of a single monthly charge. Both use the same unit draft,
// so generating from the second view cannot duplicate an invoice or consume a credit.
export function activeDraft(db,lot,period) {
  return db.drafts?.find(r=>r.lot===lot&&r.period===period&&!r.voided&&!r.postedAt);
}
const changed=(draft,preview)=>JSON.stringify(draft.preview)!==JSON.stringify(preview);
export function billingPreview(db,lot,period) {
  const row=calculatePreview(db,lot,period);
  const draft=activeDraft(db,row.lot,period);
  if(!draft) return {...row,draftId:'',stale:false};
  const stale=changed(draft,row);
  const state=stale?'Draf berubah':'Draf';
  return {...row,draftId:draft.id,stale,state,status:state+(row.strHold?' · Rekonsiliasi STR':'')};
}
function batchLots(db,period,lots,actor) {
  need(actor,'Nama petugas');
  monthBounds(period);
  if(!Array.isArray(lots)||!lots.length) throw Error('Pilih tagihan siap atau draf terlebih dahulu.');
  return [...new Set(lots.map(lot=>lotOf(db,lot).lot))];
}
function readyRows(db,period,lots,actor) {
  const rows=batchLots(db,period,lots,actor).map(lot=>billingPreview(db,lot,period));
  if(rows.some(r=>r.state!=='Siap')) throw Error('Pilih tagihan siap. Muat ulang untuk melihat perubahan.');
  if(rows.some(r=>!Number.isSafeInteger(r.issueTotal)||r.issueTotal<0)) throw Error('Nilai tagihan melampaui batas Rupiah.');
  return rows;
}
export function generateDraft(db,period,lots,actor) {
  const rows=readyRows(db,period,lots,actor);
  const at=new Date().toISOString();
  return rows.map(({draftId,stale,...preview})=>{
    const record={id:id(db.drafts,'DRF-'+period.replace('-','')),lot:preview.lot,period,at,actor,
      preview:structuredClone(preview)};
    db.drafts.push(record);
    writeAudit(db,'generate draf',record.id,actor,record.lot);
    return record;
  });
}
function selectedDrafts(db,period,lots,actor) {
  return batchLots(db,period,lots,actor).map(lot=>{
    const draft=activeDraft(db,lot,period);
    if(!draft) throw Error('Pilih draf aktif. Draf '+lot+' tidak ada atau sudah diproses.');
    return draft;
  });
}
export function undoDraft(db,period,lots,reason,actor) {
  const rows=selectedDrafts(db,period,lots,actor), mark=voidMark(reason,actor);
  for(const draft of rows) {
    draft.voided={...mark};
    writeAudit(db,'undo generate',draft.id,actor,mark.reason);
  }
  return rows;
}
export function postDraft(db,period,lots,actor) {
  const drafts=selectedDrafts(db,period,lots,actor);
  // Recompute all selected units before writing the first invoice. Drafts reserve no money.
  const rows=drafts.map(draft=>{
    const row=calculatePreview(db,draft.lot,period);
    if(row.state!=='Siap'||changed(draft,row)) throw Error('Draf '+draft.lot+' berubah. Lakukan Undo Generate, tinjau dan Generate ulang.');
    return row;
  });
  const saved=issueRows(db,period,rows,actor);
  const postedAt=new Date().toISOString();
  for(const draft of drafts) {
    const invoices=saved.filter(inv=>inv.lot===draft.lot);
    for(const invoice of invoices) invoice.draftId=draft.id;
    Object.assign(draft,{postedAt,postedBy:actor,invoices:invoices.map(i=>i.id)});
    writeAudit(db,'post draf',draft.id,actor,draft.invoices.join(', '));
  }
  return saved;
}
// Direct issuance is retained for the historical practice fixtures only.
export function issueMonth(db,period,lots,actor) {
  return issueRows(db,period,readyRows(db,period,lots,actor),actor);
}
function issueRows(db,period,rows,actor) {
  const saved=[];
  const issue=(kind,bill)=>{
    const inv={...bill,kind,id:id(db.invoices,kind+'-'+period.replace('-','')),issuer:actor,issuedAt:new Date().toISOString()};
    db.invoices.push(inv);
    saved.push(inv);
    writeAudit(db,'terbit',inv.id,actor);
    return inv;
  };
  for(const row of rows){
    const common={lot:row.lot,period,due:row.due,paid:0,credited:0};
    if(row.mainReady){
      const group=row.parts.map(({name,kind:party,...part})=>{
        let remaining=part.credit;
        const creditUse=[];
        for(const ref of row.creditRows) {
          const credit=db.credits.find(x=>x.id===ref);
          const used=Math.min(remaining,credit.balance);
          if(!used) continue;
          credit.balance-=used;
          remaining-=used;
          creditUse.push({id:ref,amount:used});
        }
        return issue('MC',{...common,recipient:name,party,...part,creditUse,charges:[],rates:row.rates,area:row.area,tariffs:row.tariffs,reading:row.reading});
      });
      if(group.length>1) for(const inv of group) inv.split=group.map(i=>i.id);
    }
    if(row.servicesReady) issue('OT',{...common,recipient:row.owner,IPL:0,SF:0,credit:0,electricity:0,water:0,tax:0,fixed:0,pju:0,
      charges:row.charges.map(({status,invoice,voided,...c})=>c),total:chargeTotal(row.charges)});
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
  const reference=need(input.reference,'Referensi pembayaran');
  const value=amount(input.amount,'Pembayaran',1);
  const start=monthBounds(inv.period).start;
  const paidOn=dateWithin(input.date,'Tanggal bayar',{min:start,minReason:'tidak boleh sebelum periode tagihan ('+dateLabel(start)+')'});
  if(value>outstanding(inv)) throw Error('Pembayaran melebihi sisa tagihan.');
  if(db.payments.some(p=>!p.voided&&p.invoice===inv.id&&p.reference===reference)) throw Error('Referensi pembayaran ganda untuk invoice ini.');
  inv.paid+=value;
  const row={id:id(db.payments,'PAY'),invoice:inv.id,lot:inv.lot,recipient:inv.recipient,reference,amount:value,date:paidOn,actor};
  db.payments.push(row);
  writeAudit(db,'bayar',inv.id,actor);
  return row;
}
export function reversePayment(db,identifier,reason,actor) {
  const row=db.payments.find(p=>p.id===identifier&&!p.voided);
  if(!row) throw Error('Pilih pembayaran yang belum dibatalkan.');
  row.voided=voidMark(reason,actor);
  db.invoices.find(i=>i.id===row.invoice).paid-=row.amount;
  writeAudit(db,'batal pembayaran',identifier,actor,row.voided.reason);
}
