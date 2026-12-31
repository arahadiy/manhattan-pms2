import {monthlyPanel} from './monthly-ui.mjs';
import {money,dateJakarta,dateKey,dateTimeLabel} from './domain.mjs';
import {dateLabel,periodLabel,currentPeriod,coversComponent,postSupplement} from './operations.mjs';
import {bankPanel,handleBank} from './bank-ui.mjs';
import {bankPending} from './bank.mjs';
import {collectionPanel,reportPanel,handleCollection} from './collections-ui.mjs';
import {collectionRows,monthlyReport} from './collections.mjs';
import {reviewPeriod,closure,closePeriod,requestReopen,decideReopen} from './periods.mjs';
import {configurePenalty,penaltyLines} from './penalties.mjs';
import {invoiceNumber} from './invoice-print.mjs';

export const financePages=[['finance','Ringkasan Finance'],['monthly','Tagihan bulanan'],['bank','Rekonsiliasi bank'],['collect','Tunggakan'],['fees','Denda & invoice'],['reports','Laporan bulanan'],['closing','Tutup buku']];
const button=(id,label,primary=false)=>'<button type="button" data-fin="'+id+'" class="button '+(primary?'primary':'')+'">'+label+'</button>';
const link=(screen,label)=>'<button type="button" data-screen="'+screen+'">'+label+'</button>';
const tile=(screen,title,value,help)=>'<button type="button" class="stat" data-screen="'+screen+'"><span>'+title+'</span><strong>'+value+'</strong><small>'+help+'</small></button>';
const modes={off:'Nonaktif',first:'Hanya tahap I · 5%',difference:'Selisih hingga 5%, 7%, 10% (batas total)',each:'Tambahan per tahap · 5% + 7% + 10%'};
export function financeHome(db,period){
 const report=monthlyReport(db,period), bank=bankPending(db), overdue=collectionRows(db);
 const pending=(db.monthLocks||[]).filter(x=>x.pending).length;
 const proposals=db.approvals.filter(x=>x.status==='Menunggu').length;
 const drafts=db.drafts.filter(x=>!x.voided&&!x.postedAt&&x.period===period).length;
 return '<div class="desk"><h2>Keuangan · '+periodLabel(period)+'</h2><div class="stats-grid">'+
   tile('monthly','Tagihan bulanan',money(report.billed),report.count+' terbit · '+db.invoices.filter(i=>!i.voided&&i.period===period&&!i.delivery).length+' tanpa catatan kirim')+
   tile('bank','Cocokkan transfer',bank.filter(x=>!x.lot).length,'Belum dicocokkan · semua periode')+
   tile('collect','Tagih tunggakan',money(report.overdue),overdue.length+' invoice · '+overdue.filter(x=>x.broken).length+' lewat janji')+
   tile('reports','Pembayaran tercatat',money(report.collected),'Lihat laporan bulanan')+
   tile('approvals','Persetujuan GM',proposals,'Koreksi menunggu keputusan')+
   tile('closing','Tutup buku',closure(db,period)?'Ditutup':'Terbuka',pending+' permintaan buka kembali')+
   '</div><div class="fin-links">'+link('we','Tagihan listrik & air')+link('drafts','Periksa draf ('+drafts+')')+link('debtor','Cetak invoice')+link('payments','Kuitansi')+
   link('fees','Denda & invoice')+link('accounts','Saldo per unit')+'</div></div>';
}
function feesPanel(db,period,E,role){
 const p=db.penaltyPolicy, on=p?.enabled;
 const fees=penaltyLines(db,period,null,true);
 const issued=new Set(db.invoices.filter(i=>!i.voided&&i.period===period&&coversComponent(i,'ipl')).map(i=>i.lot));
 const total=fees.reduce((n,i)=>n+i.amount,0);
 return '<section class="panel"><div class="panel-title"><div><h1>Denda keterlambatan</h1><p>'+
 (on?E(modes[p.mode])+' · berlaku mulai '+periodLabel(p.start)+' · '+(p.base==='ipl'?'Sisa IPL':'Sisa pokok MC')+' · tahap pada bulan ke-'+p.stages.join(', '):
 'Simulasi 5% dari sisa IPL. Denda tidak masuk invoice sampai GM mengaktifkan aturan.')+
 '</p></div>'+(role==='master'?button('settings','Atur denda',true):'')+'</div>'+
 '<div class="desk"><h2>'+fees.length+' calon denda · '+money(total)+'</h2><p>Bulan pertama dihitung setelah bulan jatuh tempo. Pembayaran dan kredit mengurangi pokok terlebih dahulu. Tidak ada bunga atas denda. Invoice dalam sengketa atau koreksi ditunda.</p>'+
 '<p>Denda mengikuti pemilik atau penyewa yang sama saat tagihan IPL terbit. Jika IPL sudah terbit, gunakan tagihan susulan. Saldo lama tetap di invoice asal.</p>'+
 (fees.length?'<div class="grid-scroll"><table class="invoice-lines"><thead><tr><th>Unit</th><th>Invoice asal</th><th>Penanggung</th><th>Tahap</th><th>Dasar</th><th>Denda</th><th>Penerbitan</th></tr></thead><tbody>'+
 fees.map(x=>'<tr><td>'+E(x.lot)+'</td><td>'+E(x.sourceNumber||invoiceNumber({id:x.sourceId}))+'</td><td>'+E(x.name)+'</td><td>'+x.stage+' · '+x.rate+'%</td><td>'+money(x.base)+'</td><td>'+money(x.amount)+'</td><td>'+
 (!on?'Simulasi':closure(db,period)?'Periode ditutup':issued.has(x.lot)?button('fee-'+E(x.sourceId),'Terbitkan susulan'):'Bersama IPL')+'</td></tr>').join('')+'</tbody></table></div>':'')+
 '</div><div class="desk"><h2>Format invoice Manhattan</h2><p>Pilih unit di Tagihan bulanan, lalu Terbitkan & cetak. Untuk salinan tanpa menerbitkan ulang, pilih Cetak Invoice di Daftar Invoice.</p><div class="fin-links">'+link('debtor','Daftar Invoice')+button('sample','Lihat contoh invoice')+(role==='master'?button('footer','Atur kontak demo'):'')+'</div></div></section>';
}
function closingPanel(db,period,E,role){
 const closed=closure(db,period), {checks,snapshot}=reviewPeriod(db,period), s=closed?.snapshot||snapshot;
 const pending=(db.monthLocks||[]).filter(r=>r.pending);
 const current=period>=currentPeriod();
 return '<section class="panel"><div class="panel-title"><div><h1>Tutup buku · '+periodLabel(period)+'</h1><p>'+
 (closed?'Ditutup oleh '+E(closed.actor)+' · '+dateTimeLabel(closed.at):'Periode terbuka. Periksa tagihan, mutasi dan koreksi sebelum menutup.')+
 '</p></div></div><div class="desk"><div class="stats-grid">'+Object.entries({'Invoice terbit':s.billed,'Pembayaran':s.payments,'Nota kredit':s.credits,'Transfer bank':s.bank}).map(([label,n])=>'<div class="stat">'+label+'<strong>'+money(n)+'</strong></div>').join('')+'</div>'+
 '<p>Tagihan dan transaksi di bulan tertutup terkunci. Pembayaran baru untuk piutang lama tetap dapat dicatat pada tanggal yang terbuka.</p>'+
 (closed?closed.pending?'<p class="notice">Permintaan Finance · '+E(closed.pending.reason)+'</p>'+(role==='master'?button('approve','Setujui pembukaan',true)+' '+button('reject','Tolak'):'Menunggu GM'):
 role==='fin'?button('reopen','Ajukan buka kembali'):'Untuk membuka kembali, Finance harus mengajukan permintaan.':
 (checks.length?'<p class="notice warn">'+E(checks.join(' · '))+'</p>':'')+
 (current?'<p class="notice">Tutup buku tersedia setelah bulan berakhir.</p>':checks.length?'':button('lock','Tutup bulan ini',true)))+
 '</div><div class="desk"><h2>Menunggu GM · semua periode</h2><div class="fin-links">'+(pending.map(r=>button('month-'+r.period,periodLabel(r.period))).join('')||'Tidak ada pengajuan.')+
 '</div></div><div class="desk"><h2>Riwayat</h2>'+db.audit.filter(x=>x.entity===period&&x.event.includes('buku')).reverse().map(x=>'<p>'+E([dateTimeLabel(x.at),x.event,x.actor,x.reason].join(' · '))+'</p>').join('')+'</div></section>';
}
export function financePage(screen,ui){
 const {db,E,period,role}=ui;
 const body=()=>{switch(screen){
   case 'monthly':return monthlyPanel(ui);
   case 'finance':return '<section class="panel">'+financeHome(db,period)+'</section>';
   case 'collect':return collectionPanel(db,E,period);
   case 'reports':return reportPanel(db,E,period);
   case 'bank':return bankPanel(db,E,period);
   case 'fees':return feesPanel(db,period,E,role);
   case 'closing':return closingPanel(db,period,E,role);
 }};
 return '<div class="fin-wrap"><div class="panel table-tools">'+(screen==='collect'?'': '<label>Periode <input id="fin-period" type="month" min="2000-01" max="2099-12" value="'+E(period)+'"></label>')+
 '<label class="fin-page-select">Menu Finance<select id="fin-page">'+
 financePages.map(([id,title])=>'<option value="'+id+'"'+(id===screen?' selected':'')+'>'+E(title)+'</option>').join('')+
 '</select></label>'+
 financePages.map(([id,title])=>'<button type="button" data-screen="'+id+'" '+(id===screen?'class="primary" aria-current="page"':'')+'>'+title+'</button>').join('')+
 '</div>'+body()+'</div>';
}
export async function financeAction(dataset,ui){
 const {db,actor,role,period,modal,input,select,detail,textarea,finish,printInvoice}=ui;
 if(dataset.collect==='remind'&&role==='cs')return handleCollection('remind',dataset.collectId,ui);
 if(!['fin','master'].includes(role))throw Error('Hanya Finance atau GM.');
 if(dataset.bank)return handleBank(dataset.bank,dataset.bankId,ui);
 if(dataset.collect)return handleCollection(dataset.collect,dataset.collectId,ui);
 const a=dataset.fin;
 if(a==='sample')return ui.preview({lot:'Q8A',period,id:'MC-'+period.replace('-','')+'-0001',recipient:'Penghuni Demo',kind:'MC',due:period+'-20',
  IPL:2100000,electricity:17000,pju:1700,tariffs:{ppju:10,electricity:1700},reading:{e0:12000,e1:13000},total:2223700,
  penalties:[{amount:105000,stage:1,period:priorMonth(period),sourceId:'MC-'+priorMonth(period).replace('-','')+'-0001'}]});
 if(a.startsWith('month-'))return ui.changePeriod(a.slice(6));
 if(a.startsWith('fee-')){
   const line=penaltyLines(db,period).find(x=>x.sourceId===a.slice(4));
   if(!line)throw Error('Muat ulang daftar denda.');
   return modal('Denda susulan',detail('Invoice asal',line.sourceId)+detail('Unit',line.lot)+detail('Penanggung',line.name)+detail('Denda',money(line.amount)),async()=>{
     const inv=postSupplement(db,period,line.sourceId,JSON.stringify(line),actor,role);
     await finish('Invoice susulan '+inv.id+' terbit.');
     await printInvoice(inv);
   },'Terbitkan & cetak');
 }
 if(a==='footer'&&role==='master'){
   const prefs=db.invoiceSettings||{};
   return modal('Informasi cetak · demo publik','<p class="notice wide">Gunakan kontak dan rekening fiktif saja. Tanda tangan dikosongkan.</p>'+
    [['phone','Telepon',56],['bank','Keterangan rekening',100],['whatsapp','WhatsApp',24]].map(([k,label,n])=>input(k,label,prefs[k],{wide:true,attrs:'maxlength="'+n+'"'})).join(''),v=>{
     db.invoiceSettings={phone:v.phone,bank:v.bank,whatsapp:v.whatsapp};
     db.audit.push({actor,at:new Date().toISOString(),entity:period,event:'kontak cetak invoice'});
     return finish('Kontak demo tersimpan.');
   });
 }
 if(a==='settings'&&role==='master'){
   const p=db.penaltyPolicy;
   return modal('Atur denda · GM','<p class="notice wide">Invoice contoh mencantumkan 5%, 7%, 10%. Pastikan dasar, urutan dan waktu tiap tahap sesuai kebijakan gedung sebelum mengaktifkan.</p>'+
     '<p class="wide"><b>Batas total</b> menagih selisih hingga 5%, 7%, lalu 10%. <b>Tambahan per tahap</b> menagih 5%, lalu 7% dan 10% lagi.</p>'+
     select('mode','Cara menghitung',Object.entries({...modes,difference:'Batas total',each:'Tambahan per tahap'}),p?.mode||'off')+select('base','Dasar per invoice MC',[['ipl','Sisa IPL'],['principal','Sisa pokok tanpa denda']],p?.base||'ipl')+
     input('start','Mulai berlaku',p?.start||period,{type:'month',required:true})+detail('Tahap I · 5%','Bulan pertama setelah bulan jatuh tempo')+
     input('second','Tahap II · 7% pada bulan ke-',p?.stages[1]||2,{type:'number',required:true})+
     input('third','Tahap III · 10% pada bulan ke-',p?.stages[2]||3,{type:'number',required:true})+
     textarea('reason','Alasan atau acuan kebijakan','',true)+'<label class="wide check-option"><input name="confirm" type="checkbox"> Saya sudah memeriksa dasar dan tahapan denda.</label>',
     v=>{configurePenalty(db,v,actor,role);return finish('Aturan tersimpan. Periksa ulang draf sebelum menerbitkan.');});
 }
 const titles={lock:'Tutup bulan ini',reopen:'Ajukan buka kembali',approve:'Setujui pembukaan',reject:'Tolak pengajuan'};
 if(!Object.hasOwn(titles,a))return;
 return modal(titles[a]+' · '+periodLabel(period),textarea('reason','Alasan atau catatan pemeriksaan','',true),v=>{
   if(a==='lock')closePeriod(db,period,v.reason,actor,role);
   else if(a==='reopen')requestReopen(db,period,v.reason,actor,role);
   else decideReopen(db,period,a==='approve',v.reason,actor,role);
   return finish('Tersimpan · '+titles[a]+' · '+periodLabel(period));
 },titles[a]);
}
function priorMonth(p){
 const d=new Date(p+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7);
}
