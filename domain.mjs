import {isBonItem,isParking} from './cycle.mjs';
import {assertOpen} from './periods.mjs';
// Business rules for synthetic demonstrations; no network or browser dependencies.
export const statuses = ['Pesan Diterima', 'Dalam Pengecekan', 'Dalam Proses', 'Selesai', 'Menunggu Konfirmasi'];
export const channels = ['Phone', 'Visit', 'Letter', 'WhatsApp', 'Social Media', 'Google Review', 'In Person Recording'];
export const departments = ['Engineering', 'CS'];
export const categories = [
  { name: 'Mekanikal', dept: 'Engineering', subs: ['Pendingin udara', 'Pompa', 'Lainnya'] },
  { name: 'Elektrikal', dept: 'Engineering', subs: ['Pencahayaan', 'Stopkontak', 'Lainnya'] },
  { name: 'Plumbing', dept: 'Engineering', subs: ['Kebocoran', 'Saluran air', 'Lainnya'] },
  { name: 'Layanan Penghuni', dept: 'CS', subs: ['Akses', 'Informasi', 'Lainnya'] },
  { name: 'Kebersihan', dept: 'CS', subs: ['Unit', 'Area umum', 'Lainnya'] },
];
export const staff = [
  { name: 'QA Teknik 1', dept: 'Engineering' },
  { name: 'QA Teknik 2', dept: 'Engineering' },
  { name: 'QA CS 1', dept: 'CS' },
  { name: 'QA CS 2', dept: 'CS' },
];

const tz = 'Asia/Jakarta';
const df = new Intl.DateTimeFormat('en-GB', {timeZone: tz, day:'2-digit', month:'2-digit', year:'numeric'});
const tf = new Intl.DateTimeFormat('en-GB', {timeZone: tz, hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
const nf = new Intl.NumberFormat('id-ID', {maximumFractionDigits: 0});
export const dateJakarta = (now = new Date()) => df.format(now);
export const timeJakarta = (now = new Date()) => tf.format(now);
export const money = (value) => `Rp\u00a0${nf.format(value)}`;
export function parseMoney(value) {
  const normalized = String(value).trim().replace(/^Rp\s*/i, '');
  if (typeof value === 'number') return value;
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(normalized)) return NaN;
  return Number(normalized.replaceAll('.', ''));
}
// Live formatting for Rupiah inputs. An empty field stays empty: '' means "not filled in", never Rp 0.
export function formatMoneyInput(value, caret = value.length) {
  const digits = value.replace(/\D/g,'').slice(0,15);
  if (!digits) return {value:'', caret:0};
  let after = value.slice(caret).replace(/\D/g,'').length;
  const formatted = money(Number(digits));
  let position = formatted.length;
  while (after > 0 && position > 3) {
    position--;
    if (/\d/.test(formatted[position])) after--;
  }
  return {value:formatted, caret:position};
}
export const dateTimeLabel = (iso) => iso ? `${dateJakarta(new Date(iso))} ${timeJakarta(new Date(iso))}` : '';

export function dateKey(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) return '';
  const [, day, month, year] = match;
  const key = `${year}-${month}-${day}`;
  const parsed = new Date(`${key}T00:00:00Z`);
  if (+year < 1900 || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== key) return '';
  return key;
}
export function addDays(value, days) {
  const key = dateKey(value);
  if (!key || !Number.isInteger(days)) return '';
  const then = new Date(`${key}T00:00:00Z`);
  then.setUTCDate(then.getUTCDate() + days);
  return dateJakarta(then);
}
const validTime = (part) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(part);
function stamp(date, time) { return Date.parse(`${dateKey(date)}T${time}:00+07:00`); }
export function duration(order, now = new Date()) {
  const closure = order.closing;
  const start = stamp(closure?.startDate || order.date, closure?.startTime || order.time || '00:00');
  const end = closure ? stamp(closure.closeDate,closure.closeTime) : Number(now);
  const minutes = Math.max(0, Math.floor((end - start) / 60000));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const parts = [days && days+' Hari', hours % 24 && hours % 24+' Jam', minutes % 60 && minutes % 60+' Menit'];
  const text=closure ? parts.filter(Boolean).join(' ') || '0 Menit' : days+' Hari '+hours%24+' Jam';
  return {text, month: days >= 30 ? 'lebih 1 bln' : 'kurang 1 bln'};
}

const requireThat = (test,message) => { if (!test) throw new Error(message); };
const clean = (value) => String(value ?? '').trim();
function need(value, name) {
  const fixed = clean(value);
  requireThat(fixed, `${name} wajib diisi.`);
  return fixed;
}
function needDate(value, name) {
  const fixed = clean(value);
  requireThat(dateKey(fixed), `${name} harus tanggal yang sah (dd/mm/yyyy).`);
  return fixed;
}
function needChannel(value) {
  const fixed = clean(value);
  requireThat(channels.includes(fixed), 'Pilih cara pelaporan.');
  return fixed;
}
function needCategory(value) {
  const cat = categories.find((x)=>x.name === clean(value));
  requireThat(cat, 'Pilih kategori laporan.');
  return cat;
}
function findUnit(db, value) {
  const code = value => clean(value).toUpperCase().replace(/[′‘’]/g,"'").replace(/[\s._-]/g,'');
  const unit = db.units.find(x=>code(x.lot)===code(value));
  requireThat(unit, 'Pilih nomor unit yang terdaftar.');
  return unit;
}
function findById(rows, id) {
  const match = rows.find((x)=>x.id === id);
  requireThat(match, 'Pilih baris terlebih dahulu.');
  return match;
}
function activeWO(db, id) {
  const work = findById(db.orders,id);
  requireThat(!work.closing && !work.awaitingConfirmation && work.status !== 'Selesai', 'WO ini sudah ditutup.');
  return work;
}
function nextId(rows, prefix, width = 4) {
  const max = rows.reduce((acc,x)=> x.id.startsWith(prefix) ? Math.max(acc, Number(x.id.slice(prefix.length)) || 0) : acc, 0);
  return prefix + String(max + 1).padStart(width,'0');
}

// The report date determines the receiving desk. Historical demo units may have only a boolean.
export const beforeHandover=(unit,date)=>!unit?.str||Boolean(unit.strDate&&dateKey(date)<unit.strDate);
export const isReferral=(db,r)=>!r.direct&&!r.woId&&beforeHandover(findUnit(db,r.lot),r.date);
function assertCS(db,r){
  requireThat(!r.direct,'Laporan ini ditangani langsung tanpa WO.');
  requireThat(!r.referredTo&&!isReferral(db,r),'Unit belum STR pada tanggal laporan. Pilih Rujuk ke Developer/CR.');
}
export function resolveReferral(db,id,input,actor){
  const r=findById(db.referrals||[],id);
  requireThat(!r.resolution,'Tindak lanjut sudah dicatat.');
  const date=needDate(input.date,'Tanggal konfirmasi');
  requireThat(dateKey(date)>=dateKey(r.date)&&dateKey(date)<=dateKey(dateJakarta()),'Periksa tanggal konfirmasi Developer/CR.');
  const resolution={date,contact:need(input.contact,'PIC Developer/CR'),note:need(input.note,'Catatan'),actor:need(actor,'Petugas'),at:new Date().toISOString()};
  if(!r.pic||r.pic==='Tim Developer/CR')r.pic=resolution.contact;
  Object.assign(r,{resolution,status:'Diterima Developer/CR'});
  return r;
}
function refer(db,r,actor){
  const records=db.referrals??=[];
  const record={...r,dept:'Developer/CR',direct:true,id:nextId(records,'CR'),sourceId:r.id||'',status:'Menunggu Developer/CR',recordedBy:actor||'',recordedAt:new Date().toISOString()};
  if(r.events)record.events=[...r.events];
  records.unshift(record);
  return record;
}
export function referOld(db,id,actor){
  const r=findById(db.requests,id);
  requireThat(!r.referredTo&&isReferral(db,r),'Rujukan hanya untuk laporan sebelum STR yang belum memiliki WO.');
  const record=refer(db,r,need(actor,'Petugas'));
  r.referredTo=record.id;
  return record;
}
// Validate a resident intake without changing the request or referral lists.
// Invoice enquiries may predate handover and are filed with Finance separately.
export function requestRow(db,input) {
  const lot = findUnit(db,input.lot).lot;
  requireThat(['Pemilik','Penyewa','Penghuni'].includes(input.reporter),'Pilih status pelapor.');
  const row = {
    id: nextId(db.requests,'TR'), date: needDate(input.date,'Tgl Laporan'), lot,
    name: need(input.name,'Nama pelapor'), reporter: input.reporter, agent: clean(input.agent),
    category: needCategory(input.category).name, via: needChannel(input.via),
    description: clean(input.description), letter: Boolean(input.letter),
    attachment: input.attachment || null, status: statuses[0], verifiedDate: '', verifiedBy: '',
    dept:'', woId:'', closedBy:'', closedDate:'',
  };
  return row;
}
export function addRequest(db,input,actor) {
  const row=requestRow(db,input);
  if(isReferral(db,row))return refer(db,{...row,id:''},actor);
  db.requests.unshift(row);
  return row;
}
export function verifyRequest(db, id, {date, by}) {
  const request = findById(db.requests,id);
  assertCS(db,request);
  requireThat(request.status === statuses[0], 'Laporan ini sudah diverifikasi.');
  const verifiedDate = needDate(date,'Tgl Verifikasi');
  requireThat(dateKey(verifiedDate) >= dateKey(request.date), 'Tanggal verifikasi tidak boleh sebelum tanggal laporan.');
  const verifiedBy = need(by,'Verifikator');
  Object.assign(request,{verifiedDate,verifiedBy,status:statuses[1]});
  return request;
}
export function routeRequest(db, id, dept) {
  const request = findById(db.requests,id);
  assertCS(db,request);
  requireThat(request.status === statuses[1] || (request.status === statuses[2] && !request.woId), 'Verifikasi laporan sebelum meneruskan. Laporan yang sudah memiliki WO tidak dapat diteruskan ulang.');
  requireThat(departments.includes(dept),'Pilih departemen yang terdaftar.');
  requireRouting(dept,request.category);
  Object.assign(request,{dept,status:statuses[2]});
  return request;
}

function requireRouting(dept,...names) {
  requireThat(dept==='Engineering' || !names.some(name=>needCategory(name).dept==='Engineering'),
    'Pekerjaan teknis wajib ditangani Engineering. Pilih WO TO ENG atau minta Master memindahkan WO.');
}
function requireOwner(order,role){
  requireThat(role==='master'||(role==='eng'&&order.dept==='Engineering')||(role==='cs'&&order.dept==='CS'),
    'Hanya '+order.dept+' atau Master yang dapat mengubah WO ini.');
}
function orderFields(db, input, former) {
  const unit = findUnit(db,input.lot);
  const date = needDate(input.date,'Tanggal WO');
  const estimated = needDate(input.estimated || addDays(date,14),'Perkiraan selesai');
  requireThat(dateKey(estimated) >= dateKey(date), 'Perkiraan selesai tidak boleh sebelum tanggal WO.');
  const cat = needCategory(input.category);
  const subCategory = clean(input.subCategory);
  requireThat(!subCategory || cat.subs.includes(subCategory),'Pilih subjenis untuk kategori ini.');
  return {
    date, estimated, lot:unit.lot, name:unit.name, description:clean(input.description),
    requestBy:need(input.requestBy,'Pemohon'), via:needChannel(input.via), category:cat.name,
    subCategory, dept: former?.dept || cat.dept,
  };
}
function orderBase(db,type) {
  return { id: nextId(db.orders,type), type, requestId:'', status:'Pending', staff:[], lines:[], replies:[], closing:null };
}
export function addWO(db,input,role) {
  requireThat(['cs','eng','master'].includes(role),'Tidak berwenang membuat WO.');
  requireThat(!input.type || ['IN','Internal'].includes(input.type), 'WO eksternal dibuat dari Tenant Request.');
  const order = { ...orderBase(db,'IN'), ...orderFields(db,input) };
  if(role==='eng') requireOwner(order,role);
  db.orders.unshift(order);
  return order;
}
// Why a WO cannot be made from this request yet ('' when it can). Shared by the form and createWO.
export function woBlocker(request) {
  if (!request) return 'Pilih baris terlebih dahulu.';
  if (request.direct) return 'Laporan ini ditangani langsung tanpa WO.';
  if (request.referredTo) return 'Laporan sudah dirujuk ke Developer/CR.';
  if (request.woId) return `Laporan ini sudah memiliki WO ${request.woId}.`;
  if (request.status !== statuses[2] || !request.dept) return 'Verifikasi dan teruskan laporan (WO TO ENG / WO TO CS) sebelum membuat WO.';
  return '';
}
export function createWO(db, requestId, details = {}) {
  const request = findById(db.requests,requestId);
  assertCS(db,request);
  const blocker = woBlocker(request);
  requireThat(!blocker, blocker);
  const base = {
    ...orderBase(db,'EX'), requestId:request.id, dept:request.dept,
  };
  const order = {
    ...base,
    ...orderFields(db,{
      date:details.date || dateJakarta(), lot:request.lot, description:request.description,
      requestBy:request.name, via:request.via, category:details.category || request.category,
      subCategory:details.subCategory, estimated:details.estimated,
    },base),
  };
  requireThat(dateKey(order.date) >= dateKey(request.verifiedDate), 'Tanggal WO tidak boleh sebelum tanggal verifikasi.');
  requireRouting(order.dept,request.category,order.category);
  requireThat(!db.orders.some(x=>x.requestId===request.id),'Laporan ini sudah memiliki WO.');
  db.orders.unshift(order);
  request.woId = order.id;
  return order;
}
export function editWO(db,id,input,role) {
  const order = activeWO(db,id);
  requireOwner(order,role);
  requireThat(!Object.hasOwn(input,'type')||input.type===order.type,'Tipe WO tidak dapat diubah.');
  requireThat(!Object.hasOwn(input,'requestId')||input.requestId===order.requestId,'Nomor laporan tidak dapat diubah.');
  const merged = { ...order, ...input };
  if (order.type === 'EX') merged.lot = order.lot;
  if (input.category && input.category !== order.category && !Object.hasOwn(input,'subCategory')) merged.subCategory = '';
  const next = orderFields(db,merged,order);
  if (order.type === 'EX') requireThat(dateKey(next.date) >= dateKey(findById(db.requests,order.requestId).verifiedDate), 'Tanggal WO tidak boleh sebelum tanggal verifikasi.');
  requireThat(next.lot===order.lot||!order.lines.some(l=>!l.removed),'Nomor unit tidak dapat diubah selama ada item aktif.');
  requireRouting(order.dept,next.category);
  Object.assign(order,next);
  return order;
}
export function assignStaff(db,id,names) {
  const order = activeWO(db,id);
  const unique = [...new Set(names)];
  requireThat(unique.every((name)=>staff.some((s)=>s.name === name && s.dept === order.dept)), 'Pilih petugas dari departemen WO.');
  order.staff = unique;
  return order;
}
export function assignDepartment(db,id,dept,role) {
  requireThat(role==='master','Hanya Master yang dapat memindahkan WO.');
  const order = activeWO(db,id);
  requireThat(departments.includes(dept),'Pilih departemen yang terdaftar.');
  const request = order.requestId ? findById(db.requests,order.requestId) : null;
  requireRouting(dept,order.category,...(request?[request.category]:[]));
  if(order.dept!==dept) order.staff=[];
  order.dept=dept;
  if(request) request.dept=dept;
  return order;
}

export const priceGroups = ['Barang / jasa', 'Cleaning', 'Paket mingguan', 'Paket bulanan'];
export const priceBands = ['AP','B','BA','CE','DS'];
export const priceBandLabels = {AP:'A/P', B:'B', BA:"B′/Ba", CE:'C/E', DS:'D/S'};
export const isPackage = item => item?.group === 'Paket mingguan' || item?.group === 'Paket bulanan';

export function itemRate(item, unit) {
  if (!item?.ratesByType) return item?.price;
  const type = unit?.type || '';
  const band = /^[AP]/.test(type) ? 'AP' : /^Ba|^B.*'$/.test(type) ? 'BA'
    : /^B/.test(type) ? 'B' : /^[CE]/.test(type) ? 'CE' : /^[DS]/.test(type) ? 'DS' : '';
  return item.ratesByType[band];
}

export function saveItem(db,input,previousCode) {
  const code = need(input.code,'Kode barang/jasa').toUpperCase();
  const description = need(input.description,'Deskripsi');
  const group = input.group || priceGroups[0];
  requireThat(priceGroups.includes(group), 'Pilih kelompok katalog yang tersedia.');
  const quantityUnit = need(input.quantityUnit ?? 'kali','Satuan');
  const quota = isPackage({group}) ? Number(input.quota) : null;
  requireThat(quota===null || (Number.isInteger(quota) && quota>0 && quota<=31),'Kuota paket harus 1–31 kali.');
  const parseRate = (value,label) => {
    const n = parseMoney(value);
    requireThat(Number.isSafeInteger(n) && n>=0 && n<=9e10, label+' wajib diisi dengan Rupiah bulat.');
    return n;
  };
  const ratesByType = input.byType ? Object.fromEntries(priceBands.map(band=>[
    band,parseRate(input['rate'+band],'Tarif tipe '+priceBandLabels[band]),
  ])) : null;
  const price = ratesByType ? null : parseRate(input.price,'Harga satuan');
  const previous = previousCode ? db.items.find(x=>x.code===previousCode) : null;
  requireThat(!previousCode || previous, 'Barang/jasa tidak ditemukan.');
  requireThat(!db.items.some(x=>x.code===code && x!==previous),'Kode barang/jasa sudah dipakai.');
  const item = {code,description,price,ratesByType,group,quota,quantityUnit,active:input.active!==false};
  if (previous) return Object.assign(previous,item);
  db.items.unshift(item);
  return item;
}

// Lines on resident requests are billed to the unit unless marked otherwise; internal work is not.
export const isBillable = (order,line) => line.billable ?? order.type === 'EX';

export function addLine(db,id,{code,qty,note,billable}) {
  const order = activeWO(db,id);
  requireThat(order.type==='EX'||!billable,'WO internal tidak dapat ditagihkan ke penghuni. Buat WO dari laporan penghuni.');
  const item = db.items.find(x=>x.code===code && x.active!==false && !isPackage(x));
  requireThat(item,'Pilih barang atau jasa aktif dari Katalog Barang & Jasa.');
  requireThat(!isBonItem(item)&&!isParking(item),'Gunakan Bon layanan untuk HK atau TR, dan Layanan Tambahan untuk parkir.');
  const price = itemRate(item,findUnit(db,order.lot));
  requireThat(Number.isSafeInteger(price),'Tarif untuk tipe unit ini belum tersedia.');
  const n = Number(qty);
  requireThat(Number.isFinite(n) && n>0 && n<=1000 && (item.quantityUnit==='kg' ? Math.abs(n*100-Math.round(n*100))<1e-8 : Number.isInteger(n)), 'Jumlah tidak valid untuk satuan katalog.');
  const {description,quantityUnit}=item;
  const line = {code,description,quantityUnit,price,total:Math.round(n*price),id:nextId(order.lines,'L',1),qty:n,note:clean(note),
    billable:billable ?? order.type === 'EX',removed:false};
  order.lines.push(line);
  return line;
}
export function removeLine(db,id,lineId,{reason,by}={}) {
  const order = activeWO(db,id);
  const line = findById(order.lines,lineId);
  requireThat(!line.removed,'Item ini sudah dibatalkan.');
  return Object.assign(line,{removed:true,removedReason:need(reason,'Alasan pembatalan'),
    removedBy:need(by,'Nama petugas'),removedAt:new Date().toISOString()});
}
export function addReply(db,id,input) {
  const order = activeWO(db,id);
  requireThat(order.requestId, 'Balas Request hanya tersedia untuk WO yang memiliki nomor pengaduan.');
  const reply = {
    text:need(input.text,'Teks balasan'), attachment:input.attachment || null,
    by:need(input.by,'Pengirim'), date:needDate(input.date,'Tanggal balasan'),
  };
  order.replies.push(reply);
  return reply;
}

export function closeWO(db,id,input,role) {
  const order = activeWO(db,id);
  requireOwner(order,role);
  const startDate = needDate(input.startDate,'Tanggal mulai pekerjaan');
  const closeDate = needDate(input.closeDate,'Tanggal penutupan');
  if(order.type==='EX'&&order.lines.some(l=>!l.removed&&isBillable(order,l)))assertOpen(db,dateKey(closeDate));
  const startTime = clean(input.startTime);
  const closeTime = clean(input.closeTime);
  requireThat(validTime(startTime) && validTime(closeTime), 'Jam mulai dan tutup harus dalam format jj:mm.');
  requireThat(dateKey(startDate) >= dateKey(order.date), 'Tanggal mulai tidak boleh sebelum tanggal WO.');
  requireThat(stamp(closeDate,closeTime) >= stamp(startDate,startTime), 'Waktu tutup tidak boleh sebelum waktu mulai.');
  const closing = {
    startDate,startTime,closeDate,closeTime,by:need(input.by,'Petugas penutupan'),
    action:need(input.action,'Tindakan'),photo:input.photo || null,beforePhoto:input.beforePhoto || null,
    signedAt:input.signed ? new Date().toISOString() : null,
  };
  const request = order.type==='EX' ? findById(db.requests,order.requestId) : null;
  if(request){
    requireThat(request.woId===order.id&&request.status===statuses[2]&&request.lot===order.lot,'Tautan WO dan laporan tidak sesuai.');
    if(role!=='master')requireRouting(order.dept,request.category,order.category);
    requireThat(closing.signedAt,'Tandatangani penyelesaian pekerjaan.');
    requireThat(clean(closing.beforePhoto?.name)&&clean(closing.photo?.name),'Lengkapi foto sebelum dan sesudah untuk WO penghuni.');
    const previous=request.reviews?.at(-1)?.closing;
    if(previous)requireThat(stamp(closeDate,closeTime)>=stamp(previous.closeDate,previous.closeTime),
      'Waktu penyelesaian ulang tidak boleh mendahului penyelesaian sebelumnya.');
    order.awaitingConfirmation=true;
    request.status=statuses[4];
  }
  Object.assign(order,{status:'Selesai',closing});
  return order;
}

// A technical closure never implies acceptance by the resident. Existing closed
// records lack awaitingConfirmation, so upgrading cannot reopen past invoices.
export function reviewWO(db,requestId,input,actor,role) {
  requireThat(role==='cs'||role==='master','Hanya TR/CS atau Master yang dapat mencatat konfirmasi penghuni.');
  const request=findById(db.requests,requestId);
  const order=findById(db.orders,request.woId);
  requireThat(request.status===statuses[4]&&!request.closedDate&&order.type==='EX'&&order.requestId===request.id&&
    order.lot===request.lot&&order.status==='Selesai'&&order.closing&&order.awaitingConfirmation===true,
    'Laporan tidak sedang menunggu konfirmasi penghuni.');
  requireThat(!db.invoices?.some(i=>!i.voided&&i.charges?.some(c=>c.reference===order.id||c.id?.startsWith(order.id+'-'))),
    'WO sudah ditagih. Periksa tagihan bersama Finance sebelum melanjutkan.');
  const {decision}=input;
  requireThat(decision!=='confirm'||!request.escalated,'Tunggu arahan GM sebelum menutup laporan.');
  requireThat(['confirm','reopen'].includes(decision),'Pilih hasil konfirmasi penghuni.');
  const now=new Date(), at=now.toISOString();
  const entry={
    decision, contact:need(input.contact,'Nama penghuni yang dihubungi'), via:needChannel(input.via),
    note:need(input.note,decision==='confirm'?'Catatan konfirmasi':'Alasan buka ulang'),
    actor:need(actor,'Petugas TR/CS'), role, at, woId:order.id,
  };
  if(decision==='reopen'){
    // Preserve every failed attempt without introducing another WO or billable line.
    entry.closing=order.closing;
    entry.staff=[...order.staff];
    entry.department=order.dept;
    entry.lines=order.lines.map(line=>({...line}));
    Object.assign(order,{status:'Pending',closing:null});
    request.status=statuses[2];
  }else{
    Object.assign(request,{status:statuses[3],closedBy:entry.actor,closedDate:dateJakarta(now)});
  }
  order.awaitingConfirmation=false;
  (request.reviews??=[]).push(entry);
  (db.audit??=[]).push({event:decision==='confirm'?'konfirmasi penghuni':'buka ulang WO',
    entity:order.id, actor:entry.actor, at, reason:entry.note});
  return request;
}

// The four sample units predate the Queen/Prince inventory and need a type for per-type catalogue prices.
export const legacyUnitTypes = {'A-0101':'A','A-0202':'A','B-0704':'B1','B-0803':'B2'};

export function seed(now = new Date()) {
  const today = dateJakarta(now);
  const db = {
    requests:[], orders:[], items:[],
    units:[
      {lot:'A-0101',name:'QA Owner',str:true},
      {lot:'A-0202',name:'QA Owner B',str:true},
      {lot:'B-0704',name:'QA Owner C',str:true},
      {lot:'B-0803',name:'QA Owner D',str:false},
    ].map(unit => ({...unit,type:legacyUnitTypes[unit.lot]})),
  };
  [
    {code:'BRG-001',description:'Lampu LED 9 W',price:45000},
    {code:'BRG-002',description:'Seal sambungan pipa',price:32500},
    {code:'JS-001',description:'Pemeriksaan pendingin udara',price:125000},
    {code:'JS-002',description:'Servis pompa',price:1250000},
  ].reverse().forEach((item)=>saveItem(db,item));
  const make = (days,lot,category,description,reporter='Pemilik',via='WhatsApp') => addRequest(db,{
    date:addDays(today,days),lot,name:reporter === 'Pemilik' ? findUnit(db,lot).name : 'QA Tenant',
    reporter,category,via,description,
  });
  const closed = make(-12,'A-0202','Elektrikal','Lampu ruang keluarga tidak menyala.');
  verifyRequest(db,closed.id,{date:closed.date,by:'QA CS 1'});
  routeRequest(db,closed.id,'Engineering');
  const finished = createWO(db,closed.id,{date:closed.date,subCategory:'Pencahayaan'});
  assignStaff(db,finished.id,['QA Teknik 1']);
  addLine(db,finished.id,{code:'BRG-001',qty:2,note:'Lampu ruang keluarga'});
  closeWO(db,finished.id,{
    startDate:addDays(today,-11),startTime:'13:00',closeDate:addDays(today,-11),closeTime:'14:00',
    by:'QA Teknik 1',action:'Mengganti lampu dan menguji sakelar.',signed:true,
    beforePhoto:{name:'Simulasi sebelum perbaikan'},photo:{name:'Simulasi setelah perbaikan'},
  },'eng');
  reviewWO(db,closed.id,{decision:'confirm',contact:closed.name,via:'Phone',note:'Lampu berfungsi kembali.'},'QA CS 1','cs');

  const ongoing = make(-6,'B-0704','Mekanikal','Pendingin udara menetes saat menyala.','Penyewa','Phone');
  verifyRequest(db,ongoing.id,{date:ongoing.date,by:'QA CS 1'});
  routeRequest(db,ongoing.id,'Engineering');
  const pending = createWO(db,ongoing.id,{date:ongoing.date,subCategory:'Pendingin udara'});
  assignStaff(db,pending.id,['QA Teknik 2']);
  addLine(db,pending.id,{code:'JS-001',qty:1,note:'Periksa selang pembuangan.'});

  const checking = make(-2,'A-0202','Layanan Penghuni','Akses pengenalan wajah perlu diverifikasi.','Pemilik','Visit');
  verifyRequest(db,checking.id,{date:checking.date,by:'QA CS 2'});
  make(-1,'A-0101','Plumbing','Keran wastafel bocor.');
  addWO(db,{
    date:addDays(today,-34),lot:'B-0704',description:'Pemeriksaan pompa terjadwal.',
    requestBy:'QA Teknik 1',via:'In Person Recording',category:'Mekanikal',subCategory:'Pompa',
  },'eng');
  return db;
}
