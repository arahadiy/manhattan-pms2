import {handoverButtons} from './handover.mjs';
import {dateKey,dateJakarta,money,statuses} from './domain.mjs';
import {activePerson,dateLabel,periodLabel,handoverChecks,documentLabel,statusLabel} from './operations.mjs';

// Identical predicates for each dashboard total and the list opened by that total.
export function queues(role,today=dateKey(dateJakarta())) {
  const work=r=>role==='eng'?r.dept==='Engineering':role==='cs'?r.dept==='CS':true;
  const unit=r=>!!r.tower;
  const def=(title,screen,match,amount)=>({title,screen,match,amount});
  return {
    inventory:def('Unit Queen & Prince','str',unit),
    owners:def('Unit dengan pemilik','str',r=>unit(r)&&!!r.name),
    handed:def('Unit Sudah STR',role==='eng'?'handover-list':role==='fin'?'handover-report':'str',r=>unit(r)&&!!r.str),
    leases:def('Sewa aktif','renters',r=>activePerson(r,today)),
    expired:def('Penyewa kedaluwarsa','renters',r=>!r.inactive&&!!r.end&&r.end<today),
    pending:def(role==='eng'?'WO Engineering':role==='cs'?'WO CS':'WO Pending','wo',work),
    late:def('WO lewat estimasi','wo',r=>work(r)&&!!dateKey(r.estimated)&&dateKey(r.estimated)<today),
    noStaff:def('WO tanpa petugas','wo',r=>work(r)&&!r.staff.length),
    confirmations:def('Konfirmasi penghuni','open',r=>r.status===statuses[4]),
    approvals:def('Menunggu persetujuan GM','approvals',r=>r.status==='Menunggu'),
    enquiry:def('Saldo penghuni','enquiries',r=>r.balance>0),
    cr:def('Menunggu Developer/CR','referrals',r=>!r.resolution),
    routed:def('Menunggu BUAT WO','open',r=>!r.referredTo&&!r.direct&&r.status===statuses[2]&&!r.woId),
    meters:def('Meter perlu tinjauan','meters',r=>r.flags.length&&!r.confirmed),
    held:def('Rekonsiliasi STR','ipl',r=>r.strHold),
    draft:def('Draf aktif · semua periode','drafts',r=>!r.postedAt&&!r.voided),
    readyIPL:def('IPL/SF siap','ipl',r=>r.state==='Siap'),
    readyWE:def('WE siap','we',r=>r.state==='Siap'),
    ready:def('Siap · gabungan','ipl',r=>r.state==='Siap'),
    balance:def('Sisa piutang','accounts',r=>r.balance>0,'balance'),
    overdue:def('Lewat jatuh tempo','accounts',r=>r.overdue>0,'overdue'),
  };
}
export function deskSummary(db,role,period,screens,E) {
  const q=queues(role), cache={referrals:db.referrals||[],open:db.requests.filter(r=>!r.referredTo&&r.status!==statuses[3]),wo:db.orders.filter(w=>!w.closing)};
  const section=(name,keys)=>'<section class="desk"><h2>'+E(name)+'</h2><div class="stats-grid">'+keys.map(key=>{
    const {screen,title,match,amount}=q[key];
    const scope=key==='ready'?'all':screen;
    const list=(cache[scope]??=screens[screen].rows(db,period,{scope,months:1})).filter(match);
    const value=amount?money(list.reduce((n,row)=>n+row[amount],0)):list.length;
    const count=amount?'<small>'+new Set(list.map(r=>r.lot)).size+' unit · '+list.length+' akun</small>':'';
    return '<button type="button" class="stat '+(list.length&&['approvals','confirmations','held','overdue','late','routed','meters'].includes(key)?'attention':'')+'" data-screen="'+screen+'" data-queue="'+key+'"><span>'+E(title)+'</span><strong>'+E(value)+'</strong>'+count+'</button>';
  }).join('')+'</div></section>';
  const finance=['fin','master'].includes(role), cs=['cs','master'].includes(role);
  if(role==='fin')return section('Penagihan · '+periodLabel(period),['held','meters','readyIPL','readyWE','ready','draft']);
  return (finance?section('Piutang semua periode',['balance','overdue','approvals'])+section('Penagihan · '+periodLabel(period),['held','meters','readyIPL','readyWE','ready','draft']):'')+
    (cs?section('Unit & penghuni',['inventory','owners','handed','leases','expired']):'')+
    (role==='eng'?section('Pemeriksaan · '+periodLabel(period),['meters','handed']):'')+
    section('Tindak lanjut',cs?['routed','pending','noStaff','late','cr',...(role==='cs'?['enquiry']:[])]:['pending','noStaff','late']);
}

export function setupHandover(screens) {
  const add=(key,...actions)=>screens[key].toolbar.push(...actions);
  const col=(label,value)=>({label,value});
  const payment=[
    col('Tgl bayar IPL/SF',r=>dateLabel(r.details.paidDate)),
    col('Bulan mulai',r=>periodLabel(r.details.paidPeriod)),col('Bulan dibayar',r=>r.details.advanceMonths),
    col('Bulan berikutnya',r=>r.details.nextMonths),
  ];
  for(const id of ['invite','str','invite3','checklist','handover-report','handover-list']) {
    const s=screens[id], original=s.rows;
    s.rows=db=>original(db).map(r=>({...r,details:db.handover.find(h=>h.lot===r.lot)?.details||{}}));
    add(id,['handover-view','Rincian STR','◉']);
    if(id==='checklist') s.columns.push(...handoverChecks.map(label=>col(label,r=>r.checks.includes(label)?'Lengkap':'Belum')));
    if(id==='invite'||id==='invite3') {
      s.columns.splice(2,0,col('Jumlah undangan',r=>r.invitations.length),col('Terakhir',r=>dateLabel(r.invitations.at(-1))));
      add(id,['print-invite','Cetak Undangan','▧']);
    }
    if(id==='str'||id==='handover-report'){
      s.columns.push(col('Tower',r=>r.tower),...payment,col('Kunci',r=>r.details.keys),col('Sidik jari',r=>statusLabel(r.details.fingerprint)),
        col('Wajah',r=>statusLabel(r.details.face)),col('Interkom',r=>r.details.intercom),col('ID Provider',r=>r.details.providerId));
      add(id,['print-handover','Cetak STR','▧']);
    }
  }
  add('handover-report',['print-handover-report','Cetak Laporan','▧']);
}
export function handleHandover(action,r,{E,detail,modal,filtered,showPrint,role,screen='str'}) {
  const print=(title,html)=>{
    const sheet=document.querySelector('#print-sheet');
    sheet.innerHTML='<header><h1>Manhattan Condominium Medan</h1><p>SIMULASI · '+E(dateJakarta())+'</p></header><h2>'+E(title)+'</h2>'+html;
    showPrint(sheet);
  };
  if(action==='print-handover-report'){
    const rows=filtered();
    if(!rows.length) throw Error('Tidak ada unit pada filter ini.');
    return print('Laporan Serah Terima · '+rows.filter(x=>x.str).length+' dari '+rows.length+' unit sudah STR',
      '<table class="invoice-lines"><thead><tr><th>Unit</th><th>Pemilik</th><th>Tgl STR</th><th>Undangan</th><th>Checklist</th><th>PPJB</th><th>AJB</th><th>Petugas</th></tr></thead><tbody>'+
      rows.map(x=>'<tr>'+[x.lot,x.name,dateLabel(x.strDate)||(x.str?'Sudah STR':'Menunggu'),x.invitations.length,x.checks.length+' / '+handoverChecks.length,documentLabel(x,'ppjb'),documentLabel(x,'ajb'),x.officer].map(v=>'<td>'+E(v||'–')+'</td>').join('')+'</tr>').join('')+'</tbody></table>');
  }
  if(!r) throw Error('Pilih baris unit terlebih dahulu.');
  const a=r.details;
  const summary=detail('Unit',r.lot)+detail('Pemilik',r.name)+detail('Petugas',r.officer)+detail('Tanggal STR',dateLabel(r.strDate)||(r.str?'Sudah STR':'Menunggu'))+
    detail('Tgl CMG',dateLabel(a.cmgDate))+detail('PIC',a.pic)+detail('PPJB',documentLabel(r,'ppjb'))+detail('AJB',documentLabel(r,'ajb'))+detail('No. BAST',a.bast)+
    detail('Riwayat undangan',r.invitations.map(dateLabel).join(' · '))+detail('Kelengkapan',r.checks.join(', '))+
    detail('Kunci',a.keys)+detail('Sidik jari',statusLabel(a.fingerprint))+detail('Wajah',statusLabel(a.face))+detail('Interkom',a.intercom)+detail('ID Provider',a.providerId)+
    (role==='eng'?'':detail('Tgl bayar IPL/SF',dateLabel(a.paidDate))+detail('Bulan mulai',periodLabel(a.paidPeriod))+detail('Bulan dibayar',a.advanceMonths)+detail('Bulan berikutnya',a.nextMonths));
  if(action==='handover-view')return modal('Rincian serah terima · '+r.lot,
    (['cs','master'].includes(role)?'<div class="wide str-actions">'+handoverButtons(screen,r,role,E)+'</div>':'')+summary);
  if(action==='print-invite'){
    if(!r.invitations.length) throw Error('Catat tanggal undangan terlebih dahulu.');
    return print('Undangan serah terima ke-'+r.invitations.length,'<p>Yth. '+E(r.name||'Pemilik unit '+r.lot)+'</p><p>Kami mengundang Bapak/Ibu untuk serah terima unit '+E(r.lot)+' di Manhattan Condominium Medan pada '+E(dateLabel(r.invitations.at(-1)))+'. Mohon menghubungi Customer Service untuk konfirmasi kehadiran.</p><p>Manajemen Manhattan Condominium Medan</p>');
  }
  if(!r.str)throw Error('Selesaikan serah terima terlebih dahulu.');
  print('Serah terima unit '+r.lot,'<div class="form-grid">'+summary+'</div>');
}
