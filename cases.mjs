// Coordination history is part of the original resident report, never a second ledger or WO.
import {
  addRequest, beforeHandover, categories, channels, createWO, dateJakarta, dateKey,
  requestRow, routeRequest, statuses, verifyRequest
} from './domain.mjs';
import {lotOf, outstanding} from './operations.mjs';

const routes={
  technical:'Engineering', service:'CS', cleaning:'Housekeeping',
  billing:'Finance', dispute:'Finance', collection:'Finance'
};
const serviceDepts=['CS','Housekeeping','Security','Management'];
const isTR=role=>role==='cs'||role==='master';
const referral=r=>r.id.startsWith('CR');
const desk=r=>referral(r)?'Developer/CR':r.dept;
const text=v=>String(v??'').trim();
function need(value,label){
  const result=text(value);
  if(!result)throw Error(label+' wajib diisi.');
  return result;
}
function deadline(value,date){
  const due=text(value);
  if(!dateKey(due)||dateKey(due)<dateKey(date))throw Error('Isi batas waktu yang sah, mulai tanggal laporan.');
  return due;
}
function log(db,r,event){
  const at=new Date().toISOString();
  (r.events??=[]).push({...event,at,dept:desk(r),pic:r.pic,due:r.due});
  (db.audit??=[]).push({event:'laporan '+event.action,entity:r.id,at,actor:event.actor,role:event.role,reason:event.note});
}

export function eligibleInvoices(db,lot,kind){
  let unit;
  try{unit=lotOf(db,lot);}catch{return [];}
  return (db.invoices||[]).filter(i=>i.lot===unit.lot&&!i.voided&&(kind!=='collection'||outstanding(i)>0));
}

export function createCase(db,input,actor,role){
  if(!isTR(role))throw Error('Hanya TR/CS atau Master yang dapat mencatat laporan.');
  actor=need(actor,'Petugas TR/CS');
  const kind=text(input.kind);
  if(kind!=='other'&&!Object.hasOwn(routes,kind))throw Error('Pilih jenis laporan.');
  const dept=kind==='other'?text(input.dept):routes[kind];
  if(kind==='other'&&![...serviceDepts,'Finance'].includes(dept))throw Error('Pilih bagian yang menangani.');
  const date=text(input.date??dateJakarta()),due=deadline(input.due,date);
  if(!dateKey(date)||dateKey(date)>dateKey(dateJakarta()))throw Error('Periksa tanggal laporan. Tanggal tidak boleh di masa depan.');
  const category=kind==='technical'?text(input.category)||'Mekanikal':kind==='cleaning'?'Kebersihan':'Layanan Penghuni';
  if(kind==='technical'&&!categories.some(c=>c.name===category&&c.dept==='Engineering'))throw Error('Pilih jenis pekerjaan Engineering.');
  const data={...input,date,category,description:need(input.description,'Uraian laporan')};
  const unit=lotOf(db,input.lot), invoiceId=text(input.invoiceId);
  if(kind==='collection'&&db.requests.some(r=>r.kind==='collection'&&r.invoiceId===invoiceId&&!r.closedDate))throw Error('Tindak lanjut sudah aktif. Cari nomor invoice di Permintaan penghuni.');
  if(dept==='Finance'){
    if(!invoiceId&&(['dispute','collection'].includes(kind)||beforeHandover(unit,date)))
      throw Error('Pilih invoice unit ini. Untuk unit sebelum STR, Finance memerlukan nomor invoice.');
    if(invoiceId&&!eligibleInvoices(db,unit.lot,kind).some(i=>i.id===invoiceId))
      throw Error('Pilih invoice yang berlaku untuk unit ini. Penagihan hanya untuk invoice bersaldo.');
  }else if(invoiceId)throw Error('Nomor invoice hanya untuk laporan Finance.');

  // Stage the intake and linked work order together, so a failed WO cannot leave an orphan case.
  const stage={...db,requests:[...db.requests],orders:[...db.orders],referrals:[...db.referrals||[]]};
  const r=dept==='Finance'?requestRow(stage,data):addRequest(stage,data,actor);
  if(dept==='Finance')stage.requests.unshift(r);
  const cr=referral(r);
  if(cr)r.dept='Developer/CR';
  else if(kind==='technical'){
    verifyRequest(stage,r.id,{date,by:actor});
    routeRequest(stage,r.id,dept);
    createWO(stage,r.id,{date,estimated:due,subCategory:input.subCategory});
  }else{
    Object.assign(r,{dept,direct:true,status:statuses[2],verifiedBy:actor,verifiedDate:date});
  }
  Object.assign(r,{kind,pic:text(input.pic)||'Tim '+r.dept,due,invoiceId,coordinator:actor,escalated:false});
  if(cr)(db.referrals??=[]).unshift(r);
  else db.requests.unshift(r);
  if(r.woId)db.orders.unshift(stage.orders[0]);
  log(db,r,{action:'create',actor,role,note:r.description});
  return r;
}

export function visibleCase(r,role){
  if(!r||r.referredTo)return false;
  return isTR(role)||(role==='fin'&&desk(r)==='Finance')||
    (role==='hk'&&desk(r)==='Housekeeping')||(role==='eng'&&desk(r)==='Engineering');
}
export function allowsCase(r,action,role){
  if(!visibleCase(r,role)||r.closedDate||r.status===statuses[3])return false;
  const waiting=r.status===statuses[4], direct=(r.direct||referral(r))&&!r.woId;
  switch(action){
    case 'note':return true;
    case 'assign':return isTR(role);
    case 'escalate':return isTR(role)&&!r.escalated;
    case 'decide':return role==='master'&&!!r.escalated;
    case 'resolve':
      if(!direct||waiting)return false;
      if(referral(r))return !!r.resolution&&isTR(role);
      return r.status===statuses[2]&&(role==='master'||(role==='fin'&&r.dept==='Finance')||
        (role==='hk'&&r.dept==='Housekeeping')||(role==='cs'&&['CS','Security','Management'].includes(r.dept)));
    case 'recheck':return direct&&waiting&&r.dept==='Finance'&&!!r.invoiceId&&(isTR(role)||role==='fin');
    case 'confirm':return direct&&waiting&&isTR(role)&&!r.escalated;
    case 'reopen':return direct&&waiting&&isTR(role);
    default:return false;
  }
}

// GM guidance is independent from the approval of a proposed ledger correction.
export const correctionPending=(db,r)=>!!r.invoiceId&&(db.approvals||[]).some(a=>
  a.status==='Menunggu'&&a.locks?.includes('invoice:'+r.invoiceId));

const snapshot=i=>JSON.stringify([i.id,i.total,i.paid,i.credited||0,!!i.voided]);
export function needsRecheck(r,invoice){
  return !!r.invoiceId&&r.status===statuses[4]&&(!invoice||invoice.lot!==r.lot||
    r.events?.findLast(e=>e.action==='resolve')?.invoiceState!==snapshot(invoice));
}
function invoiceState(db,r){
  const i=db.invoices.find(i=>i.id===r.invoiceId&&i.lot===r.lot);
  if(!i)throw Error('Invoice tidak ditemukan pada unit ini. Periksa bersama Finance.');
  if(correctionPending(db,r))throw Error('Tunggu keputusan GM atas koreksi invoice terlebih dahulu.');
  if(r.kind==='collection'&&outstanding(i)>0)throw Error('Masih ada sisa tagihan. Catat tindak lanjut sampai saldo selesai.');
  return snapshot(i);
}

export function updateCase(db,id,action,input,actor,role){
  const r=db.requests.find(x=>x.id===id)||db.referrals?.find(x=>x.id===id);
  if(!allowsCase(r,action,role))throw Error('Tindakan tidak tersedia untuk peran atau status laporan ini.');
  const event={action,note:need(input.note,'Catatan'),actor:need(actor,'Petugas'),role};
  if(['confirm','reopen'].includes(action)||(action==='note'&&(input.contact||input.via))){
    event.contact=need(input.contact,'Nama penghuni yang dihubungi');
    if(!channels.includes(input.via))throw Error('Pilih cara menghubungi penghuni.');
    event.via=input.via;
  }
  const changes={};
  if(action==='assign'){
    const dept=text(input.dept)||desk(r);
    if(dept!==desk(r)){
      if(!r.direct||r.woId||referral(r)||r.status!==statuses[2]||
        !serviceDepts.includes(r.dept)||!serviceDepts.includes(dept))
        throw Error('Bagian tidak dapat diubah untuk laporan ini.');
      changes.dept=dept;
    }
    changes.pic=need(input.pic,'Penanggung jawab');
    changes.due=deadline(input.due,r.date);
  }
  if(action==='recheck'){
    if(!needsRecheck(r,db.invoices.find(i=>i.id===r.invoiceId)))throw Error('Tagihan belum berubah.');
    changes.status=statuses[2];
  }
  if(action==='escalate')changes.escalated=true;
  if(action==='decide')changes.escalated=false;
  if(action==='resolve'){
    if(r.invoiceId)event.invoiceState=invoiceState(db,r);
    changes.status=statuses[4];
  }
  if(action==='reopen')changes.status=referral(r)?'Diterima Developer/CR':statuses[2];
  if(action==='confirm'){
    const result=r.events?.findLast(e=>e.action==='resolve');
    if(!result)throw Error('Belum ada hasil penanganan.');
    if(r.invoiceId&&invoiceState(db,r)!==result.invoiceState)
      throw Error('Tagihan sudah berubah. Buka kembali laporan agar Finance memeriksa ulang.');
    Object.assign(changes,{status:statuses[3],closedBy:event.actor,closedDate:dateJakarta()});
  }
  Object.assign(r,changes);
  log(db,r,event);
  return r;
}
