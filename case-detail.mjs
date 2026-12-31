import {dateJakarta,dateKey,dateTimeLabel,money,statuses,channels,isReferral,categories,verifyRequest,routeRequest,createWO,resolveReferral,addDays} from './domain.mjs';
import {outstanding,dateLabel} from './operations.mjs';
import {allowsCase,visibleCase,updateCase,correctionPending,needsRecheck} from './cases.mjs';
import {caseDue,caseStep,caseLabel,casePic} from './case-list.mjs';
import {can} from './permissions.mjs';

const labels={
  recheck:'Minta pemeriksaan ulang Finance',
  note:'Catat perkembangan', assign:'Atur penanggung jawab & target', resolve:'Laporkan hasil',
  confirm:'Penghuni sudah setuju', reopen:'Kembalikan ke petugas', escalate:'Eskalasi ke GM', decide:'Beri arahan GM',
  accept:'Catat penerimaan Developer/CR', start:'Verifikasi & buat WO', refer:'Rujuk ke Developer/CR',
  review:'Konfirmasi penghuni', staff:'Pilih petugas WO', close:'Laporkan hasil WO', order:'Buka WO',
  invoice:'Buka invoice', approvals:'Buka persetujuan GM',
};
const historyLabels={
  recheck:'Tagihan berubah, kembali ke Finance',
  create:'Permintaan dicatat',note:'Perkembangan',assign:'Penugasan diperbarui',resolve:'Hasil dilaporkan',
  confirm:'Dikonfirmasi selesai',reopen:'Dikembalikan ke petugas',escalate:'Diteruskan ke GM',decide:'Arahan GM',
  accept:'Diterima Developer/CR'
};
const prompts={
  recheck:'Catatan untuk Finance',
  note:'Perkembangan atau hasil komunikasi', assign:'Alasan perubahan', resolve:'Apa hasilnya? Jelaskan agar TR dapat menghubungi penghuni.',
  confirm:'Tanggapan penghuni',reopen:'Apa yang masih perlu ditangani?',escalate:'Apa kendalanya dan keputusan apa yang dibutuhkan?',
  decide:'Arahan untuk TR dan departemen terkait'
};
const messages={
  recheck:'Finance perlu memeriksa tagihan terbaru.',
  note:'Perkembangan tersimpan.', assign:'Penugasan diperbarui.', resolve:'Hubungi penghuni untuk mengonfirmasi hasil.',
  confirm:'Selesai. Riwayat tersedia di daftar selesai.', reopen:'Dikembalikan ke petugas dengan nomor yang sama.',
  escalate:'Masuk antrean GM. Permintaan tetap terbuka.', decide:'Arahan tersimpan. TR tetap memantau penyelesaian.'
};
const coordinators=['cs','master'];
const fieldDepts=['CS','Housekeeping','Security','Management'];
const ref=r=>r.id.startsWith('CR');
const deptOf=r=>ref(r)?'Developer/CR':r.dept||'TR';
function timeline(r,E){
  const events=(r.events||[]).filter(e=>e.action!=='create');
  if(ref(r)&&r.resolution&&!events.some(e=>e.action==='accept'))events.push({...r.resolution,action:'accept'});
  return events.sort((a,b)=>String(b.at).localeCompare(String(a.at))).map(e=>{
    const extra=e.action==='assign'?[e.dept,e.pic,e.due]:[e.contact,e.via];
    return '<li><strong>'+E(historyLabels[e.action]||e.action)+'</strong> · '+E(e.actor)+'<small>'+
      E([dateTimeLabel(e.at),...extra].filter(Boolean).join(' · '))+'</small><p>'+E(e.note)+'</p></li>';
  }).join('');
}
export function showCase(db,r,ui){
  const {role,modal,detail,attach,E,dialog,workHistory,external}=ui;
  if(!r||!visibleCase(r,role)||r.referredTo)return;
  const order=r.woId&&db.orders.find(o=>o.id===r.woId&&o.requestId===r.id);
  const invoice=r.invoiceId&&['cs','fin','master'].includes(role)&&db.invoices.find(i=>i.id===r.invoiceId&&i.lot===r.lot);
  const pending=r.status!==statuses[3]&&invoice&&correctionPending(db,r);
  const changed=needsRecheck(r,invoice);
  const unpaid=invoice&&r.kind==='collection'&&outstanding(invoice)>0;
  const done=r.status===statuses[3], tr=coordinators.includes(role);
  const actions=[];
  const add=(key,label=labels[key])=>actions.push([key,label]);
  if(!done){
    if(allowsCase(r,'decide',role))add('decide');
    if(ref(r)&&!r.resolution&&tr)add('accept');
    if(!r.direct&&!ref(r)&&!order&&tr)add(isReferral(db,r)?'refer':'start');
    if(order?.awaitingConfirmation&&tr)add('review');
    if(order&&!order.closing&&can(role,'close',{order})){
      if(!order.staff.length)add('staff');
      add('close');
    }
    if(changed&&allowsCase(r,'recheck',role))add('recheck');
    for(const a of ['resolve','confirm','reopen','note','assign','escalate']){
      if(changed&&['reopen','confirm'].includes(a))continue;
      if(unpaid&&a==='resolve')continue;
      if(pending&&['resolve','confirm'].includes(a))continue;
      if(allowsCase(r,a,role))add(a);
    }
  }
  if(order&&can(role,'wo-view'))add('order','Buka WO '+order.id);
  if(invoice&&can(role,'view-invoice')){
    add('invoice');
    if(pending)add('approvals');
  }
  const step=caseStep(db,r,role);
  const warning=(changed?'<p class="wide notice warn">Tagihan sudah berubah. Kembalikan ke Finance sebelum meminta konfirmasi penghuni.</p>':'')+
    (unpaid&&!done?'<p class="wide notice">Catat perkembangan sampai saldo lunas. Finance dapat melaporkan hasil setelah pelunasan.</p>':'')+
    (r.escalated?'<p class="wide notice warn">Menunggu arahan GM. TR belum dapat menutup permintaan ini.</p>':'')+
    (pending?'<p class="wide notice warn">Koreksi invoice masih menunggu persetujuan GM di menu Debtor. Tunggu keputusan sebelum menyelesaikan permintaan.</p>':'');
  const last=r.events?.findLast(e=>['resolve','escalate','decide','reopen'].includes(e.action));
  const blurb=last&&!done?'<p><b>'+E(historyLabels[last.action])+'</b> · '+E(last.note)+'</p>':'';
  const events=timeline(r,E);
  modal(r.lot+' · '+caseLabel(r)+' · '+r.id,
    '<div class="wide notice follow-summary"><strong>'+E(step)+'</strong><p>'+E(r.description||r.category)+'</p>'+blurb+'</div>'+
    detail('Pelapor',r.name+' · '+r.via)+detail('Ditangani oleh',[deptOf(r),casePic(db,r)].filter((p,i,a)=>p&&a.indexOf(p)===i).join(' · '))+
    detail('Status',changed?'Perlu diperiksa ulang':r.status)+detail(done?'Tanggal selesai':'Target selesai',done?r.closedDate:caseDue(db,r)||'Belum diatur')+
    (invoice?detail('Invoice',invoice.id)+detail('Sisa tagihan',invoice.voided?'Dibatalkan':money(outstanding(invoice))+' · Jatuh tempo '+dateLabel(invoice.due)):'')+
    warning+'<div class="wide follow-actions">'+
    (unpaid&&!done&&invoice.due<dateKey(dateJakarta())?'<button type="button" data-collect="remind" data-collect-id="'+E(invoice.id)+'">Catat pengingat / janji</button>':'')+actions.map(([key,label],i)=>'<button type="button" class="button '+(i===0&&!done?'primary':'')+'" data-follow="'+key+'">'+E(label)+'</button>').join('')+'</div>'+
    (order?workHistory(r):'')+
    '<h3 class="wide">Riwayat permintaan</h3><ol class="wide follow-history">'+events+'<li><strong>Laporan awal</strong> · '+E(r.date)+
    '<small>'+E([r.name,r.reporter,r.via,r.category,r.coordinator||r.recordedBy||r.verifiedBy,r.sourceId].filter(Boolean).join(' · '))+'</small>'+
    (r.attachment?attach(r.attachment):'')+'</li></ol>');
  dialog.querySelectorAll('[data-follow]').forEach(button=>button.onclick=()=>{
    const a=button.dataset.follow;
    if(!actions.some(([key])=>key===a))return;
    if(['order','invoice','approvals','review','refer','staff','close'].includes(a))return external(a,r,order,invoice);
    followForm(db,r,a,ui);
  });
}

function followForm(db,r,a,{actor,role,modal,detail,select,input,dateField,textarea,finish,E}){
  let body=detail('Unit',r.lot)+detail('Pelapor',r.name)+'<p class="wide notice">'+E(r.description||r.category)+'</p>';
  const today=dateJakarta();
  if(a==='accept'){
    return modal(labels[a]+' · '+r.id,body+dateField('date','Tanggal penerimaan',today)+input('contact','PIC Developer/CR','',{required:true})+
      textarea('note','Catatan penerimaan','',true),v=>{
      resolveReferral(db,r.id,v,actor);
      return finish(r.id+' diterima Developer/CR. Pantau sampai ada hasil.');
    });
  }
  if(a==='start'){
    const technical=categories.some(c=>c.name===r.category&&c.dept==='Engineering');
    return modal(labels[a]+' · '+r.id,body+select('dept','Penanganan',technical?['Engineering']:['CS','Engineering'],r.dept||'CS')+
      dateField('estimated','Target selesai',r.due||addDays(today,1)),v=>{
      const current=db.requests.find(x=>x.id===r.id);
      if(current.status===statuses[0])verifyRequest(db,r.id,{date:today,by:actor});
      routeRequest(db,r.id,v.dept);
      const order=createWO(db,r.id,{date:today,estimated:v.estimated});
      current.due=v.estimated;
      return finish(order.id+' masuk antrean '+order.dept+'.');
    },'Verifikasi & buat WO');
  }
  if(a==='assign'){
    if(r.direct&&r.status===statuses[2]&&!ref(r)&&fieldDepts.includes(r.dept))body+=select('dept','Departemen',fieldDepts,r.dept);
    body+=input('pic','Penanggung jawab',r.pic||casePic(db,r)||deptOf(r),{required:true})+dateField('due','Target selesai',caseDue(db,r)||today);
    if(r.woId)body+='<p class="wide muted">Target ini untuk tindak lanjut TR. Petugas dan estimasi pekerjaan diatur di WO.</p>';
  }
  if(a==='confirm'||a==='reopen'||a==='note'){
    const required=a!=='note';
    if(required)body+='<p class="wide muted">Hubungi penghuni dulu. Jika belum ada jawaban, catat perkembangan dan biarkan permintaan terbuka.</p>';
    if(!required)body+='<p class="wide muted">Untuk mencatat komunikasi, isi nama dan cara menghubungi. Untuk catatan internal, kosongkan keduanya.</p>';
    body+=input('contact',required?'Nama penghuni yang dihubungi':'Nama yang dihubungi (opsional)',required?r.name:'',{required})+
      select('via','Cara menghubungi',[['','Pilih…'],...channels],required?r.via:'',required);
  }
  if(a==='decide'||a==='escalate'){
    const why=r.events?.findLast(e=>e.action==='escalate');
    if(a==='decide'&&why)body+='<p class="wide notice warn">'+E(why.note)+'</p>';
    body+='<p class="wide muted">Arahan GM tidak menutup permintaan atau mengubah tagihan. Koreksi keuangan tetap melalui Persetujuan GM.</p>';
  }
  if(a==='resolve')body+='<p class="wide muted">Hasil akan diteruskan ke TR untuk dikonfirmasi kepada penghuni.</p>';
  return modal(labels[a]+' · '+r.id,body+textarea('note',prompts[a],a==='recheck'?'Mohon periksa kembali tagihan terbaru.':'',true),v=>{
    updateCase(db,r.id,a,v,actor,role);
    return finish(r.id+' · '+messages[a]);
  },a==='confirm'?'Tutup permintaan':a==='reopen'?'Kembalikan':a==='escalate'?'Eskalasi ke GM':'Simpan');
}
