import {dateJakarta,dateKey,statuses,beforeHandover} from './domain.mjs';
import {outstanding} from './operations.mjs';
import {visibleCase,correctionPending,needsRecheck} from './cases.mjs';

const kinds={
  technical:'Masalah teknis',service:'Layanan penghuni',cleaning:'Kebersihan',
  dispute:'Keberatan tagihan',billing:'Pertanyaan tagihan',collection:'Tindak lanjut tunggakan',other:'Lainnya',
};
export const caseLabel=r=>Object.hasOwn(kinds,r.kind)?kinds[r.kind]:r.category||'Permintaan penghuni';
const coordinator=role=>role==='cs'||role==='master';
const referral=r=>r.id.startsWith('CR');
const department=r=>referral(r)?'Developer/CR':r.dept==='CS'?'TR / CS':r.dept||'TR / CS';
const linked=(db,r)=>r.woId&&db.orders.find(w=>w.id===r.woId&&w.requestId===r.id);
const pic=(r,w)=>w?.staff?.join(', ')||(r.pic&&r.pic!=='Tim '+r.dept?r.pic:'')||r.resolution?.contact||r.pic||'';
const due=(r,w)=>r.due||w?.estimated||'';
export const casePic=(db,r)=>pic(r,linked(db,r));
export const caseDue=(db,r)=>due(r,linked(db,r));

// One pass over the ledger for the active cases that depend on current balances.
function linkedBills(db,role,requests) {
  const invoices=new Map();
  const wanted=new Set(requests.filter(r=>r.invoiceId&&visibleCase(r,role)&&
    (r.status===statuses[4]||role==='fin'&&r.kind==='collection'&&r.status===statuses[2])).map(r=>r.invoiceId));
  if(wanted.size)for(const i of db.invoices||[]){
    if(wanted.delete(i.id))invoices.set(i.id,i);
    if(!wanted.size)break;
  }
  return invoices;
}

function next(r,role,w,unit,pending,bill) {
  if(r.status===statuses[3])return 'Selesai';
  if(r.escalated)return role==='master'?'Beri arahan GM':'Menunggu arahan GM';
  if(pending)return 'Menunggu persetujuan koreksi';
  if(needsRecheck(r,bill))return 'Minta pemeriksaan ulang Finance';
  if(r.status===statuses[4])return coordinator(role)?'Konfirmasi ke penghuni':'Menunggu konfirmasi TR';
  if(referral(r))return r.resolution?'Minta hasil dari Developer/CR':'Cek penerimaan rujukan';
  if(r.woId){
    if(!w)return 'Periksa nomor WO';
    if(role!=='master'&&!(role==='eng'&&r.dept==='Engineering')&&!(role==='cs'&&r.dept==='CS'))return 'Pantau pekerjaan';
    return w.staff?.length?'Catat hasil pekerjaan':'Tugaskan petugas';
  }
  if(r.direct){
    if(r.kind==='collection'&&bill?.lot===r.lot&&outstanding(bill)>0)return 'Pantau pelunasan';
    if(r.dept==='Finance')return role==='fin'||role==='master'?'Catat hasil pemeriksaan':'Minta jawaban Finance';
    if(r.dept==='Housekeeping')return role==='hk'||role==='master'?'Catat hasil pekerjaan':'Pantau pekerjaan';
    return r.dept==='CS'?'Catat hasil layanan':'Minta hasil dari '+department(r);
  }
  if(unit&&beforeHandover(unit,r.date))return 'Rujuk ke Developer/CR';
  if(r.dept)return 'Buat perintah kerja';
  return r.verifiedDate?'Pilih departemen':'Verifikasi laporan';
}
export const caseStep=(db,r,role)=>next(r,role,linked(db,r),db.units.find(u=>u.lot===r.lot),correctionPending(db,r),linkedBills(db,role,[r]).get(r.invoiceId));

const filters={
  active:'Aktif', late:'Lewat batas', confirm:'Konfirmasi penghuni', gm:'Menunggu GM', done:'Selesai',
};
const guide={
  cs:'Catat kebutuhan penghuni, pantau hasilnya, lalu konfirmasi ke penghuni.',
  master:'Buka “Menunggu GM” untuk memberi arahan. Koreksi keuangan tetap melalui Persetujuan GM.',
  eng:'Buka permintaan untuk melihat perintah kerja dan mencatat hasilnya.',
  fin:'Periksa tagihan dan kirim hasilnya ke TR untuk dikonfirmasi ke penghuni.',
  hk:'Catat hasil pekerjaan agar TR bisa menghubungi penghuni.',
};
const newButton=role=>coordinator(role)?'<button type="button" class="primary" data-case-new>Catat permintaan</button>':'';
const normalize=text=>String(text).toLowerCase().replace(/[\s._'’′-]+/g,'');

// The home counts, filter counts and paged results share the same visible population.
function groups(db,role,query='') {
  const orders=new Map(db.orders.map(w=>[w.id,w]));
  const units=new Map(db.units.map(u=>[u.lot,u]));
  const today=dateKey(dateJakarta()), term=normalize(query);
  const lists={active:[],late:[],confirm:[],gm:[],done:[]};
  const requests=db.requests.filter(r=>!r.referredTo).concat(db.referrals||[]);
  const invoices=linkedBills(db,role,requests);
  const waiting={approvals:(db.approvals||[]).filter(a=>a.status==='Menunggu')};
  for(const r of requests){
    if(!visibleCase(r,role))continue;
    const order=orders.get(r.woId), w=order?.requestId===r.id?order:null;
    const target=due(r,w), person=pic(r,w), dept=department(r);
    const pending=correctionPending(waiting,r);
    const step=next(r,role,w,units.get(r.lot),pending,invoices.get(r.invoiceId)), label=caseLabel(r);
    if(term&&![r.lot,r.id,r.sourceId,r.name,r.description,r.category,r.invoiceId,r.woId,person,dept,r.coordinator,label,r.status,step]
      .some(value=>value&&normalize(value).includes(term)))continue;
    const done=r.status===statuses[3], date=dateKey(target), late=!done&&!!date&&date<today;
    const item={r,target,person,dept,step,label,done,late,today:date===today,date:done?dateKey(r.closedDate):date};
    if(done){lists.done.push(item);continue;}
    lists.active.push(item);
    if(late)lists.late.push(item);
    if(r.escalated)lists.gm.push(item);
    else if(!pending&&r.status===statuses[4]&&!needsRecheck(r,invoices.get(r.invoiceId)))lists.confirm.push(item);
  }
  return lists;
}

function buttons(lists,role,current) {
  const home=!current;
  const keys=role==='master'?['gm','active','late','confirm']:['active','late','confirm','gm'];
  if(!home)keys.push('done');
  return '<div class="case-filters" role="group" aria-label="Status permintaan">'+keys.map(key=>{
    const count=lists[key].length;
    const title=home&&key==='active'?'Buka antrean aktif':key==='confirm'&&!coordinator(role)?'Menunggu TR':filters[key];
    const state=home?'':' aria-pressed="'+(key===current)+'"';
    const urgent=count&&(key==='late'||(key==='gm'&&role==='master'));
    return '<button type="button" data-case-filter="'+key+'"'+state+(urgent?' class="case-alert"':'')+'>'+
      title+' <strong>'+count+'</strong></button>';
  }).join('')+'</div>';
}

export function caseHome(db,role,E) {
  return '<section class="case-home"><div class="case-heading"><div><h2>Permintaan penghuni</h2><p>'+
    E(guide[role])+'</p></div>'+newButton(role)+'</div>'+buttons(groups(db,role),role)+'</section>';
}

export function caseList(db,role,E,state={}) {
  return '<section class="panel case-list"><div class="case-heading"><div><h1>Permintaan penghuni</h1><p>'+
    E(guide[role])+'</p></div>'+newButton(role)+'</div>'+
    '<label class="case-search">Cari permintaan<input id="case-search" type="search" autocomplete="off" placeholder="Unit, nama, masalah, atau nomor tagihan" value="'+E(state.query)+'"></label>'+
    '<div id="case-results">'+caseResults(db,role,E,state)+'</div></section>';
}

function row({r,dept,person,step,target,label,late,today,done},E) {
  const deadline=done?r.closedDate:target;
  const dateLabel=done?'Selesai':late?'Lewat batas':today?'Hari ini':'Batas waktu';
  const ref=r.invoiceId||r.woId;
  return '<li><button type="button" class="case-row" data-case-id="'+E(r.id)+'">'+
    '<span class="case-unit"><strong>'+E(r.lot)+'</strong><small>'+E(r.id)+'</small></span>'+
    '<span class="case-topic"><strong>'+E(label)+'</strong><span>'+E(r.description||r.category)+'</span>'+
    '<small>'+E(r.name)+(ref?' · '+E(ref):'')+'</small></span>'+
    '<span class="case-owner"><strong>'+E(dept)+'</strong>'+(person===dept?'':'<small>'+E(person||'Belum ada petugas')+'</small>')+'</span>'+
    '<span class="case-date'+(late?' case-overdue':'')+'"><small>'+dateLabel+'</small><strong>'+E(deadline||'Belum diatur')+'</strong></span>'+
    '<span class="case-step"><span>'+E(step)+'</span><strong>Buka</strong></span>'+
    '</button></li>';
}

const pageSize=12;
function priority(a,b,role) {
  if(a.done)return b.date.localeCompare(a.date)||b.r.id.localeCompare(a.r.id);
  if(role==='master'&&!!a.r.escalated!==!!b.r.escalated)return a.r.escalated?-1:1;
  return (a.date||'9999').localeCompare(b.date||'9999')||b.r.id.localeCompare(a.r.id);
}

export function caseResults(db,role,E,{filter='active',query='',page=1}={}) {
  const lists=groups(db,role,query);
  if(!Object.hasOwn(lists,filter))filter='active';
  const items=lists[filter].sort((a,b)=>priority(a,b,role));
  const head=buttons(lists,role,filter);
  if(!items.length){
    const message=query.trim()?'Tidak ada hasil di daftar ini. Coba kata lain atau pilih status lain.':
      filter==='active'?'Belum ada permintaan aktif.':'Tidak ada permintaan dengan status ini.';
    return head+'<p class="empty" role="status">'+message+'</p>';
  }
  const pages=Math.ceil(items.length/pageSize), number=Math.max(1,Math.min(pages,Math.trunc(page)||1));
  const first=(number-1)*pageSize, shown=items.slice(first,first+pageSize);
  const jump=(step,text)=>'<button type="button" data-case-page="'+(number+step)+'"'+
    (number+step<1||number+step>pages?' disabled':'')+'>'+text+'</button>';
  return head+'<div class="case-pages"><span role="status">'+(first+1)+'–'+(first+shown.length)+' dari '+items.length+' permintaan</span>'+
    (pages>1?jump(-1,'Sebelumnya')+jump(1,'Berikutnya'):'')+'</div>'+
    '<ul class="case-rows">'+shown.map(item=>row(item,E)).join('')+'</ul>';
}
