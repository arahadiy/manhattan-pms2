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
function windowLabel(period){
  const {start,end}=bonWindow(period);
  return dateLabel(start)+' – '+dateLabel(end)+' · Invoice '+periodLabel(period);
}

export function bonHome(ui){
  if(!writable(ui))return '';
  return '<section class="bon-home"><div><h2>Bon layanan</h2><p>Aqua, gas, laundry dan layanan lainnya</p></div>'+
    '<div class="bon-actions">'+addButton+'<button type="button" data-screen="bons">Riwayat bon</button></div></section>';
}

function ticket(b,E){
  const active=b.lines.filter(l=>!l.voided), billed=active.filter(l=>l.invoice);
  const tone=!active.length?'void':billed.length===active.length?'issued':'waiting';
  const row=l=>{
    const text=l.voided?'Dibatalkan':l.invoice?invoiceNumber({id:l.invoice}):'Belum ditagih';
    return '<div class="bon-item"><span>'+E(l.label)+'<small>'+E(formatQty(l.qty)+' '+l.quantityUnit)+' × '+
      money(l.rate)+' · '+E(text)+'</small></span><strong>'+(l.voided?'<s>'+money(l.total)+'</s>':money(l.total))+'</strong></div>';
  };
  return '<details class="bon-ticket"><summary><span><strong class="bon-number">'+E(b.number)+'</strong><small>'+E(dateLabel(b.date))+'</small></span>'+
    '<span><b>Unit '+E(b.lot)+'</b><small>Invoice '+E(periodLabel(b.period))+'</small></span>'+
    '<span class="bon-badge '+tone+'">'+E(b.status)+'</span><strong class="bon-price">'+money(b.total)+'</strong></summary>'+
    '<div class="bon-detail">'+b.lines.map(row).join('')+
    '<p>Dicatat oleh '+E(b.actor)+' · '+E(b.role==='hk'?'Housekeeping':b.role==='cs'?'TR':b.role)+'</p></div></details>';
}

const perPage=25;
function history(items,view,E){
  const text=String(view.query||'').trim().toLowerCase(), lot=normalizeCode(text);
  const found=items.filter(b=>(!view.period||b.period===view.period)&&(!view.status||b.status===view.status)&&
    (!text||b.number.toLowerCase().includes(text)||lot&&normalizeCode(b.lot).includes(lot)))
    .sort((a,b)=>b.date.localeCompare(a.date));
  const pages=Math.ceil(found.length/perPage);
  const page=Math.max(1,Math.min(pages,Number(view.page)||1));
  const selected=found.slice((page-1)*perPage,page*perPage);
  const btn=(n,title)=>'<button type="button" data-bon="page" data-key="'+n+'">'+title+'</button>';
  return '<div class="bon-count"><span role="status">'+found.length+' bon'+(view.period?' · '+windowLabel(view.period):'')+'</span>'+
    (pages>1?'<div class="bon-actions">'+(page>1?btn(page-1,'Sebelumnya'):'')+page+' / '+pages+
      (page<pages?btn(page+1,'Berikutnya'):'')+'</div>':'')+'</div>'+
    (selected.length?selected.map(b=>ticket(b,E)).join(''):'<p class="bon-empty">'+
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

export function bonPage(ui){
  const {db,role,E,bonView:view}=ui;
  if(!visible(role))return '';
  const rows=bonRows(db);
  const options=(values,current,label,fmt=String)=>'<option value="">'+label+'</option>'+
    [...new Set(values)].filter(Boolean).sort().reverse().map(v=>'<option value="'+E(v)+'"'+(v===current?' selected':'')+'>'+E(fmt(v))+'</option>').join('');
  return '<section class="panel bon-list"><div class="panel-title"><div><h1>Bon layanan</h1>'+
    '<p>Pilih nomor bon untuk memeriksa rincian dan invoice. Tarif contoh dapat diubah di Master Data.</p></div>'+(writable(ui)?addButton:'')+'</div>'+
    practiceBons(ui)+'<div class="bon-filters"><label>Nomor bon atau unit<input type="search" id="bon-find" autocomplete="off" placeholder="Cari bon atau unit" value="'+E(view.query||'')+'"></label>'+
    '<label>Bulan invoice<select id="bon-month">'+options([...rows.map(b=>b.period),ui.period,view.period],view.period,'Semua bulan',periodLabel)+'</select></label>'+
    '<label>Status<select id="bon-state">'+options([...rows.map(b=>b.status),view.status],view.status,'Semua status')+'</select></label>'+
    '<button type="button" data-bon="clear">Hapus filter</button></div>'+
    '<div id="bon-results">'+history(rows,view,E)+'</div></section>';
}

function openTicket(ui,initialLot,task){
  const {db,role,actor,modal,dialog,E,input,select,dateField,finish}=ui;
  if(!writable(ui))throw Error('Hanya Housekeeping atau TR yang dapat mencatat bon.');
  const practice=db.practice?.normal;
  const serviceDay=task?dateLabel(task.date):practice||db.practice?.building?dateLabel(bonWindow(db.practice.period).end):dateJakarta();
  const unit=task?.lot||initialLot||practice?.lot||'';
  const body=(task?'<div class="wide bon-slip example">'+slip(db,task,E)+'</div>':'')+
    input('lot','Unit',unit,{required:true,attrs:task?'readonly':'list="bon-lots" placeholder="Q7A" autocomplete="off"'})+
    dateField('date','Tanggal layanan',serviceDay)+
    '<datalist id="bon-lots">'+db.units.map(u=>'<option value="'+E(u.lot)+'"></option>').join('')+'</datalist>'+
    input('number','Nomor bon', '',{wide:true,required:true,attrs:'maxlength="64" placeholder="Salin persis dari bon fisik, termasuk nol di depan" autocomplete="off" autocapitalize="off" spellcheck="false"'})+
    '<div class="wide bon-window" id="bon-window" aria-live="polite"></div>'+
    '<div class="wide" id="bon-lines"></div>'+
    '<div class="wide bon-sum"><button type="button" id="bon-add">Tambah layanan</button>'+
    '<div>Total bon <strong id="bon-total" aria-live="polite"></strong></div></div>';
  modal('Catat bon layanan',body,async values=>{
    const lines=lineRows().map(row=>({code:row.querySelector('select').value,qty:row.querySelector('input').value}));
    const result=submitBon(db,{lot:values.lot,number:values.number,date:values.date,lines},actor,role,task);
    Object.assign(ui.bonView,{page:1,query:'',period:'',status:''});
    await finish('Bon '+result.number+' · '+result.lot+' · '+money(result.total)+' tersimpan untuk invoice '+periodLabel(result.period)+'.');
  },'Simpan bon');
  const form=dialog.querySelector('form');
  const lot=form.elements.namedItem('lot'), date=form.elements.namedItem('date');
  const host=form.querySelector('#bon-lines'), add=form.querySelector('#bon-add');
  if(task){date.readOnly=true;add.hidden=true;}
  const periodHint=form.querySelector('#bon-window'), total=form.querySelector('#bon-total');
  let index=0;
  const lineRows=()=>[...host.querySelectorAll('.bon-entry')];
  const choices=bonCatalog(db,'').map(c=>[c.code,c.description+' ('+c.quantityUnit+')']);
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
  }else if(bon==='page')view.page=Number(key);
  else return;
  results.innerHTML=history(bonRows(ui.db),view,ui.E);
  if(bon==='page')results.scrollIntoView({block:'start'});
}
