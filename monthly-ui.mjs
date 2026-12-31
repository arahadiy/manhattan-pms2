import {usesReports} from './readiness.mjs';
import {runSummary} from './readiness-ui.mjs';
import {buildingRun} from './monthly.mjs';
import {billingCycle} from './cycle.mjs';
import {money,dateTimeLabel} from './domain.mjs';
import {periodLabel,dateLabel,outstanding,invoiceStatus,unitSearch,normalizeCode} from './operations.mjs';
import {invoiceNumber,invoicePrint} from './invoice-print.mjs';
import {invoiceLines} from './operations-ui.mjs';
import {routineRows,issueMonthly,markDelivered,retractDelivery,payFull,asOf,exactTransfer} from './monthly.mjs';

const title={waiting:'Menunggu tim',issued:'Sudah terbit',all:'Semua',ready:'Siap terbit',unsent:'Belum ada catatan kirim',unpaid:'Menunggu bayar',paid:'Lunas',split:'Penerima terpisah',held:'Perlu diperiksa'};
const act=(E,action,label,key='',primary=false)=>'<button type="button" class="button '+(primary?'primary':'')+'" data-monthly="'+action+'" data-key="'+E(key)+'">'+E(label)+'</button>';
const total=rows=>rows.reduce((n,r)=>n+r.total,0);
const nav=(screen,label)=>'<button type="button" data-screen="'+screen+'">'+label+'</button>';
const normal=db=>db.practice?.normal;
const roleBtn=(role,label,lot='')=>'<button type="button" class="button" data-normal-role="'+role+'" data-normal-lot="'+lot+'">'+label+'</button>';
const line=(E,name,n)=>'<div class="month-line"><span>'+E(name)+'</span><b>'+money(n)+'</b></div>';
const lines=(E,bill)=>invoiceLines(bill).filter(([,v])=>v).map(([k,n])=>line(E,k,n)).join('');
const sumDue=prior=>prior.reduce((n,i)=>n+i.amount,0);
const showStatus=(r,E)=>'<span class="month-status '+r.group+'">'+E(title[r.group])+'</span>';
const renderedBills=(db,period)=>db.invoices.filter(i=>i.period===period&&!i.voided);
export function normalGuide(db,role,E){
 const {period,normal:{lot,day}}=db.practice;
 const bills=renderedBills(db,period).filter(i=>i.lot===lot);
 const sent=bills.length&&bills.every(i=>i.delivery);
 const settled=bills.length&&bills.every(i=>!outstanding(i));
 const next=!bills.length?'Periksa dan terbitkan tagihan':!sent?'Catat pengiriman invoice':!settled?'Catat pembayaran penuh':'Cek pelunasan bersama TR';
 const done=[!!bills.length,!!sent,!!settled];
 const steps=['Terbitkan satu invoice untuk IPL, listrik, air, kebersihan, Aqua, gas dan laundry.','Simulasikan pengiriman via WhatsApp setelah memeriksa invoice.','Simulasikan pelunasan sesuai tagihan.','Buka unit Q7A sebagai TR. Lihat keluarga, lampu balkon yang sedang ditangani, pengiriman dan saldo.'];
 return '<section class="panel monthly"><div class="panel-title"><div><div class="section-kicker">LATIHAN BULANAN · '+dateLabel(day)+'</div><h1>Q7A · '+E(db.units.find(u=>u.lot===lot).name)+'</h1><p>Bulan lalu sudah lunas. Meter sudah diisi Engineering. Periksa paket kebersihan dan tiga bon untuk Aqua, gas dan laundry.</p></div></div>'+
 '<div class="month-pad"><h2>'+next+'</h2><ol class="month-steps">'+steps.map((s,i)=>'<li class="'+(done[i]?'complete':'')+'">'+s+(done[i]?' <b>✓</b>':'')+'</li>').join('')+'</ol>'+
 '<div class="month-actions">'+roleBtn('fin','Buka tagihan Q7A',lot)+roleBtn('cs','Lihat Q7A sebagai TR',lot)+roleBtn('fin','Tagih semua unit')+'</div>'+
 '<details class="month-box"><summary>Periksa sumber biaya</summary><p>HK atau TR menyalin nomor bon fisik. Engineering mencatat meter listrik dan air. Buka kembali Finance untuk melihat hasilnya.</p><div class="month-actions">'+roleBtn('hk','Lihat bon HK & TR')+roleBtn('eng','Lihat meter Engineering')+'</div></details>'+
 '<p class="muted">Hanya simulasi di tab ini. Anda bisa berpindah peran kapan saja. Tidak ada pesan atau transaksi bank yang dikirim.</p></div></section>';
}
function search(rows,view){
 const q=normalizeCode(view.query);
 return rows.filter(r=>(view.filter==='all'||view.filter===r.group||view.filter==='issued'&&r.complete)&&(!q||unitSearch(r.unit,view.query)||normalizeCode(r.name).includes(q)||r.issued.some(i=>normalizeCode(i.recipient).includes(q))));
}
function listBody(db,period,E,view,rows){
 const found=search(rows,view), batch=found.filter(r=>r.group==='ready'&&!r.preview.reviewEarlier?.length);
 const issued=found.flatMap(r=>r.issued);
 return '<div class="month-actions month-bulk">'+
 (!usesReports(db)&&batch.length?act(E,'batch','Terbitkan '+batch.length+' unit siap · '+money(total(batch)),'',true):'')+
 (issued.length?act(E,'print-batch','Cetak '+issued.length+' invoice terbit'):'')+
 '<span>'+found.length+' unit ditampilkan</span></div>'+
 (found.length?'<div class="month-list">'+found.map(r=>{
   const p=r.preview;
   const info=r.group==='held'?r.reason:r.preview.reviewEarlier?.length?'Periksa layanan bulan sebelumnya':r.complete?r.issued.length+' invoice · sisa '+money(r.left):p.ready?
    ('IPL & utilitas'+(p.charges.length?' · '+p.charges.length+' layanan':'')+(p.penalty?' · denda':'')+(p.multiple?' · '+p.invoiceCount+' invoice':'')):r.reason;
   return '<button type="button" class="month-row" data-monthly="lot" data-key="'+E(r.lot)+'"><strong>'+E(r.lot)+'</strong><span>'+E(r.name)+'<small>'+E(info)+'</small></span>'+
      showStatus(r,E)+'<strong class="month-money">'+(r.total===null?'—':money(r.total))+'</strong></button>';
 }).join('')+'</div>':'<p class="month-pad">'+(view.filter==='held'&&!view.query?'Tidak ada unit yang perlu diperiksa.':'Tidak ada unit yang cocok untuk pilihan ini.')+'</p>');
}
export function refreshList(db,period,E,view){
 document.getElementById('month-results').innerHTML=listBody(db,period,E,view,usesReports(db)?buildingRun(db,period).rows:routineRows(db,period));
}
function priorInfo(r,E){
 if(!r.prior.length)return '';
 return '<details class="month-box" open><summary>Saldo sebelumnya · '+money(sumDue(r.prior))+'</summary><p>Saldo tetap di invoice asal. Cetakan baru hanya mencantumkan saldo penanggung yang sama. Saldo dalam peninjauan dikecualikan.</p>'+
 r.prior.map(i=>line(E,i.name+' · '+i.party+' · '+i.number+(i.held?' · Ditinjau':''),i.amount)).join('')+'</details>';
}
function billCard(i,ui){
 const {E,db,role}=ui;
 const sent=i.delivery, training=ui.practiceMode&&normal(db)&&db.practice.period===i.period, due=outstanding(i);
 const transfer=exactTransfer(db,i,ui.actor,role)?.entry;
 const receipt=due===0&&db.payments.findLast(p=>p.invoice===i.id&&!p.voided);
 return '<section class="month-box"><div class="month-head"><h2>'+E(invoiceNumber(i))+'</h2><b>'+E(invoiceStatus(i))+'</b></div><p>'+E(i.recipient)+' · '+E(i.party||'Pemilik')+' · Jatuh tempo '+dateLabel(i.due)+'</p>'+
 '<details><summary>Rincian tagihan · '+money(i.total)+'</summary>'+lines(E,i)+(i.credited?line(E,'Nota kredit',-i.credited):'')+(i.paid?line(E,'Sudah dibayar',-i.paid):'')+'</details>'+
 '<div class="month-total">'+line(E,'Sisa tagihan ini',due)+'</div>'+
 '<p class="month-note">'+(sent?'Dicatat terkirim · '+E([sent.channel,sent.recipient,dateTimeLabel(sent.at),sent.actor].join(' · '))+'<br>Bukti kirim · '+E(sent.reference):
 'Sudah terbit. Pengiriman belum dicatat. Mencetak tidak mengubah status kirim.')+'</p>'+
 (transfer?'<p class="month-note">Mutasi cocok · '+E(transfer.reference)+' · '+dateLabel(transfer.date)+' · '+money(transfer.amount)+' · '+E(transfer.description)+'</p>':'')+
 '<div class="month-actions">'+act(E,'preview','Lihat invoice',i.id)+act(E,'print','Cetak / PDF',i.id)+
 (!sent?act(E,'send',training?'Simulasikan pengiriman':'Catat pengiriman',i.id,true):role==='master'?act(E,'retract','Koreksi catatan kirim',i.id):'')+
 (transfer?'<button type="button" class="button primary" data-monthly="settle" data-transfer="'+E(transfer.id)+'" data-key="'+E(i.id)+'">Cocokkan & lunasi</button>':
 due>0?act(E,'pay',training?'Simulasikan lunas':'Catat pelunasan',i.id,!!sent):'')+
 (receipt?'<button type="button" data-bank="receipt" data-bank-id="'+E(receipt.id)+'">Cetak kuitansi</button>':'')+
 '</div></section>';
}
function detailBody(r,ui){
 const {E,db,period}=ui;
 const p=r.preview, training=normal(db), cycle=billingCycle(period);
 const meter=db.meters.find(m=>m.lot===r.lot&&m.period===period);
 const sourceInfo='<details class="month-box"><summary>Jadwal & sumber biaya · Kirim paling lambat '+dateLabel(cycle.sendDue)+'</summary>'+
    '<p>Bon layanan dan meter '+dateLabel(cycle.start)+' – '+dateLabel(cycle.meterDue)+' · Parkir tambahan '+dateLabel(cycle.parkingStart)+' – '+dateLabel(cycle.parkingDue)+'</p>'+
    (meter?'<p>Meter '+dateLabel(meter.date)+' · '+E(meter.actor)+' · Listrik '+(meter.e0/100).toLocaleString('id-ID')+' → '+(meter.e1/100).toLocaleString('id-ID')+' kWh · Air '+(meter.w0/100).toLocaleString('id-ID')+' → '+(meter.w1/100).toLocaleString('id-ID')+' m³</p>':'<p>Menunggu meter Engineering.</p>')+
    '<div class="month-actions">'+nav('bons','Riwayat bon')+nav('meters','Riwayat meter')+'</div></details>';
 const preview=p.parts.map(part=>'<section class="month-box"><h2>'+E(part.name)+' · '+E(part.kind)+'</h2>'+
    lines(E,{...part,reading:p.reading,tariffs:p.tariffs,split:p.parts.length>1,charges:p.combined?p.charges:[]})+
    (p.multiple?line(E,'Subtotal',part.total):'')+'</section>').join('')+
    (!p.combined&&p.charges.length?'<section class="month-box"><h2>'+E(r.owner)+' · Layanan pemilik</h2>'+lines(E,{kind:'OT',charges:p.charges})+'</section>':'');
 const old=r.prior.filter(i=>!i.held&&p.parts.length===1&&p.parts[0].name===i.name&&p.parts[0].kind===i.party);
 const open=db.orders.filter(w=>w.lot===r.lot&&!w.closing&&w.type==='EX').length;
 return '<div class="month-pad"><div class="month-head"><div><h1>'+E(r.lot)+' · '+E(r.name)+'</h1><p>'+periodLabel(period)+(p.ready?' · Jatuh tempo '+dateLabel(p.due):'')+'</p></div>'+showStatus(r,E)+'</div>'+
   (p.reviewEarlier||[]).map(v=>'<p class="notice">'+E(v.count+' layanan '+periodLabel(v.period)+' belum masuk tagihan · '+v.reason)+' '+act(E,'prior','Buka bulan asal',v.period)+'</p>').join('')+
   (open?'<p class="muted">'+open+' WO masih berjalan dan belum ditagih.</p>':'')+
   (p.ready?(p.multiple?'<p class="notice">Ada beberapa penanggung atau bagian periode. Periksa '+p.invoiceCount+' invoice terpisah.</p>':'')+
     preview+priorInfo(r,E)+'<div class="month-total">'+line(E,'Tagihan baru',p.issueTotal)+
     (!p.multiple&&old.length?line(E,'Total dengan saldo sebelumnya',p.issueTotal+sumDue(old)):'')+'</div>'+
     '<div class="month-actions">'+act(E,'issue-print',p.multiple?'Terbitkan '+p.invoiceCount+' invoice & cetak / PDF':'Terbitkan & cetak / PDF',r.lot,true)+act(E,'issue','Terbitkan saja',r.lot)+'</div>':
     (r.complete?'':((r.pendingServices.length||p.charges.length)?'<section class="month-box"><h2>Layanan belum ditagih</h2>'+lines(E,{kind:'OT',charges:r.pendingServices.length?r.pendingServices:p.charges})+'</section>':'')+'<div class="notice"><b>'+E(r.reason)+'</b><div class="month-actions">'+
        (r.pendingServices.length?act(E,'separate','Tagih layanan susulan','ot'):'')+
        (r.missing.length===1?act(E,'separate','Periksa komponen tersisa',r.missing[0]):'')+
        (p.handoff?nav('bons','Riwayat bon')+nav('meters','Periksa meter'):/draf/i.test(r.reason)?nav('drafts','Buka draf'):/meter|SPV/i.test(r.reason)?nav('meters','Periksa meter'):nav('ipl','Penagihan terpisah'))+'</div></div>')+
      r.issued.map(i=>billCard(i,ui)).join('')+priorInfo(r,E))+
    '<div class="month-actions">'+act(E,'back','Semua unit')+
    (training?roleBtn('cs','Lihat sebagai TR',E(r.lot)):'')+
    (r.issued.length||r.prior.length?nav('bank','Cocokkan transfer')+nav('debtor','Daftar Invoice'):'')+'</div>'+sourceInfo+'</div>';
}
export function monthlyPanel(ui){
 const {db,period,E,monthView:view}=ui;
 if(view.lot){
   const row=(usesReports(db)?buildingRun(db,period).rows.find(r=>r.lot===view.lot):null)||routineRows(db,period,view.lot)[0];
   if(row)return '<section class="panel monthly">'+detailBody(row,ui)+'</section>';
 }
 const plan=usesReports(db)?buildingRun(db,period):null;
 const rows=plan?.rows||routineRows(db,period);
 view.runToken=plan?.token;
 const groups=plan?['held','waiting','ready','issued','unsent','unpaid','paid','all']:['all','ready','unsent','unpaid','paid','split','held'];
 const intro=plan?rows.length+' unit · Periksa pengecualian sebelum menerbitkan tagihan.':'Pilih unit untuk melihat seluruh biaya. Penerbitan massal hanya mencakup unit siap dengan satu penerima.';
 return '<section class="panel monthly"><div class="panel-title"><div><h1>Tagihan bulanan</h1><p>'+intro+'</p></div></div>'+
 '<div class="month-pad">'+(plan?runSummary(plan,E):'')+'<div class="month-actions"><input aria-label="Cari unit atau nama" type="search" placeholder="Cari unit atau nama" id="month-query" value="'+E(view.query)+'">'+
 '<select aria-label="Status tagihan" id="month-filter">'+groups.map(k=>[k,title[k]]).map(([k,v])=>'<option value="'+k+'" '+(k===view.filter?'selected':'')+'>'+v+' ('+(k==='all'?rows:k==='issued'?rows.filter(r=>r.complete):rows.filter(r=>r.group===k)).length+')</option>').join('')+'</select></div>'+
 '<div id="month-results">'+listBody(db,period,E,view,rows)+'</div></div></section>';
}

const confirmField=(label)=>'<label class="check-option wide"><input type="checkbox" required name="confirm">'+label+'</label>';
export async function monthlyAction(data,ui){
 const {db,period,actor,role,monthView:view,modal,E,detail,select,input,dateField,finish,redraw,printInvoice}=ui;
 if(!['fin','master'].includes(role))throw Error('Hanya Finance atau GM.');
 const {monthly:a,key}=data;
 if(a==='print-building'){
   const issued=buildingRun(db,period).complete.flatMap(r=>r.issued);
   if(!issued.length)throw Error('Belum ada invoice selesai.');
   return printInvoice(issued[0],issued.map(i=>invoicePrint(db,i,E)).join(''));
 }
 if(a==='building')return ui.issueWhole(view.runToken);
 if(a==='filter'&&Object.hasOwn(title,key)){
   view.filter=key;view.query='';return redraw();
 }
 if(a==='lot'||a==='back'){
   view.lot=a==='lot'?key:'';
   return redraw();
 }
 if(a==='prior')return ui.changePeriod(key);
 if(a==='separate')return ui.openComponent(view.lot,key);
 if(a==='batch'||a==='print-batch'){
   if(usesReports(db)&&a==='batch')throw Error('Gunakan penerbitan gedung di Tagihan bulanan.');
   const found=search(usesReports(db)?buildingRun(db,period).rows:routineRows(db,period),view);
   if(a==='print-batch'){
     const issued=found.flatMap(r=>r.issued);
     if(!issued.length)throw Error('Tidak ada invoice aktif.');
     return printInvoice(issued[0],issued.map(i=>invoicePrint(db,i,E)).join(''));
   }
   const chosen=found.filter(r=>r.group==='ready'&&!r.preview.reviewEarlier?.length);
   if(!chosen.length)throw Error('Tidak ada unit siap.');
   return modal('Terbitkan '+chosen.length+' invoice · '+periodLabel(period),
     detail('Tagihan baru',money(total(chosen)))+detail('Unit lain dalam daftar yang dilewati',String(found.length-chosen.length))+
     '<div class="wide month-review">'+chosen.map(r=>line(E,r.lot+' · '+r.name,r.total)).join('')+'</div>'+
     '<p class="wide">Setelah terbit, kirim dokumen sesuai penerimanya dan catat pengiriman masing-masing.</p>',async()=>{
       const issued=issueMonthly(db,period,chosen,actor,role);
       for(const i of issued)invoicePrint(db,i,E);
       view.filter='all';
       return finish(issued.length+' invoice terbit. Pengiriman belum dicatat.');
     },'Terbitkan '+chosen.length+' invoice');
 }
 if(a==='issue'||a==='issue-print'){
   if(key!==view.lot)throw Error('Periksa unit yang dipilih.');
   const row=routineRows(db,period,key)[0];
   if(!row?.preview.ready)throw Error('Unit tidak lagi siap ditagih.');
   return ui.issueAndSave(row,a==='issue-print');
 }
 const i=db.invoices.find(b=>b.id===key&&!b.voided);
 if(!i)throw Error('Pilih invoice aktif.');
 if(a==='print')return printInvoice(i);
 if(a==='preview')return ui.preview(i);
 const demo=!data.manual&&ui.practiceMode&&normal(db)&&db.practice.period===i.period;
 if(a==='settle')return ui.quickFinance(a,i.id,data.transfer);
 if(demo&&(a==='send'||a==='pay'))return ui.quickFinance(a,i.id);
 const identity=detail('Unit dan penerima',i.lot+' · '+i.recipient)+detail('Invoice',invoiceNumber(i));
 if(a==='send'){
   if(i.delivery)throw Error('Pengiriman sudah tercatat.');
   return modal('Catat pengiriman',identity+
    select('channel','Cara pengiriman',['WhatsApp','Email','Diserahkan langsung','Kurir'],'WhatsApp')+
    input('reference','Referensi bukti kirim','',{required:true,attrs:'minlength="3" maxlength="120" placeholder="Mis. nomor tanda terima"'})+
    '<p class="wide">'+'Kirim invoice lebih dahulu di luar aplikasi. Gunakan data fiktif pada demo publik.'+' TR dapat melihat petugas, waktu pencatatan dan cara kirim.</p>'+
    confirmField('Saya sudah mengirim invoice ke penerima di atas.'),v=>{
      markDelivered(db,key,{...v,recipient:i.recipient,confirmed:v.confirm==='on'},actor,role);
      return finish('Pengiriman '+invoiceNumber(i)+' dicatat dan dapat dilihat TR.');
    },'Simpan pengiriman');
 }
 if(a==='retract'&&role==='master'){
   return modal('Koreksi catatan kirim',identity+ui.textarea('reason','Alasan koreksi','',true),v=>{
     retractDelivery(db,key,v.reason,actor,role);
     return finish('Catatan kirim dikoreksi. Riwayat tersimpan.');
   },'Batalkan catatan kirim');
 }
 if(a==='pay'){
   const due=outstanding(i);
   return modal('Pelunasan '+i.lot,identity+detail('Jumlah pelunasan',money(due))+
    dateField('date','Tanggal bayar',dateLabel(asOf(db)))+
    input('reference','Referensi pembayaran','',{wide:true,required:true,attrs:'maxlength="120"'})+
    '<p class="wide">Hanya untuk pelunasan satu invoice. Gunakan Rekonsiliasi bank jika transfer sudah diimpor, mencakup saldo lain, atau jumlahnya berbeda.</p>'+
    confirmField('Saya sudah memeriksa uang masuk dan nominalnya sesuai.'),v=>{
      payFull(db,key,due,{...v,verified:v.confirm==='on'},actor,role);
      return finish(i.lot+' lunas · '+money(due)+'. Kuitansi siap dicetak.');
    },'Catat lunas');
 }
}
