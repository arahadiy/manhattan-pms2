import {closure} from './periods.mjs';
import {requestCorrection} from './approvals.mjs';
import {registerStatus,cancelBlankBon,setBookRange} from './bon-register.mjs';
import {practiceMatch} from './building-practice.mjs';
import {bonKey,isoDay} from './cycle.mjs';
import {dateJakarta,dateKey,money} from './domain.mjs';
import {dateLabel,periodLabel,normalizeCode} from './operations.mjs';
import {invoiceNumber} from './invoice-print.mjs';
import {saveBon,bonRows,bonCatalog,bonPeriod,bonWindow} from './bon.mjs';

const visible=role=>['hk','cs','fin','master'].includes(role);
const writable=ui=>['hk','cs'].includes(ui.role)&&ui.mayEnter!==false;
const addButton='<button type="button" class="primary" data-bon="new">Catat bon</button>';
const formatQty=n=>Number(n).toLocaleString('id-ID',{maximumFractionDigits:2});
function serviceDates(period){
  const {start,end}=bonWindow(period);
  return dateLabel(start)+' – '+dateLabel(end);
}
function windowLabel(period){
  return serviceDates(period)+' · Invoice '+periodLabel(period);
}

export function bonHome(ui){
  if(!writable(ui))return '';
  return '<section class="bon-home"><div><h2>Bon layanan</h2><p>Aqua, gas, laundry dan layanan lainnya</p></div>'+
    '<div class="bon-actions">'+addButton+'<button type="button" data-screen="bons">Riwayat bon</button></div></section>';
}

// A voided invoice reopens charges for billing, but its printed bon reference must stay intact.
function correctionCheck(db){
  const billed=new Set();
  for(const invoice of db.invoices)if(invoice.voided)for(const line of invoice.charges||[])billed.add(line.id);
  const assigned=new Set(db.practice?.building?.bons.map(b=>b.number));
  return b=>b.lines.length&&!assigned.has(b.number)&&b.lines.every(l=>!l.invoice&&!l.voided&&!billed.has(l.id));
}
function correctionAction(ui,action,id,period,label){
  if(ui.role!=='fin'||closure(ui.db,period))return '';
  const pending=ui.db.approvals.find(r=>r.status==='Menunggu'&&r.action===action&&r.payload.id===id&&r.payload.period===period);
  return pending?'<small>Menunggu persetujuan GM · '+ui.E(pending.id)+'</small>':
    '<button type="button" data-bon="'+action+'" data-key="'+ui.E(id)+'">'+label+'</button>';
}

function ticket(b,ui,correctable){
  const {E}=ui;
  const active=b.lines.filter(l=>!l.voided), billed=active.filter(l=>l.invoice);
  const tone=!active.length?'void':billed.length===active.length?'issued':'waiting';
  const row=l=>{
    const text=l.voided?'Dibatalkan':l.invoice?invoiceNumber({id:l.invoice}):'Belum ditagih';
    return '<div class="bon-item"><span>'+E(l.label)+'<small>'+E(formatQty(l.qty)+' '+l.quantityUnit)+' × '+
      money(l.rate)+' · '+E(text)+'</small>'+
      (l.voided&&l.voidReason?'<small class="bon-reason">Alasan pembatalan · '+E(l.voidReason)+(l.voidActor?' · Disetujui GM '+E(l.voidActor):'')+'</small>':'')+'</span><strong>'+(l.voided?'<s>'+money(l.total)+'</s>':money(l.total))+'</strong></div>';
  };
  return '<details class="bon-ticket"><summary><span><strong class="bon-number">'+E(b.number)+'</strong><small>'+E(dateLabel(b.date))+'</small></span>'+
    '<span><b>'+(b.lot?'Unit '+E(b.lot):'Tanpa unit')+'</b><small>Invoice '+E(periodLabel(b.period))+'</small></span>'+
    '<span class="bon-badge '+tone+'">'+E(b.status)+'</span><strong class="bon-price">'+money(b.total)+'</strong></summary>'+
    '<div class="bon-detail">'+b.lines.map(row).join('')+
    (b.reason?'<p class="bon-reason"><b>Alasan pembatalan</b> · '+E(b.reason)+'</p>':'')+
    '<p>Dicatat oleh '+E(b.actor)+' · '+E(b.role==='hk'?'Housekeeping':b.role==='cs'?'TR':b.role)+'</p>'+
    (correctable?.(b)?correctionAction(ui,'bon-number',b.id,b.period,'Ajukan koreksi nomor'):'')+'</div></details>';
}

const perPage=25;
function history(items,view,ui){
  const {E}=ui;
  const text=String(view.query||'').trim().toLowerCase(), lot=normalizeCode(text);
  const found=items.filter(b=>(!view.period||b.period===view.period)&&(!view.status||b.status===view.status)&&
    (!text||b.number.toLowerCase().includes(text)||lot&&normalizeCode(b.lot).includes(lot)||
      b.reason?.toLowerCase().includes(text)||b.lines.some(l=>l.voidReason?.toLowerCase().includes(text))))
    .sort((a,b)=>b.date.localeCompare(a.date));
  const pages=Math.ceil(found.length/perPage);
  const page=Math.max(1,Math.min(pages,Number(view.page)||1));
  const selected=found.slice((page-1)*perPage,page*perPage);
  const correctable=ui.role==='fin'?correctionCheck(ui.db):null;
  const btn=(n,title)=>'<button type="button" data-bon="page" data-key="'+n+'">'+title+'</button>';
  return '<div class="bon-count"><span role="status">'+found.length+' bon'+(view.period?' · '+windowLabel(view.period):'')+'</span>'+
    (pages>1?'<div class="bon-actions">'+(page>1?btn(page-1,'Sebelumnya'):'')+page+' / '+pages+
      (page<pages?btn(page+1,'Berikutnya'):'')+'</div>':'')+'</div>'+
    (selected.length?selected.map(b=>ticket(b,ui,correctable)).join(''):'<p class="bon-empty">'+
      (items.length?'Tidak ada bon yang cocok.':'Belum ada bon layanan.')+'</p>');
}

const asNumber=value=>Number(String(value).replace(',','.'));
function slip(db,t,E){
  const item=db.items.find(i=>i.code===t.code);
  return '<span><strong>Unit '+E(t.lot)+'</strong> · '+E(dateLabel(t.date))+'</span>'+
    '<b>Bon '+E(t.number)+'</b><span>'+E(item?.description||t.code)+' · '+E(formatQty(asNumber(t.qty)))+' '+E(item?.quantityUnit)+'</span>';
}
function practiceBons(ui){
  const {db,E,period}=ui, tasks=db.practice?.building?.bons;
  if(!tasks||!writable(ui)||db.practice.period!==period)return '';
  const cards=tasks.map((t,n)=>{
    const state=practiceMatch(db,'hk',t);
    const contents=slip(db,t,E);
    if(state==='done')return '<div class="bon-slip complete">'+contents+'<strong>✓ Tercatat</strong></div>';
    if(state==='wrong')return '<div class="bon-slip wrong">'+contents+'<strong>Periksa bon bersama Finance</strong></div>';
    return '<button type="button" class="bon-slip" data-bon="task" data-key="'+n+'">'+contents+'<strong>Catat bon →</strong></button>';
  });
  return '<section class="bon-exercise"><h2>Bon fisik latihan</h2><p>Pilih bon mana saja. Unit dan tanggal mengikuti bon. Salin nomor persis, pilih layanan dan isi jumlahnya.</p>'+
    '<div class="input-tasks">'+cards.join('')+'</div></section>';
}

// During practice validate the source slip before the real write, including
// submissions from the ordinary entry screen and TR's unit profile.
export function submitBon(db,entry,actor,role,task){
  const tasks=db.practice?.building?.bons;
  if(tasks){
    const unit=normalizeCode(entry.lot);
    const reference=tasks.find(t=>bonKey(t.number)===bonKey(entry.number));
    const pending=tasks.find(t=>normalizeCode(t.lot)===unit&&practiceMatch(db,'hk',t)!=='done'&&
      entry.lines.some(l=>l.code===t.code));
    const expected=task||reference||pending;
    if(expected){
      if(unit!==normalizeCode(expected.lot))throw Error('Bon latihan '+expected.number+' untuk unit '+expected.lot+'. Periksa nomor unit.');
      if(isoDay(entry.date)!==expected.date)throw Error('Tanggal pada bon latihan ini '+dateLabel(expected.date)+'.');
      if(entry.number!==expected.number)throw Error('Salin nomor bon latihan persis seperti contoh, termasuk nol di depan dan tanda baca.');
      if(entry.lines.length!==1||entry.lines[0].code!==expected.code||asNumber(entry.lines[0].qty)!==asNumber(expected.qty))
        throw Error('Cocokkan jenis layanan dan jumlah dengan bon latihan '+expected.number+'.');
    }
  }
  return saveBon(db,entry,actor,role);
}

const managesBook=ui=>ui.role==='hk'&&writable(ui);
const sequenceLabel=(first,last,E)=>first===last?E(first):E(first)+' – '+E(last);
const monthFixed=ui=>!!ui.db.practice?.building;
const numberAttrs='maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false"';

function registerPanel(ui){
  const {db,E,period}=ui;
  const book=registerStatus(db,period);
  const closed=!!closure(db,period);
  const hk=managesBook(ui)&&!closed;
  const record=writable(ui)&&!closed;
  const caption=book.missing?formatQty(book.missing)+' nomor belum tercatat':book.issues.length?'Urutan perlu diperiksa':
    book.series.length?'Tidak ada celah dalam rentang':'Belum ada seri berurutan';
  // Keep the register's original index for the range dialog when surfacing gaps first.
  const ordered=book.series.map((row,key)=>({row,key})).sort((a,b)=>b.row.missing-a.row.missing);
  const selectMonth=monthFixed(ui)?'':'<div class="bon-actions"><input type="month" id="bon-book-month" aria-label="Bulan pemeriksaan bon" min="2000-01" max="2099-12" value="'+E(period)+'">'+
    '<button type="button" data-bon="month">Tampilkan</button></div>';
  const gap=({first,last,count},series)=>{
    const single=count===1, key=single?first:'';
    const task=series.missing===series.pending.length||single&&series.pending.includes(key);
    const actions=record&&!task?'<div class="bon-actions">'+
      '<button type="button" data-bon="gap" data-key="'+E(key)+'">Catat layanan</button>'+
      (hk?'<button type="button" data-bon="cancel" data-key="'+E(key)+'">Catat bon batal</button>':'')+'</div>':'';
    return '<div class="bon-gap"><b class="bon-number">'+sequenceLabel(first,last,E)+'</b>'+
      (single?'':'<span>'+formatQty(count)+' nomor</span>')+(task?'<span>Bon latihan</span>':'')+actions+'</div>';
  };
  const series=(r,i)=>{
    const differs=r.bookFirst!==r.first||r.bookLast!==r.last;
    const declared=r.declared?'Batas buku fisik'+(differs?' · '+sequenceLabel(r.bookFirst,r.bookLast,E):''):'Perkiraan dari catatan';
    const ranges=r.gaps.slice(0,5).map(g=>gap(g,r)).join('');
    const remaining=r.gaps.length>5?'<details><summary>Lihat '+(r.gaps.length-5)+' celah lainnya</summary>'+r.gaps.slice(5).map(g=>gap(g,r)).join('')+'</details>':'';
    return '<div class="bon-series"><div class="bon-book-head"><div><b class="bon-number">'+sequenceLabel(r.first,r.last,E)+'</b>'+
      '<small>'+declared+' · '+r.active+' aktif · '+r.cancelled+' batal</small></div>'+
      (hk?'<button type="button" data-bon="range" data-key="'+i+'">'+(r.declared?'Perluas rentang':'Cek batas fisik')+'</button>':'')+
      (r.declared?correctionAction(ui,'bon-range',r.bookFirst,period,'Koreksi batas'):'')+'</div>'+
      (r.gaps.length?'<div class="bon-gaps"><strong>Nomor yang perlu dicari</strong>'+ranges+remaining+'</div>':'')+'</div>';
  };
  return '<section class="bon-book" aria-label="Pemeriksaan nomor bon"><div class="bon-book-head"><div><h2>Urutan bon · Invoice '+E(periodLabel(period))+'</h2>'+
    '<small>'+E(serviceDates(period))+' · '+book.active+' aktif · '+book.cancelled+' batal</small></div>'+selectMonth+'</div>'+
    '<div class="bon-book-head"><strong class="'+(book.missing||book.issues.length?'bon-alert':'')+'">'+caption+'</strong>'+
    (closed?'<b>Buku ditutup</b>':hk?'<div class="bon-actions"><button type="button" data-bon="range">Atur rentang</button>'+
      '<button type="button" data-bon="cancel">Catat bon batal</button></div>':'')+'</div>'+
    book.issues.map(text=>'<p class="bon-alert">'+E(text)+'</p>').join('')+
    '<div class="bon-series-list">'+ordered.map(({row,key})=>series(row,key)).join('')+'</div>'+
    (book.untracked.length?'<details class="bon-alert"><summary>Periksa manual · '+book.untracked.length+' nomor tanpa urutan yang jelas</summary>'+
      '<p class="bon-number">'+book.untracked.map(E).join(' · ')+'</p></details>':'')+
    (book.pending.length?'<p>Nomor latihan yang belum dicatat · '+book.pending.map(E).join(' · ')+'. Gunakan bon fisik latihan.</p>':'')+
    (book.missing>book.pending.length?'<p>Cari nomor yang terlewat di buku fisik. Catat layanan sesuai tanggal pada bon atau catat alasan bila lembar itu batal.</p>':'')+
    '<p>Tanpa batas buku, sistem hanya mendeteksi celah di antara nomor tercatat. Untuk memeriksa awal dan akhir seri, HK perlu mengisi batas dari buku fisik.</p></section>';
}

function checkBookDate(date,period){
  const target=bonPeriod(date);
  if(period!==target)throw Error('Tanggal ini masuk invoice '+periodLabel(target)+'. Periksa tanggal atau ganti bulan pemeriksaan bon.');
}
function recordCancellation(ui,number=''){
  const {db,role,actor,period,modal,input,dateField,textarea,E,finish}=ui;
  if(!managesBook(ui))throw Error('Hanya HK yang dapat mencatat lembar bon batal.');
  if(closure(db,period))throw Error('Buku sudah ditutup.');
  return modal('Catat bon batal · '+periodLabel(period),
    '<p class="wide">Untuk lembar fisik rusak atau batal yang belum tercatat. Nomor tetap tersimpan tanpa biaya dan tidak bisa dipakai lagi. Koreksi bon yang sudah tercatat harus melalui Finance dan persetujuan GM.</p>'+
    input('number','Nomor bon fisik',number,{required:true,attrs:numberAttrs})+dateField('date','Tanggal pada bon','')+
    '<p class="wide bon-window">'+E(windowLabel(period))+'</p>'+
    input('lot','Unit (opsional)','',{wide:true,attrs:'list="cancel-lots" autocomplete="off"'})+
    '<datalist id="cancel-lots">'+db.units.map(u=>'<option value="'+E(u.lot)+'"></option>').join('')+'</datalist>'+
    textarea('reason','Alasan pembatalan (5–500 karakter)','',true),
    async v=>{
      checkBookDate(v.date,period);
      const saved=cancelBlankBon(db,{date:v.date,number:v.number,lot:v.lot,reason:v.reason},actor,role);
      Object.assign(ui.bonView,{page:1,query:saved.number,period:saved.period,status:''});
      await finish('Bon '+saved.number+' tercatat batal tanpa biaya untuk invoice '+periodLabel(saved.period)+'.');
    },'Simpan bon batal');
}
function enterRange(ui,key){
  const {db,role,actor,period,modal,input,E,finish}=ui;
  if(!managesBook(ui))throw Error('Hanya HK yang dapat mencatat batas buku bon.');
  if(closure(db,period))throw Error('Buku sudah ditutup.');
  const row=key!=null&&key!==''?registerStatus(db,period).series[Number(key)]:null;
  return modal('Rentang bon · '+periodLabel(period),
    '<p class="wide bon-window">'+E(windowLabel(period))+'</p>'+
    '<p class="wide">Salin nomor pertama dan terakhir yang dipakai dalam periode ini untuk satu seri, termasuk lembar batal. Contoh 0001/HK sampai 0050/HK.</p>'+
    (row?.declared?'<p class="wide">Batas tersimpan · '+sequenceLabel(row.bookFirst,row.bookLast,E)+'</p>':'')+
    input('first','Nomor pertama',row?.first||'',{required:true,attrs:numberAttrs})+
    input('last','Nomor terakhir',row?.last||'',{required:true,attrs:numberAttrs})+
    '<p class="wide muted">Satu rentang per seri per bulan. Batas yang disimpan hanya bisa diperluas. Periksa kembali nomor dan nol di depan.</p>',
    async v=>{
      setBookRange(db,{period,first:v.first,last:v.last},actor,role);
      await finish('Rentang bon tersimpan untuk invoice '+periodLabel(period)+'.');
    },'Simpan rentang');
}

function proposeCorrection(ui,action,key){
  const {db,role,actor,modal,input,textarea,E,finish}=ui;
  if(role!=='fin')throw Error('Hanya Finance yang dapat mengajukan koreksi.');
  const range=action==='bon-range';
  const row=range?registerStatus(db,ui.period).series.find(r=>r.declared&&r.bookFirst===key):bonRows(db).find(b=>b.id===key);
  if(!row||(!range&&!correctionCheck(db)(row)))throw Error('Pilih batas tersimpan atau bon aktif yang belum ditagih.');
  const period=range?ui.period:row.period;
  if(closure(db,period))throw Error('Buku sudah ditutup.');
  const before=range?sequenceLabel(row.bookFirst,row.bookLast,E):E(row.number)+' · Unit '+E(row.lot)+' · '+E(dateLabel(row.date));
  const field=(name,label,value)=>input(name,label,value,{wide:!range,required:true,attrs:numberAttrs});
  return modal((range?'Koreksi batas buku':'Koreksi nomor bon')+' · '+periodLabel(period),
    '<p class="wide bon-window">Saat ini · '+before+'</p>'+
    (range?field('first','Nomor pertama yang benar',row.bookFirst)+field('last','Nomor terakhir yang benar',row.bookLast):
      field('number','Nomor bon yang benar',row.number))+
    '<p class="wide muted">Salin persis dari buku fisik'+(range?' dalam seri yang sama':'')+'. Perubahan berlaku setelah disetujui GM.</p>'+
    textarea('reason','Alasan koreksi','',true),
    async v=>{
      const proposed=range?{first:v.first,last:v.last}:{number:v.number};
      const request=requestCorrection(db,action,{id:key,period,...proposed,reason:v.reason},actor,role);
      await finish('Pengajuan '+request.id+' menunggu persetujuan GM.');
    },'Ajukan ke GM');
}

export function bonPage(ui){
  const {db,role,E,bonView:view}=ui;
  if(!visible(role))return '';
  const rows=bonRows(db);
  const options=(values,current,label,fmt=String)=>'<option value="">'+label+'</option>'+
    [...new Set(values)].filter(Boolean).sort().reverse().map(v=>'<option value="'+E(v)+'"'+(v===current?' selected':'')+'>'+E(fmt(v))+'</option>').join('');
  return '<section class="panel bon-list"><div class="panel-title"><div><h1>Bon layanan</h1>'+
    '<p>Pilih nomor bon untuk melihat rincian. Perubahan bon yang sudah tercatat perlu diajukan Finance dan disetujui GM.</p></div>'+(writable(ui)?addButton:'')+'</div>'+
    practiceBons(ui)+registerPanel(ui)+'<div class="bon-filters"><label>Nomor, unit atau alasan<input type="search" id="bon-find" autocomplete="off" placeholder="Cari riwayat bon" value="'+E(view.query||'')+'"></label>'+
    '<label>Bulan riwayat<select id="bon-month">'+options([...rows.map(b=>b.period),ui.period,view.period],view.period,'Semua bulan',periodLabel)+'</select></label>'+
    '<label>Status<select id="bon-state">'+options([...rows.map(b=>b.status),view.status],view.status,'Semua status')+'</select></label>'+
    '<button type="button" data-bon="clear">Hapus filter</button></div>'+
    '<div id="bon-results">'+history(rows,view,ui)+'</div></section>';
}

function openTicket(ui,initialLot,task,gap){
  const {db,role,actor,modal,dialog,E,input,select,dateField,finish}=ui;
  if(!writable(ui))throw Error('Hanya Housekeeping atau TR yang dapat mencatat bon.');
  if(gap!==undefined&&closure(db,ui.period))throw Error('Buku sudah ditutup.');
  const practice=db.practice?.normal;
  const serviceDay=gap!==undefined?'':task?dateLabel(task.date):practice||db.practice?.building?dateLabel(bonWindow(db.practice.period).end):dateJakarta();
  const unit=task?.lot||initialLot||practice?.lot||'';
  const body=(task?'<div class="wide bon-slip example">'+slip(db,task,E)+'</div>':'')+
    input('lot','Unit',unit,{required:true,attrs:task?'readonly':'list="bon-lots" placeholder="Q7A" autocomplete="off"'})+
    dateField('date','Tanggal layanan',serviceDay)+
    '<datalist id="bon-lots">'+db.units.map(u=>'<option value="'+E(u.lot)+'"></option>').join('')+'</datalist>'+
    input('number','Nomor bon',gap||'',{wide:true,required:true,attrs:numberAttrs+' placeholder="Contoh 000123"'})+
    '<small class="wide">Salin persis dari bon fisik, termasuk nol di depan.</small>'+
    '<div class="wide bon-window" id="bon-window" aria-live="polite"></div>'+
    '<div class="wide" id="bon-lines"></div><small class="wide muted">Tarif contoh dapat diubah di Master Data.</small>'+
    '<div class="wide bon-sum"><button type="button" id="bon-add">Tambah layanan</button>'+
    '<div>Total bon <strong id="bon-total" aria-live="polite"></strong></div></div>';
  modal('Catat bon layanan',body,async values=>{
    const lines=lineRows().map(row=>({code:row.querySelector('select').value,qty:row.querySelector('input').value}));
    if(gap!==undefined)checkBookDate(values.date,ui.period);
    const result=submitBon(db,{lot:values.lot,number:values.number,date:values.date,lines},actor,role,task);
    if(!monthFixed(ui)&&document.getElementById('bon-book-month'))ui.setBonPeriod?.(result.period);
    Object.assign(ui.bonView,{page:1,query:'',period:result.period,status:''});
    await finish('Bon '+result.number+' · '+result.lot+' · '+money(result.total)+' tersimpan untuk invoice '+periodLabel(result.period)+'.');
  },'Simpan bon');
  const form=dialog.querySelector('form');
  const lot=form.elements.namedItem('lot'), date=form.elements.namedItem('date');
  const host=form.querySelector('#bon-lines'), add=form.querySelector('#bon-add');
  if(task){date.readOnly=true;add.hidden=true;}
  const periodHint=form.querySelector('#bon-window'), total=form.querySelector('#bon-total');
  let index=0;
  const lineRows=()=>[...host.querySelectorAll('.bon-entry')];
  // Keep the service name short. Show its unit with the quantity and rate.
  const services=bonCatalog(db,'');
  const names=new Set(), repeated=new Set();
  const choices=services.map(c=>{
    const title=c.description.replace(/ \(demo\)$/i,'');
    if(names.has(title))repeated.add(title);
    names.add(title);
    return [c.code,title];
  }).map(([code,title])=>[code,repeated.has(title)?title+' · '+code:title]);
  function refresh(){
    const day=dateKey(date.value);
    try{periodHint.textContent=day?windowLabel(bonPeriod(day)):'Isi tanggal lengkap untuk melihat bulan invoice.';}
    catch{periodHint.textContent='Periksa tanggal layanan.';}
    const unit=db.units.find(u=>normalizeCode(u.lot)===normalizeCode(lot.value));
    const catalog=unit?bonCatalog(db,unit.lot):[];
    const rows=lineRows(), selected=rows.map(row=>row.querySelector('select').value);
    let amount=0, complete=true;
    for(const [i,row] of rows.entries()){
      const item=row.querySelector('select'), qty=row.querySelector('input');
      const current=catalog.find(c=>c.code===item.value);
      for(const option of item.options)option.disabled=!!option.value&&!option.selected&&selected.includes(option.value);
      const service=current||services.find(c=>c.code===item.value);
      const label=qty.closest('label').querySelector('span');
      label.firstChild.textContent=service?'Jumlah ('+service.quantityUnit+') ':'Jumlah ';
      const rated=Number.isSafeInteger(current?.price)&&current.price>0;
      const kg=current?.quantityUnit?.toLowerCase()==='kg';
      qty.inputMode=kg?'decimal':'numeric';
      qty.placeholder=kg?'1,25':'1';
      const raw=qty.value.trim().replace(',','.'), n=Number(raw);
      const valid=(kg?/^\d+(?:\.\d{1,2})?$/:/^\d+$/).test(raw)&&n>0&&n<=1000;
      const subtotal=valid&&rated?Math.round(n*current.price):null;
      if(subtotal==null)complete=false;
      else amount+=subtotal;
      row.querySelector('.bon-rate').textContent=!unit?'Pilih unit untuk melihat harga.':!item.value?'Pilih layanan.':
        !rated?'Tarif belum tersedia. Hubungi Master.':money(current.price)+' / '+current.quantityUnit+(kg?' · Maks. 2 desimal':'');
      row.querySelector('.bon-price').textContent=subtotal==null?'—':money(subtotal);
      const remove=row.querySelector('button');
      remove.hidden=rows.length===1;
      remove.setAttribute('aria-label','Hapus layanan '+(i+1));
    }
    add.disabled=rows.length>=Math.min(20,choices.length);
    total.textContent=complete?money(amount):'—';
  }
  function append(){
    const id=++index;
    host.insertAdjacentHTML('beforeend','<div class="bon-entry">'+select('item'+id,'Layanan',[['','Pilih layanan'],...choices])+
      input('qty'+id,'Jumlah',task?'':'1',{required:true,attrs:'inputmode="numeric" autocomplete="off"'})+
      '<button type="button" class="danger">Hapus</button><span class="bon-rate"></span><strong class="bon-price"></strong></div>');
    const row=host.lastElementChild;
    row.querySelector('button').onclick=()=>{row.remove();refresh();add.focus();};
    refresh();
    if(id>1)row.querySelector('select').focus();
  }
  add.onclick=append;
  form.addEventListener('input',e=>{
    if(e.target===date)queueMicrotask(refresh);
    else if(e.target===lot||host.contains(e.target))refresh();
  });
  form.addEventListener('change',refresh);
  append();
  (unit?form.elements.namedItem('number'):lot).focus();
}

export function bonAction({bon,key},ui){
  if(!visible(ui.role))throw Error('Akses bon tidak tersedia.');
  if(bon==='bon-number'||bon==='bon-range')return proposeCorrection(ui,bon,key);
  if(bon==='cancel')return recordCancellation(ui,key);
  if(bon==='range')return enterRange(ui,key);
  if(bon==='gap')return openTicket(ui,'',null,key||'');
  if(bon==='month'&&!monthFixed(ui)){
    const target=document.getElementById('bon-book-month').value;
    if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(target))throw Error('Pilih bulan pemeriksaan bon.');
    Object.assign(ui.bonView,{page:1,query:'',period:target,status:''});
    return ui.changePeriod(target);
  }
  if(bon==='task'){
    const task=ui.db.practice?.building?.bons[Number(key)];
    if(!task||ui.db.practice.period!==ui.period||practiceMatch(ui.db,'hk',task)!=='missing')
      throw Error('Periksa kembali bon latihan yang belum dicatat.');
    return openTicket(ui,task.lot,task);
  }
  if(bon==='new')return openTicket(ui,key);
  const view=ui.bonView;
  if(bon==='clear'){
    Object.assign(view,{query:'',period:'',status:'',page:1});
    return ui.redraw();
  }
  const results=document.getElementById('bon-results');
  if(!results)return;
  if(bon==='filter'){
    Object.assign(view,{query:document.getElementById('bon-find').value,
      period:document.getElementById('bon-month').value,status:document.getElementById('bon-state').value,page:1});
    if(view.period&&view.period!==ui.period&&!monthFixed(ui))return ui.changePeriod(view.period);
  }else if(bon==='page')view.page=Number(key);
  else return;
  results.innerHTML=history(bonRows(ui.db),view,ui);
  if(bon==='page')results.scrollIntoView({block:'start'});
}
