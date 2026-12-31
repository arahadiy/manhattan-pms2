import {dateTimeLabel,money} from './domain.mjs';
import {dateLabel,periodLabel} from './operations.mjs';
import {billingCycle} from './cycle.mjs';
import {usesReports,departmentStatus,departmentName,submitDepartment} from './readiness.mjs';

export function startBuildingOptions(){
  const start=(k,text,primary=false)=>'<button type="button" class="button '+(primary?'primary':'')+'" data-building-start="'+k+'">'+text+'</button>';
  return '<div class="building-options"><h2>Latihan 308 unit</h2><p>Mulai dari departemen mana saja. Ada tiga bon dan tiga catatan meter untuk dilengkapi.</p>'+
    '<div>'+start('hk','Housekeeping')+start('eng','Engineering')+start('fin','Finance')+'</div>'+
    start('ready','Coba Finance dengan 308 unit siap',true)+'</div>';
}
export function buildingRoles(role){
  return '<div class="building-roles" aria-label="Ganti peran latihan">'+[['hk','HK'],['eng','Engineering'],['fin','Finance']].map(([k,text])=>
    '<button type="button" data-building-role="'+k+'" aria-pressed="'+(role===k)+'">'+text+'</button>').join('')+'</div>';
}
export function practiceOverview(db,role){
  return '<section class="panel monthly"><div class="month-pad"><h1>Latihan 308 unit · '+periodLabel(db.practice.period)+'</h1>'+
    '<p>Buka HK atau Engineering untuk melengkapi tiga unit terakhir. Pilih catatan dalam urutan apa pun. Tanggal latihan mengikuti bon dan catatan lapangan yang dipilih.</p>'+
    '<p>Serahkan hasil masing-masing ke Finance. Finance bisa melihat progres kapan saja dan menerbitkan seluruh invoice yang sudah siap.</p>'+
    '<p>Pilih peran di bagian atas untuk melanjutkan.</p></div></section>';
}
const statusText=s=>s.book?.problem?'Periksa nomor':s.book?.hold?'Kirim ulang':!s.report?'Belum diserahkan':s.complete?'Lengkap':s.changed.length?'Perlu dikirim ulang':'Sebagian';
const posted=(s,E)=>s.report?E(s.report.actor)+' · '+(s.report.simulationDay?'Simulasi '+dateLabel(s.report.simulationDay):E(dateTimeLabel(s.report.at))):'';
const signedCount=s=>s.ready.length+' / '+s.total+' unit';
function figures(s){
  if(s.kind==='hk')return s.count+' bon aktif · '+s.book.register.cancelled+' batal · '+s.book.register.missing+' belum tercatat · '+s.served+' unit dilayani · '+(s.total-s.served)+' tanpa bon';
  return s.recorded+' / '+s.total+' unit tercatat · '+s.missing.length+' perlu diperiksa';
}
function sender(s,E){
  return '<div class="run-team '+(s.complete?'ok':'review')+'"><div class="run-pair"><h2>'+departmentName(s.kind)+'</h2><b>'+statusText(s)+'</b></div>'+
    '<p>'+figures(s)+'</p>'+(s.report?'<p>'+signedCount(s)+' terkonfirmasi</p><small>'+posted(s,E)+'</small>':
    '<small>Menunggu penyerahan · batas input '+dateLabel(s.cutoff)+'</small>')+
    (s.book?.hold?'<p>'+E(s.book.hold)+'</p>':'')+
    (s.book?'<p><button type="button" class="button" data-screen="bons">Periksa urutan bon</button></p>':'')+'</div>';
}
export function submissionPanel(ui,kind){
  const {db,period,role,E}=ui;
  if(!usesReports(db)||role!==kind)return '';
  const s=departmentStatus(db,period,kind);
  const ready=Object.keys(s.snapshots).length;
  const label=s.report?'Kirim ulang ke Finance':'Serahkan ke Finance';
  const info=s.book?.hold?E(s.book.hold):s.complete?'Semua unit sudah diserahkan.':s.report?signedCount(s)+' terkonfirmasi. Kirim ulang setelah data berubah.':
    kind==='hk'?'Cocokkan jumlah bon fisik, termasuk yang dicatat TR.':'Data kosong atau tidak wajar otomatis ditunda.';
  const dates=billingCycle(period);
  return '<section class="panel handoff"><div class="run-pair"><div><h2>Penyerahan ke Finance · '+periodLabel(period)+'</h2>'+
    '<p>'+dateLabel(dates.start)+' – '+dateLabel(dates.end)+' · '+figures(s)+'</p></div>'+
    (s.closed?'<b>Buku ditutup</b>':s.tooEarly?'<b>Tunggu tanggal penutupan</b>':
      s.complete?'<b class="run-ok">✓ Lengkap</b>':'<button type="button" class="button primary" data-submit-team="'+kind+'" '+(!ready||s.book?.problem?'disabled':'')+'>'+label+'</button>')+
    '</div><p>'+info+' '+(s.report?posted(s,E):'')+'</p>'+
    (s.book?.register.pending.length?'<p>Bon latihan yang belum diisi hanya menahan unit yang tertera di bon.</p>':'')+
    (s.exceptions.length?'<details><summary>'+s.exceptions.length+' unit belum lengkap</summary><div class="run-issues">'+s.exceptions.map(x=>'<p><b>'+E(x.lot)+'</b> · '+E(x.reason)+'</p>').join('')+'</div></details>':'')+
    '</section>';
}
export function submitDialog(ui,kind){
  const {db,role,actor,period,modal,E,input,detail,finish}=ui;
  if(!usesReports(db)||role!==kind||!['hk','eng'].includes(kind))throw Error('Gunakan peran departemen terkait.');
  const s=departmentStatus(db,period,kind),hk=kind==='hk';
  if(s.book?.problem)throw Error(s.book.problem);
  const n=Object.keys(s.snapshots).length;
  const prior=Object.entries(s.report?.exceptions||{}).filter(([,why])=>why==='Bon belum lengkap').map(([lot])=>lot).join(', ');
  modal('Serahkan data '+departmentName(kind)+' · '+periodLabel(period),
    detail('Data tercatat',figures(s))+detail('Unit yang dapat diserahkan',n+' dari '+s.total)+
    (s.missing.length?'<p class="notice wide">'+s.missing.length+' unit ditunda secara otomatis. Lengkapi dan kirim ulang setelah diperiksa.</p>':'')+
    (hk?input('count','Jumlah bon fisik aktif','',{required:true,attrs:'inputmode="numeric" pattern="[0-9]+" placeholder="Isi 0 jika tidak ada bon"'})+
      input('exclude','Unit yang belum selesai (opsional)',prior,{attrs:'placeholder="Contoh Q7A, Q8A"'})+
      '<p class="wide">Hitung satu nomor untuk setiap bon, termasuk bon dari TR. Bon batal tetap dicatat dengan alasan dan tidak dihitung sebagai bon aktif. Unit tanpa bon dianggap tidak memakai layanan, kecuali yang ditunda.</p>':
      '<p class="wide">Angka listrik dan air yang lengkap dan lolos pemeriksaan akan digunakan Finance.</p>')+
    '<label class="check-option wide"><input type="checkbox" name="verified" required>Saya sudah memeriksa data yang akan diserahkan.</label>',
    async values=>{
      if(!values.verified)throw Error('Periksa data lebih dahulu.');
      const result=submitDepartment(db,period,actor,role,values);
      const count=Object.keys(result.snapshots).length;
      return finish(departmentName(kind)+' · '+count+' unit diserahkan ke Finance. '+(s.total-count)+' unit ditunda.');
    },'Serahkan data');
}

export function runSummary(plan,E){
  const {ready,held,waiting,complete,amount,hk,eng,period}=plan;
  const bills=complete.flatMap(r=>r.issued),billed=bills.reduce((n,b)=>n+b.total,0);
  const headline=ready.length?'Siap terbit · '+money(amount):bills.length?'Sudah terbit · '+money(billed):'Belum ada invoice siap';
  const message=hk.book?.hold?E(hk.book.hold):complete.length===plan.rows.length?'Semua unit sudah ditagih.':!hk.report||!eng.report?
    'Menunggu penyerahan '+[!hk.report?'HK':'',!eng.report?'Engineering':''].filter(Boolean).join(' dan ')+'.':
    held.length?'Hanya unit siap yang diterbitkan. Unit bermasalah bisa diproses setelah diperbaiki.':'Semua data sudah diperiksa.';
  const metric=(key,n,label)=>'<button type="button" data-monthly="filter" data-key="'+key+'"><strong>'+n+'</strong>'+label+'</button>';
  return '<div class="run-summary"><div class="run-teams">'+sender(hk,E)+sender(eng,E)+'</div>'+
    '<div class="run-tally">'+metric('ready',ready.length,'Siap terbit')+metric('held',held.length,'Perlu diperiksa')+
    metric('waiting',waiting.length,'Menunggu tim')+metric('issued',complete.length,'Sudah terbit')+'</div>'+
    '<div class="run-pair run-submit"><div><h2>'+headline+'</h2><p>'+message+'</p></div>'+
    (ready.length?'<button type="button" class="button primary" data-monthly="building">Terbitkan semua '+ready.length+' invoice siap</button>':'')+'</div>'+
    (bills.length?'<div class="run-pair run-print"><p>'+bills.length+' invoice dari '+complete.length+' unit selesai · '+money(billed)+'</p><button type="button" data-monthly="print-building">Cetak '+bills.length+' invoice / PDF</button></div>':'')+
    (ready.length?'<small>Penerbitan mencakup seluruh unit siap di gedung, terlepas dari filter daftar. Invoice belum dikirim ke penghuni.</small>':'')+
    '</div>';
}
