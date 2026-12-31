import {dateJakarta,dateKey,dateTimeLabel,money,statuses} from './domain.mjs';
import {activePerson,earlierServices,chargeRows,coversComponent,currentPeriod,dateLabel,documentLabel,invoiceStatus,lotOf,normalizeCode,outstanding,periodLabel,rateFor,statusLabel,unitSearch} from './operations.mjs';
import {can} from './permissions.mjs';
import {visibleCase} from './cases.mjs';
import {caseDue,caseLabel,casePic,caseStep} from './case-list.mjs';
import {invoiceNumber} from './invoice-print.mjs';
import {outcomes} from './collections.mjs';

const access=role=>role==='cs'||role==='master';
const dateOf=db=>db.practice?.normal?.day||db.practice?.building?.day||dateKey(dateJakarta());
const names=p=>[p.name,...p.household||[],...(p.members||[]).map(m=>m.name)];
const join=parts=>parts.filter(Boolean).join(' · ');
const stamp=iso=>iso&&Number.isFinite(Date.parse(iso))?dateTimeLabel(iso):'';

// An expired tenant or their family must not show up as the current resident.
function findUnits(db,query){
  const q=normalizeCode(query);
  if(!q)return [];
  const people=new Map(), day=dateOf(db);
  for(const person of db.people){
    if(!activePerson(person,day))continue;
    const match=names(person).find(name=>normalizeCode(name).includes(q));
    if(match&&!people.has(person.lot))people.set(person.lot,match);
  }
  const result=[];
  for(const u of db.units){
    const exact=normalizeCode(u.lot)===q;
    const resident=people.get(u.lot);
    if(exact||resident||normalizeCode(u.name).includes(q)||unitSearch(u,query)){
      result.push({u,match:resident||u.name,rank:exact?0:resident?1:2});
    }
  }
  return result.sort((a,b)=>a.rank-b.rank);
}
export const unitMatches=(db,query)=>findUnits(db,query).map(x=>x.u);
export function unitResults(db,query,role,E){
  if(!access(role)||!normalizeCode(query))return '';
  const results=findUnits(db,query);
  if(!results.length)return '<p>Unit atau nama tidak ditemukan. Periksa nomor unit atau nama terdaftar.</p>';
  return results.slice(0,12).map(({u,match})=>'<button type="button" data-unit-open="'+E(u.lot)+'">'+
    E(join([u.lot,match]))+'</button>').join('')+
    (results.length>12?'<p>Menampilkan 12 dari '+results.length+' unit. Perjelas pencarian.</p>':'');
}

export function unitHome(db,role,E,inProfile=false){
  if(!access(role))return '';
  const practice=db.practice?.normal?.lot;
  return '<section class="unit-picker"><div class="unit-find-row"><button type="button" data-unit-back>'+(inProfile?'← Kembali ke daftar':'Daftar unit')+'</button><label for="unit-find">Ringkasan unit</label>'+
    '<input type="search" id="unit-find" placeholder="Nomor unit atau nama terdaftar" autocomplete="off" aria-controls="unit-results">'+
    '<button type="button" class="primary" data-unit-search>Buka unit</button>'+
    (practice?'<button type="button" data-unit-open="'+E(practice)+'">Latihan · '+E(practice)+'</button>':'')+
    '</div><div id="unit-results" aria-live="polite"></div></section>';
}

function history(title,rows){
  return rows.length?'<details class="unit-archive"><summary>'+title+' ('+rows.length+')</summary>'+rows.join('')+'</details>':'';
}
const empty=content=>'<p class="unit-empty">'+content+'</p>';

// Use the same rules when resolving a button click against the latest record.
export function unitPersonActions(db,lot,role,person=null){
  if(!access(role)||!db.units.some(u=>u.lot===lot))return [];
  const actions=[];
  if(!person){
    const owner=db.people.some(p=>p.lot===lot&&p.kind==='Pemilik'&&!p.inactive);
    if(!owner)actions.push(['owner-add',db.units.find(u=>u.lot===lot).name?'Lengkapi profil pemilik':'Tambah pemilik']);
    actions.push(['person-add','Tambah penghuni'],['renter-add','Tambah penyewa']);
  }else{
    if(!person.id||person.lot!==lot)return [];
    actions.push(['person-details','Lihat profil']);
    if(!person.inactive){
      actions.push(['person-edit','Ubah profil']);
      if(activePerson(person,dateOf(db))){
        actions.push(['member-add','Tambah keluarga']);
        if(person.kind!=='Pemilik')actions.push(['person-end','Catat keluar']);
      }
    }
  }
  return actions.filter(([action])=>can(role,action));
}

function residents(db,u,day,role,E){
  const buttons=person=>'<div class="unit-follow">'+unitPersonActions(db,u.lot,role,person).map(([action,label])=>
    '<button type="button" data-unit-person="'+action+'" data-lot="'+E(u.lot)+'" data-person-id="'+E(person?.id||'')+'">'+label+'</button>').join('')+'</div>';
  const active=[],past=[],future=[];
  for(const p of db.people){
    if(p.lot!==u.lot)continue;
    const ended=p.endedAt||p.end;
    const family=[...p.household||[],...(p.members||[]).map(m=>m.name+(m.relation?' ('+m.relation+')':''))];
    const text='<div class="unit-line"><strong>'+E(p.name)+'</strong> · '+E(p.kind)+
      '<small>'+E([dateLabel(p.start),dateLabel(ended)].filter(Boolean).join(' – '))+'</small>'+
      (family.length?'<p>Anggota terdaftar · '+E(family.join(', '))+'</p>':'')+buttons(p)+'</div>';
    if(activePerson(p,day))active.push(text);
    else if(!p.inactive&&p.start>day)future.push(text);
    else past.push(text);
  }
  for(const r of db.ownership||[]){
    if(r.lot===u.lot&&!db.people.some(p=>p.lot===u.lot&&p.kind==='Pemilik'&&p.name===r.name&&p.endedAt===r.end))
      past.push('<div class="unit-line">'+E(join([r.name,'Pemilik',r.end&&'sampai '+dateLabel(r.end)]))+'</div>');
  }
  return '<section class="unit-block"><h2>Nama terdaftar saat ini</h2>'+buttons()+
    (active.join('')||empty('Belum ada profil penghuni aktif.'))+
    history('Akan masuk',future)+history('Riwayat penghuni dan pemilik',past)+'</section>';
}

function work(db,role,day,E){
  const closed=r=>!!r.closedDate||r.status===statuses[3];
  const requests=db.requests.concat(db.referrals).filter(r=>visibleCase(r,role));
  const active=requests.filter(r=>!closed(r));
  const finished=o=>o.closing&&!o.awaitingConfirmation;
  const open=db.orders.filter(o=>!finished(o));
  function report(r){
    const target=caseDue(db,r), due=dateKey(target), overdue=!closed(r)&&due&&due<day;
    const info=join([r.id,r.dept,casePic(db,r),r.woId]);
    const deadline=closed(r)?r.closedDate:target&&((overdue?'Lewat batas ':'Target ')+target);
    return '<button type="button" class="unit-work" data-unit-case="'+E(r.id)+'"><strong>'+
      E(caseLabel(r))+'</strong><span>'+E(r.description)+'</span><small>'+E(info)+'</small>'+
      '<span class="'+(overdue||r.escalated?'unit-warn':'unit-next')+'">'+
      E(join([closed(r)?'Selesai':caseStep(db,r,role),deadline]))+'</span></button>';
  }
  function order(o){
    const step=finished(o)?'Selesai · '+o.closing.closeDate:o.awaitingConfirmation?'Menunggu konfirmasi penghuni':
      join([o.staff?.length?'Dalam proses':'Belum ada petugas',o.estimated&&'Target '+o.estimated]);
    return '<button type="button" class="unit-work" data-unit-wo="'+E(o.id)+'"><strong>'+E(join([o.id,o.dept]))+
      '</strong><span>'+E(o.description||o.category)+'</span><small>'+E(join([o.staff?.join(', '),o.requestId]))+
      '</small><span class="unit-next">'+E(step)+'</span></button>';
  }
  return '<section class="unit-block" id="unit-requests"><h2>Permintaan dan keluhan · '+active.length+' aktif</h2>'+
    (active.map(report).join('')||empty('Tidak ada permintaan aktif.'))+
    history('Permintaan selesai',requests.filter(closed).map(report))+
    '</section><section class="unit-block"><h2>Work order · '+open.length+' aktif</h2>'+
    (open.map(order).join('')||empty('Tidak ada pekerjaan aktif.'))+
    history('Pekerjaan selesai',db.orders.filter(finished).map(order))+'</section>';
}

// Delivery is a staff entry. A print, a payment or an open collection task is never delivery evidence.
function delivery(i){
  const d=i.delivery;
  return d&&stamp(d.at)?join(['Dicatat terkirim',stamp(d.at)+' WIB',d.channel,d.recipient,d.actor]):'Belum ada catatan kirim';
}
function billType(i){
  if(i.kind==='OT')return i.penalties?.length?'Denda susulan':'Layanan';
  const main=i.scope==='ipl'?'IPL/SF':i.scope==='we'?'Air dan listrik':'Bulanan';
  return main+(i.charges?.length?' + layanan':'')+(i.penalties?.length?' + denda':'');
}
function bill(i,links,day,E,lastPayment){
  const balance=outstanding(i), late=balance>0&&i.due&&i.due<day;
  const current=links.filter(r=>!r.closedDate&&r.status!==statuses[3]);
  const past=links.filter(r=>!current.includes(r));
  const follow=r=>{
    const last=r.events?.findLast(e=>e.reminder);
    const promised=r.events?.findLast(e=>e.reminder?.promised)?.reminder.promised;
    const text=last?join([stamp(last.at),last.actor,outcomes[last.reminder.outcome]]):'';
    const promise=promised&&balance>0&&!r.closedDate&&r.status!==statuses[3]?
      (promised<day?'Lewat janji ':'Janji bayar ')+dateLabel(promised):'';
    return '<button type="button" data-unit-case="'+E(r.id)+'">'+
      E(join([caseLabel(r),r.escalated?'Menunggu GM':r.status,text,promise]))+'</button>';
  };
  return '<article class="unit-invoice"><div class="unit-bill-top"><strong>'+E(join([periodLabel(i.period),billType(i)]))+
    '</strong><span class="'+(late?'unit-warn':'unit-next')+'">'+E(invoiceStatus(i))+'</span></div>'+
    '<p>'+E(join([invoiceNumber(i),i.recipient,i.party]))+'</p>'+
    '<p>'+E(join(['Tagihan '+money(i.total),balance>0&&'Sisa '+money(balance),
      balance>0&&i.due&&(late?'Lewat jatuh tempo ':'Jatuh tempo ')+dateLabel(i.due)]))+'</p>'+
    (lastPayment&&i.paid&&!i.voided?'<p>Pembayaran terakhir · '+E(dateLabel(lastPayment))+'</p>':'')+
    '<p class="unit-delivery">'+E(delivery(i))+'</p>'+
    '<div class="unit-follow">'+current.map(follow).join('')+
    (!i.voided&&!current.some(r=>r.kind==='billing')&&(!i.delivery||balance>0)?
      '<button type="button" data-unit-intake="'+E(i.lot)+'" data-kind="billing" data-invoice-id="'+E(i.id)+'">Tanya Finance</button>':'')+
    (balance>0&&!current.some(r=>r.kind==='dispute')?
      '<button type="button" data-unit-intake="'+E(i.lot)+'" data-kind="dispute" data-invoice-id="'+E(i.id)+'">Catat keberatan</button>':'')+
    '</div>'+history('Riwayat tindak lanjut',past.map(follow))+'</article>';
}
function billing(db,lot,period,day,E){
  const byInvoice=new Map();
  for(const r of db.requests){
    if(!r.invoiceId||r.referredTo)continue;
    if(!byInvoice.has(r.invoiceId))byInvoice.set(r.invoiceId,[]);
    byInvoice.get(r.invoiceId).push(r);
  }
  const all=db.invoices.slice().sort((a,b)=>b.period.localeCompare(a.period));
  const current=all.filter(i=>i.period===period&&!i.voided);
  const other=all.filter(i=>i.period!==period&&outstanding(i)>0);
  const archived=all.filter(i=>i.voided||i.period!==period&&outstanding(i)<=0);
  const active=all.filter(i=>outstanding(i)>0);
  const sum=list=>money(list.reduce((n,i)=>n+outstanding(i),0));
  const due=active.filter(i=>i.due&&i.due<day);
  const draft=db.drafts.some(d=>d.lot===lot&&d.period===period&&!d.postedAt&&!d.voided);
  const missing=['ipl','we'].filter(c=>!current.some(i=>coversComponent(i,c))).map(c=>c==='ipl'?'IPL/SF':'air dan listrik');
  const pending=chargeRows(db,period,lot).filter(c=>c.status==='Belum ditagih');
  const old=earlierServices(db,lot,period,db.units[0].name);
  const unbilled=old.eligible.length+old.review.reduce((n,x)=>n+x.count,0);
  const sent=current.filter(i=>stamp(i.delivery?.at)).length;
  const status=!current.length?(draft?'Masih draf':'Belum terbit'):join([
    missing.length||pending.length||unbilled||draft?'Sebagian terbit':'Terbit',sent+' dari '+current.length+' tercatat dikirim']);
  const paidOn=new Map();
  for(const p of db.payments||[]){
    if(p.lot===lot&&!p.voided&&p.date>(paidOn.get(p.invoice)||''))paidOn.set(p.invoice,p.date);
  }
  const render=i=>bill(i,byInvoice.get(i.id)||[],day,E,paidOn.get(i.id));
  return '<section class="unit-block unit-billing" id="unit-billing"><h2>Tagihan dan tindak lanjut</h2>'+
    '<div class="unit-dues"><div>Sisa semua periode<strong>'+sum(active)+'</strong></div>'+
    '<div'+(due.length?' class="unit-warn"':'')+'>Lewat jatuh tempo<strong>'+sum(due)+'</strong></div></div>'+
    '<h3>Invoice '+E(periodLabel(period))+' · '+status+'</h3>'+
    (current.length&&missing.length?'<p>Belum terbit · '+missing.join(', ')+'</p>':'')+
    (pending.length?'<p>'+pending.length+' layanan belum ditagih</p>':'')+
    (unbilled?'<p>'+unbilled+' layanan periode sebelumnya belum ditagih</p>':'')+
    current.map(render).join('')+(other.length?'<h3>Sisa periode lain</h3>'+other.map(render).join(''):'')+
    history('Invoice lunas atau dibatalkan',archived.map(render))+
    '<p class="unit-empty">Cocokkan nama penanggung sebelum menyampaikan saldo. Finance mencatat pengiriman secara manual.</p></section>';
}

export function unitHandoverActions(unit,count,role){
  if(!access(role))return [];
  const actions=[['handover-view','Rincian STR'],['handover-history','Riwayat perubahan']];
  if(unit.str)actions.push(['print-handover','Cetak STR']);
  else{
    actions.push(['check-handover','Isi checklist']);
    if(count<3)actions.push(['add-invite','Catat undangan']);
    if(count)actions.push(['edit-invite','Ubah undangan']);
  }
  if(count)actions.push(['print-invite','Cetak undangan']);
  return actions.filter(([action])=>can(role,action));
}

function unitDetails(db,unit,role,E,period){
  const rate=rateFor(db,unit.lot,period);
  const h=db.handover?.find(x=>x.lot===unit.lot);
  const count=h?.invitations?.length||0;
  const button=(action,label)=>'<button type="button" data-str-action="'+action+'" data-str-lot="'+E(unit.lot)+'">'+label+'</button>';
  return '<details class="unit-more unit-archive"><summary>Data unit, tarif dan riwayat STR</summary>'+
    '<p>'+E(join([unit.status,unit.gross&&'Luas gross '+unit.gross+' m²',unit.nop&&'NOP '+unit.nop,
      'Sertifikat '+statusLabel(unit.certificate)]))+'</p>'+
    (unit.guaranteeStart?'<p>Jaminan sewa · '+E(join([dateLabel(unit.guaranteeStart),dateLabel(unit.guaranteeEnd)]))+'</p>':'')+
    '<p>'+E(periodLabel(period))+' · IPL '+E(money(rate.ipl))+'/m² · SF '+E(money(rate.sf))+'/m²</p>'+
    '<div class="unit-follow">'+unitHandoverActions(unit,count,role).map(([id,label])=>button(id,label)).join('')+'</div></details>';
}

export function unitProfile(db,lot,role,E,period=currentPeriod(),ratePeriod=period){
  if(!access(role))return '';
  const picker=unitHome(db,role,E,!!lot);
  if(!lot)return '<section class="panel">'+picker+'</section>';
  const unit=lotOf(db,lot), day=dateOf(db);
  const local={...db,units:[unit]};
  for(const table of ['invoices','orders','requests','referrals','people','ownership','contracts','charges','drafts']){
    local[table]=(db[table]||[]).filter(row=>row.lot===unit.lot);
  }
  const address=join([unit.tower,unit.floor&&'Lantai '+unit.floor,unit.type&&'Tipe '+unit.type,unit.area&&unit.area+' m²',
    unit.str?join(['Sudah STR',dateLabel(unit.strDate)]):'Belum STR']);
  return '<section class="panel unit-profile">'+picker+
    '<div class="unit-intro"><div><h1>Unit '+E(unit.lot)+'</h1><p>'+E(address)+'</p>'+
    '<p>Pemilik · <strong>'+E(unit.name||'Belum tercatat')+'</strong></p>'+
    '<p>PPJB '+E(documentLabel(unit,'ppjb'))+' · AJB '+E(documentLabel(unit,'ajb'))+'</p></div>'+
    '<div class="unit-follow"><button type="button" data-str-action="unit-edit" data-str-lot="'+E(unit.lot)+'">Ubah unit</button>'+
    (role==='cs'?'<button type="button" data-bon="new" data-key="'+E(unit.lot)+'">Catat bon</button>':'')+
    '<button type="button" data-str-action="'+(unit.str?'edit-handover':'finish-handover')+'" data-str-lot="'+E(unit.lot)+'">'+(unit.str?'Ubah STR':'Proses STR')+'</button>'+
    '<button type="button" class="primary" data-unit-intake="'+E(unit.lot)+'">Catat permintaan</button></div></div>'+
    unitDetails(db,unit,role,E,ratePeriod)+
    '<div class="unit-jump"><a href="#unit-requests">Permintaan dan WO</a><a href="#unit-billing">Tagihan dan pengiriman</a></div>'+
    '<div class="unit-layout"><div>'+residents(local,unit,day,role,E)+work(local,role,day,E)+'</div>'+
    billing(local,unit.lot,period,day,E)+'</div></section>';
}
