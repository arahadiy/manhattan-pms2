import {practiceMatch} from './building-practice.mjs';
import {dateJakarta,dateKey} from './domain.mjs';
import {dateLabel,periodLabel,lotOf,saveMeter,saveMeterBatch,confirmMeter,meterReviewBlock,coversComponent} from './operations.mjs';
import {billingCycle,invoicePeriod} from './cycle.mjs';
import {parseCSV} from './operations-ui.mjs';
import {closure} from './periods.mjs';

const access=role=>role==='eng'||role==='master';
const today=()=>dateKey(dateJakarta());
const display=n=>String(n/100).replace('.',',');
const template='lot;date;e0;e1;w0;w1\r\n';
function checkActor(actor,role){
  if(!actor?.trim()||!access(role))throw Error('Hanya Engineering atau GM yang dapat mencatat meter.');
}
function readingDate(value){
  const v=String(value||'').trim();
  const date=dateKey(/^\d{4}-\d{2}-\d{2}$/.test(v)?dateLabel(v):v);
  if(!date||date>today())throw Error('Isi tanggal baca yang sah, paling lambat hari ini.');
  return date;
}
function latest(readings,period){
  let last;
  for(const m of readings)if(m.period<period&&(!last||m.period>last.period))last=m;
  return last;
}
export function openingMeter(db,lot,period){
  const code=lotOf(db,lot).lot;
  const last=latest(db.meters.filter(r=>r.lot===code),period);
  return last?{e0:display(last.e1),w0:display(last.w1),period:last.period}:null;
}
const meterValue=v=>Number(String(v).replace(',','.'));
function checkFieldNote(db,row,selected){
  const tasks=db.practice?.building?.meters;
  if(!tasks)return;
  const sameEnd=t=>['e1','w1'].every(k=>meterValue(t[k])===meterValue(row[k]));
  const task=selected||tasks.find(t=>t.lot===row.lot&&
    (row.period===db.practice.period||practiceMatch(db,'eng',t)!=='done'))||
    tasks.find(t=>sameEnd(t)&&t.date===row.date);
  if(!task)return;
  if(row.lot!==task.lot)throw Error('Periksa unit pada catatan latihan. Angka ini untuk '+task.lot+'.');
  if(row.date!==task.date)throw Error('Tanggal baca latihan untuk '+task.lot+' adalah '+dateLabel(task.date)+'.');
  if(!['e0','w0'].every(k=>meterValue(task[k])===meterValue(row[k])))
    throw Error('Untuk '+task.lot+', pakai angka awal dari pembacaan bulan lalu.');
  if(!sameEnd(task))throw Error('Cocokkan angka akhir listrik dan air dengan catatan latihan '+task.lot+'.');
}
export function submitReading(db,values,actor,role,edit='',task){
  checkActor(actor,role);
  const lot=lotOf(db,values.lot).lot,date=readingDate(values.date);
  const period=invoicePeriod(date,'meter');
  checkFieldNote(db,{...values,lot,date,period},task);
  const old=edit?db.meters.find(m=>m.id===edit&&m.period===period&&m.lot===lot):null;
  if(edit&&!old)throw Error('Koreksi harus tetap di unit dan bulan tagihan semula.');
  return saveMeter(db,{lot,date,period,cycle:true,edit,e0:values.e0,e1:values.e1,w0:values.w0,w1:values.w1,
    ePhoto:values.ePhoto||old?.photos?.[0],wPhoto:values.wPhoto||old?.photos?.[1]},actor,role);
}

// Build a complete, detached candidate ledger. A duplicate, mistaken period or
// invalid reading rejects the entire file without changing the source records.
export function previewReadings(db,text,actor,role){
  checkActor(actor,role);
  const [header,...rows]=parseCSV(text);
  if(!rows.length||rows.length>1000)throw Error('Gunakan 1 sampai 1.000 baris data.');
  const columns=header.map(h=>h.trim().toLowerCase());
  const required=['lot','date','e0','e1','w0','w1'];
  if(!required.every(key=>columns.includes(key))||columns.some(k=>!required.includes(k)&&k!=='period')||
     columns.length!==new Set(columns).size)throw Error('Gunakan judul kolom sesuai template meter.');
  const seen=new Set();
  const input=rows.map((cells,index)=>{
    try{
      if(cells.length!==columns.length)throw Error('Jumlah kolom tidak sesuai.');
      const row=Object.fromEntries(columns.map((h,k)=>[h,cells[k].trim()]));
      const lot=lotOf(db,row.lot).lot,date=readingDate(row.date),period=invoicePeriod(date,'meter');
      if(row.period&&row.period!==period)throw Error('Tanggal ini masuk tagihan '+periodLabel(period)+'. Periksa kolom period.');
      if(seen.has(lot+'|'+period))throw Error('Unit dan bulan tagihan ganda.');
      seen.add(lot+'|'+period);
      return {...row,lot,date,period,cycle:true,line:index+2};
    }catch(error){throw Error('Baris '+(index+2)+' · '+error.message);}
  });
  const byLot=new Map();
  for(const r of db.meters){
    if(!byLot.has(r.lot))byLot.set(r.lot,[]);
    byLot.get(r.lot).push(r);
  }
  // Allow blank openings when a baseline exists, including a prior row
  // in this same upload. Keep original row order for validation messages.
  for(const r of [...input].sort((a,b)=>a.period.localeCompare(b.period))){
    const list=byLot.get(r.lot)||[],prev=latest(list,r.period);
    if(prev){
      if(!r.e0)r.e0=prev.pending?prev.e1:display(prev.e1);
      if(!r.w0)r.w0=prev.pending?prev.w1:display(prev.w1);
    }
    if(!r.e0||!r.w0)throw Error('Baris '+r.line+' · Lengkapi meter awal untuk '+r.lot+'.');
    try{checkFieldNote(db,r);}catch(error){throw Error('Baris '+r.line+' · '+error.message);}
    list.push({...r,pending:true});byLot.set(r.lot,list);
  }
  const draft={...db,audit:db.audit.slice()};
  const saved=saveMeterBatch(draft,input,actor,role);
  return {draft,saved};
}

const action=(E,id,label,key='',primary=false)=>'<button type="button" data-reading="'+id+'" data-key="'+E(key)+'" class="button'+(primary?' primary':'')+'">'+label+'</button>';
const guide=(p)=>'Tagihan '+periodLabel(p)+' · '+dateLabel(billingCycle(p).start)+' – '+dateLabel(billingCycle(p).meterDue);
const defaultDay=db=>db.practice?.normal||db.practice?.building?billingCycle(db.practice.period).meterDue:today();

export function meterHome({db,role,E}){
  if(!access(role))return '';
  const p=invoicePeriod(defaultDay(db),'meter');
  return '<section class="reading-home"><div><h2>Meter listrik dan air</h2><p>'+guide(p)+'</p></div><div class="reading-actions">'+
    action(E,'new','Catat meter','',true)+action(E,'import','Impor CSV')+action(E,'history','Riwayat meter',p)+'</div></section>';
}
function fieldNote(t,E){
  return '<span><strong>Unit '+E(t.lot)+'</strong> · '+E(dateLabel(t.date))+'</span>'+
    '<b>Listrik '+E(String(t.e1).replace('.',','))+' kWh</b><b>Air '+E(String(t.w1).replace('.',','))+' m³</b>';
}
function practiceMeters(db,period,role,E){
  const tasks=db.practice?.building?.meters;
  if(!tasks||db.practice.period!==period||role!=='eng')return '';
  const cards=tasks.map((t,n)=>{
    const state=practiceMatch(db,'eng',t), contents=fieldNote(t,E);
    if(state==='done')return '<div class="reading-slip complete">'+contents+'<strong>✓ Tercatat</strong></div>';
    return '<button type="button" class="reading-slip" data-reading="task" data-key="'+n+'">'+contents+
      '<strong>'+(state==='wrong'?'Koreksi':'Catat meter')+' →</strong></button>';
  });
  return '<section class="reading-exercise"><h2>Catatan lapangan latihan</h2><p>Pilih unit mana saja. Salin angka akhir dari meter listrik dan air. Angka awal diambil dari bulan lalu.</p>'+
    '<div class="input-tasks">'+cards.join('')+'</div></section>';
}
export function meterPage({db,role,actor,E,period}){
  if(!access(role))return '';
  const saved=db.meters.filter(m=>m.period===period).sort((a,b)=>a.lot.localeCompare(b.lot,'id',{numeric:true}));
  const invoiced=new Set(db.invoices.filter(i=>i.period===period&&!i.voided&&coversComponent(i,'we')).map(i=>i.lot));
  const closed=!!closure(db,period);
  const recorded=new Set(saved.map(m=>m.lot));
  const waiting=closed?[]:db.units.filter(u=>u.name&&!recorded.has(u.lot)&&!invoiced.has(u.lot));
  const missing=waiting.length?'<details class="reading-missing"><summary>'+waiting.length+' unit terdaftar belum memiliki pembacaan</summary>'+
    '<div class="reading-actions">'+waiting.map(u=>'<button type="button" class="button" data-reading="new" data-key="'+E(period)+'" data-lot="'+E(u.lot)+'">'+E(u.lot)+'</button>').join('')+'</div></details>':'';
  const held=m=>m.flags.length&&!m.confirmed;
  const row=m=>{
    const locked=closed||invoiced.has(m.lot);
    const status=locked?(closed?'Buku ditutup':'Sudah ditagih'):held(m)?'Perlu tinjauan':m.confirmed?'Sudah ditinjau':'Tersimpan';
    const review=held(m)&&!meterReviewBlock(m,actor,role);
    return '<tr><td><strong>'+E(m.lot)+'</strong><small>'+E(dateLabel(m.date))+'</small></td>'+
      '<td>'+display(m.e1-m.e0)+' kWh<small>'+display(m.e0)+' – '+display(m.e1)+'</small></td>'+
      '<td>'+display(m.w1-m.w0)+' m³<small>'+display(m.w0)+' – '+display(m.w1)+'</small></td>'+
      '<td>'+status+'<small>'+E(m.actor)+'</small>'+(held(m)?'<small class="reading-flag">'+E(m.flags.join(' · '))+'</small>':'')+'</td>'+
      '<td>'+(locked?'':(review?action(E,'review','Tinjau',m.id,true):'')+
        (m.cycle?action(E,'edit','Koreksi',m.id):'<button type="button" data-screen="meters">Data lama</button>'))+'</td></tr>';
  };
  return '<section class="panel reading-page"><div class="panel-title"><div><h1>Meter listrik dan air</h1><p>Hasil baca langsung masuk ke tagihan unit setelah lolos pemeriksaan.</p></div></div>'+
    practiceMeters(db,period,role,E)+'<div class="reading-actions">'+(closed?'<strong>Buku ditutup</strong>':action(E,'new','Catat meter',period,true)+action(E,'import','Impor CSV')+action(E,'template','Template CSV'))+
    '<button type="button" data-screen="meters">Foto dan pemeriksaan</button></div>'+
    '<div class="reading-actions"><label>Bulan tagihan <input type="month" id="reading-month" value="'+E(period)+'" min="2000-01" max="2099-12"></label>'+action(E,'month','Tampilkan')+
    '<span>'+guide(period)+'</span></div><p>'+saved.length+' unit tercatat · '+saved.filter(held).length+' perlu tinjauan</p>'+missing+
    (saved.length?'<div class="grid-scroll"><table class="invoice-lines"><thead><tr><th>Unit dan tanggal baca</th><th>Listrik</th><th>Air</th><th>Status dan petugas</th><th>Tindakan</th></tr></thead><tbody>'+saved.map(row).join('')+'</tbody></table></div>':
     '<p class="notice">Belum ada pembacaan untuk bulan tagihan ini.</p>')+'</section>';
}
function entryDialog(ui,id,selectedMonth,initialLot,task){
  const {db,role,actor,E,dialog,input,dateField,file,modal,finish}=ui;
  const old=id&&db.meters.find(r=>r.id===id);
  if(id&&(!old||!old.cycle))throw Error('Pilih pembacaan aktif. Gunakan Foto dan pemeriksaan untuk data lama.');
  const day=defaultDay(db);
  const initialDate=task?.date||old?.date||(!selectedMonth||invoicePeriod(day,'meter')===selectedMonth?day:'');
  const value=k=>old?display(old[k]):'';
  const attrs='inputmode="decimal" autocomplete="off"';
  const number=(k,label)=>input(k,label,value(k),{required:true,attrs});
  const lot=input('lot','Nomor unit',old?.lot||initialLot||'',{required:true,attrs:old||task?'readonly':'list="reading-lots" placeholder="Q7A" autocomplete="off"'})+
    '<datalist id="reading-lots">'+db.units.map(u=>'<option value="'+E(u.lot)+'"></option>').join('')+'</datalist>';
  modal(old?'Koreksi pembacaan '+old.lot:'Catat meter',(task?'<div class="wide reading-slip example">'+fieldNote(task,E)+'</div>':'')+
    lot+dateField('date','Tanggal baca',dateLabel(initialDate))+
    '<div class="wide notice" id="reading-target" role="status"></div>'+
    number('e0','Listrik awal (kWh)')+number('e1','Listrik akhir (kWh)')+number('w0','Air awal (m³)')+number('w1','Air akhir (m³)')+
    '<div class="wide reading-usage" id="reading-usage" role="status"></div>'+
    file('ePhoto','Foto listrik','image/*')+file('wPhoto','Foto air','image/*')+
    '<p class="wide">Periksa angka sesuai meter fisik. Jika ada penanda, '+(role==='eng'?'GM':'Engineering')+' harus meninjau pembacaan.</p>',async v=>{
      const row=submitReading(db,v,actor,role,id,task);
      ui.setReadingPeriod?.(row.period);
      await finish(row.lot+' · Meter tersimpan untuk tagihan '+periodLabel(row.period)+
        (row.flags.length?'. Perlu tinjauan sebelum diterbitkan.':'.'));
    },'Simpan meter');
  const form=dialog.querySelector('form'),f=form.elements;
  const usage=()=>{
    const delta=(a,b)=>{
      const raw=[f[a].value,f[b].value].map(v=>v.trim().replace(',','.'));
      if(!raw.every(v=>/^\d{1,8}(?:\.\d{1,2})?$/.test(v)))return '—';
      const [start,end]=raw.map(v=>Math.round(Number(v)*100));
      return end<start?'Periksa angka':display(end-start);
    };
    form.querySelector('#reading-usage').textContent='Pemakaian · '+delta('e0','e1')+' kWh · '+delta('w0','w1')+' m³';
  };
  let baselineKey=null;
  const target=()=>{
    let p='',code='',message='';
    if(selectedMonth&&!f.date.value){p=selectedMonth;message=guide(p)+' · Isi tanggal baca sebenarnya.';}
    else try{p=invoicePeriod(readingDate(f.date.value),'meter');message=guide(p);}catch(error){message=error.message;}
    try{code=lotOf(db,f.lot.value).lot;}catch{if(f.lot.value)message+=' · Periksa nomor unit.';}
    const key=code&&p?code+'|'+p:'';
    const existing=key&&db.meters.find(m=>m.id===key);
    const opening=key&&openingMeter(db,code,p);
    if(!old&&key&&key!==baselineKey){
      if(baselineKey)for(const name of ['e1','w1','ePhoto','wPhoto'])f[name].value='';
      for(const name of ['e0','w0'])f[name].value=opening?.[name]||'';
      baselineKey=key;
    }
    if(old&&old.period!==p)message+=' · Koreksi harus di bulan tagihan semula.';
    else if(existing&&!old)message+=' · Sudah ada pembacaan. Pilih Koreksi di riwayat.';
    else if(opening&&!old)message+=' · Angka awal dari tagihan '+periodLabel(opening.period)+'.';
    form.querySelector('#reading-target').textContent=message;
    usage();
  };
  form.addEventListener('input',e=>{
    if(e.target===f.date||e.target===f.lot)queueMicrotask(target);
    else usage();
  });
  target();
  if(task){
    f.date.readOnly=true;
    for(const k of ['e0','w0']){
      if(old)f[k].value=openingMeter(db,task.lot,selectedMonth)?.[k]||'';
      f[k].readOnly=!!f[k].value;
    }
    usage();
    f.e1.focus();
  }
}

function importDialog(ui){
  const {db,role,actor,E,dialog,field,modal,finish}=ui;
  let preview=null,version=0;
  modal('Impor meter dari Excel',
    '<div class="wide"><p>Simpan lembar Excel sebagai CSV. Gunakan satu baris per unit dan bulan tagihan. Maksimal 1.000 baris dan 500 KB.</p>'+
    '<p>Isi lot dan tanggal baca (date) dalam dd/mm/yyyy. Masukkan listrik awal dan akhir (e0, e1), lalu air awal dan akhir (w0, w1). Kosongkan angka awal untuk memakai angka akhir terakhir.</p>'+
    '<button type="button" id="reading-template" class="button">Unduh template CSV</button></div>'+
    field('csv','Berkas CSV','<input name="csv" type="file" id="reading-csv" accept=".csv,text/csv" required>',true,true)+
    '<div class="wide" id="reading-preview" role="status"></div>',
    async ()=>{
      if(!preview||csv.files[0]!==preview.file)throw Error('Tunggu pratinjau dan periksa berkas terlebih dahulu.');
      const {draft,saved}=previewReadings(db,preview.text,actor,role);
      db.meters=draft.meters;
      db.audit=draft.audit;
      ui.setReadingPeriod?.(saved[0].period);
      await finish(saved.length+' pembacaan disimpan · '+saved.filter(m=>m.flags.length).length+' perlu tinjauan.');
    },'Simpan semua');
  dialog.querySelector('#reading-template').addEventListener('click',()=>ui.download('template-meter.csv',template));
  const csv=dialog.querySelector('#reading-csv'),out=dialog.querySelector('#reading-preview');
  const submit=dialog.querySelector('[type=submit]');
  submit.disabled=true;
  csv.addEventListener('change',async()=>{
    const n=++version,file=csv.files[0];
    preview=null;
    submit.disabled=true;
    out.textContent=file?'Memeriksa data…':'';
    if(!file)return;
    try{
      if(file.size>500000)throw Error('Ukuran maksimum 500 KB.');
      const text=await file.text();
      if(n!==version)return;
      const {saved}=previewReadings(db,text,actor,role);
      const table=saved.map(m=>'<tr><td>'+E(m.lot)+'<small>'+dateLabel(m.date)+'</small></td><td>'+periodLabel(m.period)+'</td>'+
        '<td>'+display(m.e1-m.e0)+'</td><td>'+display(m.w1-m.w0)+'</td><td>'+E(m.flags.join(' · ')||'Siap')+'</td></tr>').join('');
      out.innerHTML='<p>'+saved.length+' pembacaan · '+saved.filter(m=>m.flags.length).length+' perlu tinjauan</p>'+
        '<div class="reading-scroll"><table><thead><tr><th>Unit</th><th>Tagihan</th><th>kWh</th><th>m³</th><th>Status</th></tr></thead><tbody>'+table+'</tbody></table></div>';
      preview={file,text};
      submit.disabled=false;
    }catch(error){if(n===version)out.textContent=error.message;}
  });
}
export async function meterAction({reading,key,lot},ui){
  const {db,actor,role}=ui;
  checkActor(actor,role);
  switch(reading){
    case 'task':{
      const task=db.practice?.building?.meters[Number(key)];
      if(role!=='eng'||!task||db.practice.period!==ui.period||practiceMatch(db,'eng',task)==='done')
        throw Error('Pilih catatan latihan yang belum sesuai.');
      const existing=db.meters.find(m=>m.period===ui.period&&m.lot===task.lot);
      return entryDialog(ui,existing?.id||'',ui.period,task.lot,task);
    }
    case 'new':{
      const month=/^20\d{2}-(0[1-9]|1[0-2])$/.test(key);
      return entryDialog(ui,'',month?key:key?ui.period:'',lot||(!month&&key)||'');
    }
    case 'edit':return entryDialog(ui,key);
    case 'history':ui.changePeriod(key);return ui.go('readings');
    case 'month':return ui.changePeriod(document.getElementById('reading-month').value);
    case 'template':return ui.download('template-meter.csv',template);
    case 'import':return importDialog(ui);
    case 'review':{
      const m=db.meters.find(r=>r.id===key);
      const block=meterReviewBlock(m,actor,role);
      if(block)throw Error(block);
      const {detail,input}=ui;
      return ui.modal('Tinjau meter '+m.lot,detail('Bulan tagihan',periodLabel(m.period))+detail('Pencatat',m.actor)+
        detail('Listrik (kWh)',display(m.e0)+' – '+display(m.e1))+detail('Air (m³)',display(m.w0)+' – '+display(m.w1))+
        '<div class="wide">'+detail('Penanda',m.flags.join(' · '))+'</div>'+
        input('reason','Alasan konfirmasi (minimal 10 karakter)','',{required:true,wide:true,attrs:'minlength="10"'}),v=>{
          confirmMeter(db,key,v.reason,actor,role);
          return ui.finish('Pembacaan '+m.lot+' sudah ditinjau.');
        },'Konfirmasi');
    }
  }
}
