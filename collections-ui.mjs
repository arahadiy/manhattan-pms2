import {channels,dateJakarta,dateTimeLabel,money} from './domain.mjs';
import {dateLabel,periodLabel,normalizeCode} from './operations.mjs';
import {stringifyCSV} from './operations-ui.mjs';
import {invoiceNumber} from './invoice-print.mjs';
import {ageLabels,collectionRows,collectable,logReminder,outcomes,monthlyReport} from './collections.mjs';

const button=(E,action,label,id='',primary=false)=>'<button type="button" class="button'+(primary?' primary':'')+
  '" data-collect="'+action+'" data-collect-id="'+E(id)+'">'+E(label)+'</button>';

const batch=20;
const rowsFor=(rows,filter,query)=>{
  const q=normalizeCode(query);
  return rows.filter(r=>{
    if(filter==='broken'?!r.broken:filter==='held'?!r.hold:filter!=='all'&&String(r.bucket)!==filter)return false;
    const i=r.bill;
    return !q||[i.recipient,i.lot,i.id,r.task?.id,invoiceNumber(i)].some(v=>normalizeCode(v).includes(q));
  });
};
function status(r){
  if(r.hold)return r.hold;
  if(r.promise)return (r.broken?'Lewat janji ':'Janji ')+dateLabel(r.promise);
  return r.last?outcomes[r.last.reminder.outcome]:'Belum diingatkan';
}
function results(E,all,filter,query,page){
  const rows=rowsFor(all,filter,query);
  const count=rows.length, pages=Math.max(1,Math.ceil(count/batch));
  page=Math.min(Math.max(1,Number(page)||1),pages);
  const start=(page-1)*batch;
  const body=rows.slice(start,start+batch).map(r=>{
    const i=r.bill;
    return '<tr><td><strong>'+E(i.lot)+'</strong><br>'+E(i.recipient)+' · '+E(i.party||'Pemilik')+'</td>'+
      '<td>'+button(E,'invoice',invoiceNumber(i),i.id)+'<br>'+E(dateLabel(i.due))+' · '+r.days+' hari</td>'+
      '<td class="amount">'+money(r.balance)+'</td><td><b class="'+(r.broken||r.hold?'warn':'')+'">'+E(status(r))+'</b>'+
      (r.last?'<br>'+r.attempts+' kali · '+E(dateTimeLabel(r.last.at)):'')+'</td>'+
      '<td>'+(r.hold?'':button(E,'remind','Pengingat',i.id,true)+' ')+
      (r.task?button(E,'case','Tugas TR',i.id):'')+(r.dispute?' '+button(E,'dispute','Keberatan',i.id):'')+'</td></tr>';
  }).join('');
  return '<div class="toolbar"><strong role="status">'+(count?start+1:0)+'–'+Math.min(count,start+batch)+' dari '+count+
    ' invoice · '+money(rows.reduce((n,r)=>n+r.balance,0))+'</strong>'+
    (page>1?button(E,'page','Sebelumnya',String(page-1)):'')+
    (page<pages?button(E,'page','Berikutnya',String(page+1)):'')+'</div>'+
    (count?'<div class="grid-scroll"><table class="invoice-lines"><thead><tr><th>Unit dan penanggung</th><th>Invoice dan jatuh tempo</th>'+
    '<th class="amount">Sisa</th><th>Tindak lanjut</th><th>Tindakan</th></tr></thead><tbody>'+body+'</tbody></table></div>':
    '<p class="empty-table">Tidak ada tunggakan yang sesuai.</p>');
}

export function collectionPanel(db,E,period,query=''){
  const all=collectionRows(db);
  const counts=ageLabels.map(()=>({n:0,total:0}));
  for(const r of all){counts[r.bucket].n++;counts[r.bucket].total+=r.balance;}
  const broken=all.filter(r=>r.broken).length, held=all.filter(r=>r.hold).length;
  return '<div class="panel"><div class="panel-title"><h2>Tunggakan semua periode · '+dateJakarta()+'</h2>'+
    button(E,'csv','Unduh daftar CSV')+'</div>'+
    '<section class="desk"><div class="stats-grid">'+counts.map((x,j)=>
      '<button class="stat" type="button" data-collect="age" data-collect-id="'+j+'">'+ageLabels[j]+' · '+x.n+' invoice<strong>'+money(x.total)+'</strong></button>').join('')+'</div></section>'+
    '<p class="notice">Tugas muncul otomatis di Permintaan penghuni milik TR dan Finance. Periksa penerima, lalu hubungi secara manual. Periksa keberatan, koreksi atau saldo bank sebelum mengingatkan penghuni.</p>'+
    '<div class="table-tools"><label>Cari<input id="collect-query" type="search" placeholder="Unit, penerima, invoice" value="'+E(query)+'"></label>'+
    '<label>Tampilkan<select id="collect-filter"><option value="all">Semua tunggakan</option><option value="broken">Lewat janji ('+broken+')</option>'+
    '<option value="held">Ditunda ('+held+')</option>'+ageLabels.map((label,j)=>'<option value="'+j+'">'+label+'</option>').join('')+'</select></label>'+
    button(E,'search','Tampilkan','',true)+button(E,'reset','Hapus filter')+'</div>'+
    '<div id="collect-body">'+results(E,all,'all',query,1)+'</div></div>';
}

function reportGroups(r){
  return [
    ['Invoice periode '+periodLabel(r.period)+' · saldo terkini',[
      ['Jumlah invoice aktif',r.count,'invoice'],['Tagihan setelah prabayar, termasuk denda',r.billed],
      ['Denda dalam tagihan',r.penalties],['Prabayar yang digunakan',r.prepaid],
      ['Pembayaran untuk invoice ini',r.applied],['Nota kredit untuk invoice ini',r.credited],
      ['Sisa tagihan periode ini',r.remaining],['Invoice batal di luar total',r.cancelled]]],
    ['Mutasi berdasarkan tanggal transaksi · '+periodLabel(r.period),[
      ['Pembayaran tercatat untuk semua periode',r.collected],['Pembayaran dibatalkan di luar total',r.reversed],
      ['Nota kredit aktif',r.notes],['Nota kredit batal',r.cancelledNotes],
      ['Transfer masuk di daftar bank',r.bank],['Transfer belum dicocokkan',r.unmatched],['Saldo transfer milik penghuni belum dialokasikan',r.unallocated],
      ['Koreksi disetujui GM',r.approved,'pengajuan'],['Koreksi ditolak GM',r.rejected,'pengajuan']]],
    ['Piutang semua periode · '+dateLabel(r.day),[
      ['Seluruh sisa tagihan',r.unpaid],['Belum jatuh tempo atau jatuh tempo hari ini',r.unpaid-r.overdue],
      ['Lewat jatuh tempo',r.overdue],...r.aging.map(a=>[a.label+' · '+a.count+' invoice',a.total])]]
  ];
}
function reportBody(r,E){
  return '<p class="notice">Saldo dihitung pada '+dateLabel(r.day)+', termasuk pelunasan setelah bulan laporan. Pembayaran mengikuti tanggal pencatatan pada invoice. Nilai transfer bank dapat mencakup pembayaran yang sama dan tidak dijumlahkan lagi.</p>'+
    reportGroups(r).map(([title,lines])=>'<section class="desk"><h2>'+E(title)+'</h2><table class="invoice-lines"><tbody>'+
      lines.map(([label,value,unit])=>'<tr><td>'+E(label)+'</td><td class="amount">'+(unit?value+' '+unit:money(value))+'</td></tr>').join('')+'</tbody></table></section>').join('');
}
export function reportPanel(db,E,period){
  const r=monthlyReport(db,period);
  return '<div class="panel"><div class="panel-title"><h2>Laporan keuangan · '+periodLabel(period)+'</h2><div class="toolbar">'+
    button(E,'print','Cetak laporan','',true)+button(E,'report','Unduh CSV')+'</div></div>'+reportBody(r,E)+'</div>';
}

function print(html,showPrint){
  const sheet=document.querySelector('#print-sheet');
  sheet.innerHTML='<header><h1>Manhattan Condominium Medan</h1><p>SIMULASI · '+dateJakarta()+'</p></header>'+html;
  showPrint(sheet);
}
function reminderForm(id,ui){
  const {db,role,actor,E,modal,detail,input,select,dateField,textarea,finish,dialog,showPrint}=ui;
  const {bill:i,balance,last,promise}=collectable(db,id,role);
  const message='Yth. '+i.recipient+',\n\nMohon periksa sisa tagihan unit '+i.lot+' untuk invoice '+invoiceNumber(i)+
    ' sebesar '+money(balance)+', jatuh tempo '+dateLabel(i.due)+'. Jika sudah membayar, mohon konfirmasi ke TR untuk pengecekan bersama Finance.\n\nTerima kasih.\nManhattan Condominium Medan';
  const letter='<details class="wide notice"><summary>Teks pengingat untuk disalin atau dicetak</summary>'+
    '<label class="field"><span>Draf simulasi · tidak dikirim otomatis</span><textarea id="collect-letter" rows="7" readonly>'+E(message)+'</textarea></label>'+
    '<button type="button" id="collect-copy">Salin teks</button> <button type="button" id="collect-print">Cetak</button><span id="collect-feedback" role="status"></span></details>';
  const channelsText={Phone:'Telepon',Visit:'Kunjungan',Letter:'Surat','In Person Recording':'Tatap muka'};
  const choose=[['','Pilih…'],...Object.entries(outcomes)];
  modal('Pengingat · '+i.lot,detail('Penanggung',i.recipient)+detail('Sisa tagihan',money(balance))+
    detail('Invoice',invoiceNumber(i))+detail('Jatuh tempo',dateLabel(i.due))+
    (last?'<p class="wide notice">Terakhir '+E(dateTimeLabel(last.at))+' · '+E(last.note)+(promise?' · Batas janji '+E(dateLabel(promise)):'')+'</p>':'')+
    '<p class="wide muted">Pastikan identitas penerima sesuai invoice. Simpan hanya setelah mencoba menghubungi penerima.</p>'+letter+
    input('contact','Nama yang dihubungi',i.recipient,{required:true})+
    select('via','Cara menghubungi',[['','Pilih…'],...channels.filter(c=>channelsText[c]||c==='WhatsApp').map(c=>[c,channelsText[c]||c])])+
    select('outcome','Hasil komunikasi',choose)+dateField('promised','Tanggal janji pelunasan','',false)+textarea('note','Catatan tambahan'),v=>{
      logReminder(db,id,v,actor,role);
      return finish('Tindak lanjut '+i.id+' tersimpan di riwayat tugas TR.');
    },'Simpan hasil');
  const get=key=>dialog.querySelector(key);
  const change=()=>{
    const field=get('[name="promised"]');
    field.required=get('[name="outcome"]').value==='promise';
    field.disabled=!field.required;
    if(!field.required)field.value='';
  };
  get('[name="outcome"]').onchange=change;
  change();
  get('#collect-copy').onclick=async()=>{
    const feedback=get('#collect-feedback');
    try{await navigator.clipboard.writeText(message);feedback.textContent=' Tersalin.';}
    catch{get('#collect-letter').select();feedback.textContent=' Salin teks yang dipilih.';}
  };
  get('#collect-print').onclick=()=>{
    dialog.close();
    print('<h2>Pengingat pembayaran</h2><p style="white-space:pre-line">'+E(message)+'</p>',showPrint);
  };
}

export function handleCollection(action,id,ui){
  const {db,role,E,period,openCase,openInvoice,download,showPrint}=ui;
  if(action==='remind')return reminderForm(id,ui);
  if(!['fin','master'].includes(role))throw Error('Hanya Finance dan Master dapat membuka laporan penagihan.');
  if(action==='report'||action==='print'){
    const r=monthlyReport(db,period);
    if(action==='print')return print('<h2>Laporan keuangan · '+periodLabel(period)+'</h2>'+reportBody(r,E),showPrint);
    return download('keuangan-'+period+'.csv',stringifyCSV([['Periode','Tanggal laporan','Bagian','Uraian','Nilai','Satuan'],
      ...reportGroups(r).flatMap(([title,lines])=>lines.map(([label,value,unit])=>[period,r.day,title,label,value,unit||'Rp']))]));
  }
  const all=collectionRows(db);
  if(['case','dispute','invoice'].includes(action)){
    const row=all.find(r=>r.bill.id===id);
    if(!row)throw Error('Tunggakan sudah berubah. Muat ulang halaman.');
    if(action==='invoice')return openInvoice(id);
    const r=action==='case'?row.task:row.dispute;
    if(!r||r.lot!==row.bill.lot)throw Error('Periksa permintaan bersama TR.');
    return openCase(r.id);
  }
  const query=document.querySelector('#collect-query'), filter=document.querySelector('#collect-filter');
  if(!query||!filter)return;
  if(action==='reset'){filter.value='all';query.value='';}
  if(action==='age')filter.value=id;
  if(action==='csv'){
    const rows=rowsFor(all,filter.value,query.value);
    return download('tunggakan.csv',stringifyCSV([['Unit','Penerima','Peran','Invoice','Jatuh tempo','Hari','Sisa','Status','Janji','Tugas TR'],
      ...rows.map(r=>[r.bill.lot,r.bill.recipient,r.bill.party||'Pemilik',invoiceNumber(r.bill),r.bill.due,r.days,r.balance,status(r),r.promise,r.task?.id])]));
  }
  document.querySelector('#collect-body').innerHTML=results(E,all,filter.value,query.value,action==='page'?id:1);
}
