import { dateJakarta, dateKey, parseMoney } from './domain.mjs';

export const unitStates = ['Belum siap', 'Standard ready', 'Furnished ready', 'Show unit', 'Jaminan sewa'];
export const peopleTypes = ['Pemilik', 'Penyewa', 'Penghuni'];
export const handoverChecks = ['PPJB', 'BAST', 'Kunci', 'Kartu akses', 'House Rule'];
const areas = { A:221.21, C1:109.76, C2:115.15, C3:105.05, C4:105.26, D1:76.94, D2:62.38,
  D3:79.97, S1:66.73, S2:66.73, E1:102.09, E2:102.09, P1:230, P2:230 };
const fields = ['units','people','ownership','handover','meters','invoices','charges','credits','payments','rates','audit'];
export const currentPeriod = () => dateKey(dateJakarta()).slice(0,7);
export const dateLabel = (iso) => iso ? iso.split('-').reverse().join('/') : '';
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
    return { lot:tower[0]+floor+type,tower,floor,type,area,name:'',str:false,status:'Belum siap' };
  })));
}
export function upgrade(db) {
  for (const k of fields) db[k] ??= [];
  const lots = new Set(db.units.map(u=>normalizeCode(u.lot)));
  for (const unit of inventory()) if (!lots.has(normalizeCode(unit.lot))) db.units.push(unit);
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
function writeAudit(db,event,entity,actor) {
  db.audit.push({event,entity,actor:need(actor,'Nama petugas'),at:new Date().toISOString()});
}
function id(rows,prefix) {
  const max = rows.reduce((n,row)=>Math.max(n, Number(String(row.id).split('-').at(-1))||0),0);
  return prefix+'-'+String(max+1).padStart(4,'0');
}
export function saveUnit(db, input, actor) {
  const u=lotOf(db,input.lot);
  const name=text(input.owner);
  if (name.length>120) throw Error('Nama pemilik maksimal 120 karakter.');
  const status=text(input.status)||u.status||unitStates[0];
  if (!unitStates.includes(status)) throw Error('Status unit tidak valid.');
  const legal=text(input.legal);
  if (legal&&!['PPJB','AJB','Sertifikat'].includes(legal)) throw Error('Status dokumen tidak valid.');
  const guaranteeStart=status==='Jaminan sewa'?date(input.guaranteeStart,'Awal jaminan'):'';
  const guaranteeEnd=status==='Jaminan sewa'?date(input.guaranteeEnd,'Akhir jaminan'):'';
  if (guaranteeEnd<guaranteeStart) throw Error('Akhir jaminan harus setelah tanggal mulai.');
  if (u.name&&u.name!==name) db.ownership.unshift({id:id(db.ownership,'OWN'),lot:u.lot,name:u.name,end:dateKey(dateJakarta())});
  Object.assign(u,{name,status,legal,guaranteeStart,guaranteeEnd});
  writeAudit(db,'unit',u.lot,actor);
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
  if(kind==='Penyewa'&&db.people.some(p=>p.id!==input.id&&p.lot===unit.lot&&p.kind==='Penyewa'&&p.start<=end&&(p.endedAt||p.end)>=start)){
    throw Error('Periode penyewa bertumpang tindih pada unit ini.');
  }
  const household=text(input.household).split('\n').map(s=>s.trim()).filter(Boolean);
  if(household.length>15||household.some(s=>s.length>120)) throw Error('Maksimal 15 anggota keluarga.');
  const person={id:former?.id||id(db.people,'RES'),lot:unit.lot,kind,name,start,end,household,inactive:false};
  if (former) Object.assign(former,person); else db.people.unshift(person);
  if(kind==='Pemilik'&&unit.name!==name) saveUnit(db,{...unit,owner:name},actor);
  writeAudit(db,'penghuni',person.id,actor);
  return person;
}
export function endPerson(db, identifier, day, actor) {
  const p=db.people.find(row=>row.id===identifier&&!row.inactive);
  if(!p) throw Error('Pilih penghuni aktif.');
  const endedAt=date(day,'Tanggal keluar');
  if(endedAt<p.start || (p.end&&endedAt>p.end)) throw Error('Tanggal keluar di luar masa tinggal.');
  Object.assign(p,{inactive:true,endedAt});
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
    const invited=date(input.invited,'Tanggal undangan');
    if(h.complete) throw Error('Serah terima sudah selesai.');
    if(h.invitations.length>=3) throw Error('Tiga undangan telah dicatat.');
    if(h.invitations.length&&invited<=h.invitations.at(-1)) throw Error('Undangan baru harus setelah undangan terakhir.');
    h.invitations.push(invited);
  } else {
    if (h.complete) throw Error('Serah terima sudah selesai.');
    const checks=handoverChecks.filter(x=>input.checks?.includes(x));
    if (input.complete) {
      if(!u.name||checks.length!==handoverChecks.length) throw Error('Lengkapi nama pemilik dan checklist terlebih dahulu.');
      h.complete=date(input.completed,'Tanggal STR');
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
  const u=lotOf(db,input.lot);
  monthBounds(input.period);
  const key=u.lot+'|'+input.period;
  const row={id:key,lot:u.lot,period:input.period,ipl:amount(input.ipl,'Tarif IPL'),sf:amount(input.sf,'Tarif SF')};
  const hit=db.rates.findIndex(x=>x.id===key);
  if (hit>=0) db.rates[hit]=row; else db.rates.push(row);
  writeAudit(db,'tarif',key,actor);
}
export function rateFor(db,lot,period) {
  return db.rates.filter(r=>r.lot===lot&&r.period<=period).sort((a,b)=>b.period.localeCompare(a.period))[0]||{ipl:17500,sf:0};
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
  if(input.end<input.start || db.credits.some(r=>r.lot===u.lot&&r.reference===reference)) throw Error('Periksa periode atau referensi prabayar ganda.');
  db.credits.push({id:id(db.credits,'IPL'),lot:u.lot,start:input.start,end:input.end,balance:amount(input.amount,'Prabayar',1),reference});
  writeAudit(db,'prabayar',u.lot,actor);
}
export function saveMeter(db,input,actor) {
  const u=lotOf(db,input.lot);
  const bound=monthBounds(input.period);
  if(db.invoices.some(r=>r.lot===u.lot&&r.period===input.period&&r.kind!=='OT')) throw Error('Tagihan telah diterbitkan. Meter periode ini terkunci.');
  const readDate=date(input.date,'Tanggal baca');
  if (readDate<bound.start||readDate>bound.end) throw Error('Tanggal baca di luar periode.');
  const e0=meter(input.e0),e1=meter(input.e1),w0=meter(input.w0),w1=meter(input.w1);
  if (e1<e0||w1<w0) throw Error('Meter akhir tidak boleh kurang dari meter awal.');
  const before=db.meters.filter(r=>r.lot===u.lot&&r.period<input.period).sort((a,b)=>b.period.localeCompare(a.period));
  const latest=before[0], e=e1-e0,w=w1-w0;
  const names=[];
  if(latest&&(latest.e1!==e0||latest.w1!==w0)) names.push('Meter awal berbeda dari catatan terakhir');
  if(e>200000||w>5000) names.push('Pemakaian melewati ambang');
  if(latest&&((e>=2*(latest.e1-latest.e0)&&e-(latest.e1-latest.e0)>=10000)||(w>=2*(latest.w1-latest.w0)&&w-(latest.w1-latest.w0)>=500))) names.push('Pemakaian melonjak');
  const key=u.lot+'|'+input.period;
  const old=db.meters.find(x=>x.id===key);
  if(old&&!input.edit) throw Error('Meter periode ini sudah ada. Pilih Koreksi.');
  if(input.edit&&input.edit!==key) throw Error('Koreksi hanya berlaku untuk unit dan periode yang dipilih.');
  const row={id:key,lot:u.lot,period:input.period,date:readDate,e0,e1,w0,w1,flags:names,actor,confirmed:'',photos:[input.ePhoto||null,input.wPhoto||null],
    history:old?[...(old.history||[]),{date:old.date,e0:old.e0,e1:old.e1,w0:old.w0,w1:old.w1,actor:old.actor,confirmed:old.confirmed}]:[]};
  if (old) Object.assign(old,row); else db.meters.push(row);
  writeAudit(db,old?'koreksi meter':'baca meter',key,actor);
  return row;
}
export function confirmMeter(db,key,reason,actor) {
  const r=db.meters.find(x=>x.id===key);
  if (!r?.flags.length||r.confirmed) throw Error('Pilih meter yang ditahan.');
  if(text(reason).length<10) throw Error('Alasan minimal 10 karakter.');
  r.confirmed=need(reason,'Alasan');
  r.confirmedBy=actor;
  writeAudit(db,'konfirmasi meter',key,actor);
}
export function addCharge(db,input,actor) {
  const u=lotOf(db,input.lot);
  monthBounds(input.period);
  if(db.invoices.some(r=>r.lot===u.lot&&r.period===input.period&&r.kind==='OT')) throw Error('Tagihan layanan periode ini sudah terbit.');
  const item=db.items.find(x=>same(x.code,input.code));
  if(!item) throw Error('Pilih barang atau jasa dari katalog.');
  const reference=need(input.reference,'Referensi'), qty=amount(input.qty,'Jumlah',1);
  if (qty>1000||db.charges.some(x=>x.lot===u.lot&&x.period===input.period&&x.code===item.code&&x.reference===reference)) throw Error('Jumlah atau referensi layanan tidak valid.');
  db.charges.push({id:id(db.charges,'OT'),lot:u.lot,period:input.period,code:item.code,label:item.description,qty,rate:item.price,reference});
  writeAudit(db,'layanan',u.lot,actor);
}
function prorated(unit,period,rate) {
  const b=monthBounds(period);
  const base=Math.round(Math.round(unit.area*100)*rate/100);
  const first=unit.iplBreak?.from>b.start?unit.iplBreak.from:b.start;
  const last=unit.iplBreak?.until<b.end?unit.iplBreak.until:b.end;
  const waived=unit.iplBreak&&first<=last?((Date.parse(last)-Date.parse(first))/86400000)+1:0;
  return Math.round(base*(b.days-waived)/b.days);
}
export function billingPreview(db,lot,period) {
  const u=lotOf(db,lot), b=monthBounds(period);
  const issued=db.invoices.filter(x=>x.lot===u.lot&&x.period===period);
  const mainIssued=issued.some(x=>x.kind!=='OT');
  const servicesIssued=issued.some(x=>x.kind==='OT');
  const m=db.meters.find(x=>x.lot===u.lot&&x.period===period);
  const tenant=db.people.find(p=>p.lot===u.lot&&p.kind==='Penyewa'&&p.start<=b.end&&(p.endedAt||p.end)>=b.start);
  const recipient=tenant?.name||u.name;
  const charges=servicesIssued?[]:db.charges.filter(x=>x.lot===u.lot&&x.period===period);
  const mainReady=!mainIssued&&Boolean(recipient&&u.area&&m&&(!m.flags.length||m.confirmed));
  const servicesReady=Boolean(charges.length&&u.name&&(!m||mainReady||mainIssued));
  if (!mainReady&&!servicesReady) {
    if (issued.length&&(!m||mainIssued)&&!charges.length) return {...issued[0],state:'Terbit'};
    const state=!recipient||charges.length&&!u.name&&!mainReady?'Lengkapi penghuni':!u.area?'Luas belum tersedia':!m?'Meter belum ada':'Tinjau SPV';
    return {lot:u.lot,period,recipient,state};
  }
  const rate=rateFor(db,u.lot,period);
  const IPL=mainReady?prorated(u,period,rate.ipl):0;
  const SF=mainReady?Math.round(Math.round(u.area*100)*rate.sf/100):0;
  const creditRows=mainReady?db.credits.filter(r=>r.lot===u.lot&&r.start<=period&&r.end>=period&&r.balance>0):[];
  const credit=Math.min(IPL,creditRows.reduce((n,l)=>n+l.balance,0));
  const electricity=mainReady?Math.round((m.e1-m.e0)*1870/100):0;
  const water=mainReady?Math.round((m.w1-m.w0)*7150/100):0;
  const extras=servicesReady?charges:[];
  const total=IPL+SF+electricity+water-credit+extras.reduce((n,x)=>n+x.qty*x.rate,0);
  return {lot:u.lot,period,recipient:mainReady?recipient:u.name,owner:u.name,IPL,SF,credit,electricity,water,
    charges:extras,total,paid:0,due:b.due,state:'Siap',creditRows:creditRows.map(x=>x.id),mainReady,servicesReady};
}
export function issueMonth(db,period,lots,actor) {
  const rows=[...new Set(lots)].map(lot=>billingPreview(db,lot,period));
  if(!rows.length||rows.some(r=>r.state!=='Siap')) throw Error('Pilih tagihan siap. Muat ulang untuk melihat perubahan.');
  const saved=[];
  const issue=(kind,bill)=>{
    const inv={...bill,kind,id:id(db.invoices,kind+'-'+period.replace('-','')),issuer:actor};
    db.invoices.push(inv);
    saved.push(inv);
    writeAudit(db,'terbit',inv.id,actor);
  };
  for(const row of rows){
    const common={lot:row.lot,period,due:row.due,paid:0};
    if(row.mainReady){
      let remaining=row.credit;
      for(const ref of row.creditRows) {
        const credit=db.credits.find(x=>x.id===ref);
        const used=Math.min(remaining,credit.balance);
        credit.balance-=used;
        remaining-=used;
      }
      const {recipient,IPL,SF,credit,electricity,water}=row;
      issue('MC',{...common,recipient,IPL,SF,credit,electricity,water,charges:[],total:IPL+SF+electricity+water-credit});
    }
    if(row.servicesReady) issue('OT',{...common,recipient:row.owner,IPL:0,SF:0,credit:0,electricity:0,water:0,charges:row.charges,
      total:row.charges.reduce((n,x)=>n+x.qty*x.rate,0)});
  }
  return saved;
}
export function pay(db,input,actor) {
  const inv=db.invoices.find(x=>x.id===input.invoice);
  const reference=need(input.reference,'Referensi pembayaran');
  const value=amount(input.amount,'Pembayaran',1);
  const paidOn=date(input.date,'Tanggal bayar');
  if(!inv||value>inv.total-inv.paid||db.payments.some(p=>p.invoice===inv.id&&p.reference===reference)||paidOn>dateKey(dateJakarta())) throw Error('Cek saldo, tanggal atau referensi ganda.');
  inv.paid+=value;
  db.payments.push({id:id(db.payments,'PAY'),invoice:inv.id,reference,amount:value,date:paidOn,actor});
  writeAudit(db,'bayar',inv.id,actor);
}
