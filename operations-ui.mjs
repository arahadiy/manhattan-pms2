import * as d from './domain.mjs';
import * as o from './operations.mjs';

const value = key => row=>row[key];
const col = (label,key) => ({label,value:typeof key==='function'?key:value(key)});
const money=value=>value==null?'':d.money(value);
const unitStatus=u=>u.str?'Sudah STR':u.name?'Terjual · belum STR':u.status||'Belum siap';
const personCols=[col('ID','id'),col('No. Unit','lot'),col('Nama','name'),col('Status','kind'),col('Mulai',r=>o.dateLabel(r.start)),col('Akhir',r=>o.dateLabel(r.endedAt||r.end)),col('Keluarga',r=>(r.household||[]).join(', '))];
export const operationsScreens = {
  'lot-type': {columns:[col('Tipe','type'),col('Luas (m²)','area'),col('Unit','count')],toolbar:[],
    rows:db=>[...new Set(db.units.filter(u=>u.type).map(u=>u.type+'|'+u.area))].map(key=>{
      const [type,area]=key.split('|');
      return {id:key,type,area,count:db.units.filter(u=>u.type===type&&String(u.area)===area).length};
    })},
  'lot-master': {columns:[col('No. Unit','lot'),col('Tower','tower'),col('Lantai','floor'),col('Tipe','type'),col('Luas (m²)','area'),col('Pemilik','name'),col('Status',unitStatus),col('Legal','legal')],
    toolbar:[['unit-edit','Ubah Unit','✎'],['import-csv','Impor CSV','↑'],['template-csv','Template CSV','↓']],
    rows:db=>db.units},
  active:{columns:personCols,toolbar:[['person-add','Tambah Penghuni','＋'],['person-edit','Ubah','✎'],['person-end','Catat Keluar','✓'],['import-csv','Impor CSV','↑'],['template-csv','Template CSV','↓']],
    rows:db=>db.people.filter(p=>o.activePerson(p))},
  inactive:{columns:personCols,toolbar:[],rows:db=>db.people.filter(p=>p.inactive||p.end&&p.end<d.dateKey(d.dateJakarta()))},
  owners:{columns:[col('ID','id'),col('No. Unit','lot'),col('Nama Pemilik Lama','name'),col('Tanggal Ganti',r=>o.dateLabel(r.end))],toolbar:[],rows:db=>db.ownership},
  renters:{columns:personCols,toolbar:[['renter-add','Tambah Penyewa','＋'],['person-edit','Ubah','✎'],['person-end','Catat Keluar','✓']],
    rows:db=>db.people.filter(p=>p.kind==='Penyewa')},
  invite:{toolbar:[['add-invite','Catat Undangan','＋']]},
  str:{toolbar:[['check-handover','Isi Checklist','✓'],['finish-handover','Selesaikan STR','✓']]},
  invite3:{toolbar:[],three:true},
  checklist:{toolbar:[['check-handover','Isi Checklist','✓']]},
  'handover-report':{toolbar:[]},
  'handover-list':{toolbar:[]},
  meters:{columns:[col('No. Unit','lot'),col('Periode','period'),col('Tgl Baca',x=>o.dateLabel(x.date)),col('Listrik Awal',r=>r.e0/100),col('Listrik Akhir',r=>r.e1/100),col('Air Awal',r=>r.w0/100),col('Air Akhir',r=>r.w1/100),col('Status',r=>r.flags.length&&!r.confirmed?'Tinjau SPV':'Siap'),col('Catatan',r=>r.flags.join(' · ')),col('Petugas','actor')],
    toolbar:[['meter-add','Tambah Meter','＋'],['meter-edit','Koreksi','✎'],['meter-confirm','Konfirmasi Flag','✓'],['import-csv','Impor CSV','↑'],['template-csv','Template CSV','↓']],
    rows:(db,period)=>db.meters.filter(r=>r.period===period)},
  ipl:{columns:[col('No. Unit','lot'),col('Penerima','recipient'),col('IPL',r=>money(r.IPL)),col('SF',r=>money(r.SF)),col('Listrik',r=>money(r.electricity)),col('Air',r=>money(r.water)),col('Kredit IPL',r=>money(r.credit)),col('Total',r=>money(r.total)),col('Status','state')],
    toolbar:[['issue-month','Terbitkan yang siap','✓'],['service-add','Catat Layanan','＋'],['rate-save','Atur Tarif','✎'],['break-save','IPL Break','✎'],['credit-save','Prabayar IPL','＋']],
    rows:(db,period)=>db.units.filter(u=>u.name||db.meters.some(m=>m.lot===u.lot&&m.period===period)||db.invoices.some(i=>i.lot===u.lot&&i.period===period)||db.charges.some(x=>x.lot===u.lot&&x.period===period)).map(u=>({...o.billingPreview(db,u.lot,period),id:u.lot}))},
  we:{columns:[col('No. Unit','lot'),col('Penerima','recipient'),col('Listrik',r=>money(r.electricity)),col('Air',r=>money(r.water)),col('Status','state')],
    toolbar:[],rows:(db,period)=>operationsScreens.ipl.rows(db,period)},
  debtor:{columns:[col('No. Invoice','id'),col('Jenis','kind'),col('No. Unit','lot'),col('Penerima','recipient'),col('Periode','period'),col('Jatuh Tempo',r=>o.dateLabel(r.due)),col('Total',r=>money(r.total)),col('Dibayar',r=>money(r.paid)),col('Sisa Tagihan',r=>money(r.total-r.paid))],
    toolbar:[['view-invoice','Lihat Invoice','◉'],['pay-invoice','Catat Pembayaran','＋']],
    rows:(db,period)=>db.invoices.filter(r=>r.period===period)}
};

for (const key of ['invite','str','invite3','checklist','handover-report','handover-list']) {
  const section=operationsScreens[key];
  section.columns=[col('No. Unit','lot'),col('Pemilik','name'),col('Status',r=>r.str?'Sudah STR':'Menunggu'),
    col('Tgl STR',r=>o.dateLabel(r.strDate)),col('Undangan',r=>r.invitations.map(o.dateLabel).join(' · ')),
    col('Checklist',r=>r.checks.length+' / '+o.handoverChecks.length)];
  section.rows=db=>db.units.map(u=>{
    const h=db.handover.find(x=>x.lot===u.lot);
    return {...u,invitations:h?.invitations||[],checks:h?.checks||[]};
  }).filter(r=>!section.three||r.invitations.length===3);
}

export const periodScreens=['meters','ipl','we','debtor'];
export const screenHints={
  'lot-type':'Luas dan jumlah unit menurut tipe.', 'lot-master':'Cari tower, lantai, tipe atau nama pemilik.',
  active:'Penghuni aktif dan anggota keluarga.',inactive:'Riwayat penghuni yang sudah keluar atau selesai masa tinggal.',
  owners:'Riwayat nama pemilik per unit.',renters:'Periode sewa dan status penyewa.',
  invite:'Catat tanggal undangan serah terima, hingga tiga kali.',invite3:'Unit dengan tiga undangan tercatat.',
  str:'Selesaikan serah terima setelah checklist lengkap.',checklist:'Lengkapi checklist sebelum menyelesaikan STR.',
  'handover-report':'Ringkasan status serah terima per unit.', 'handover-list':'Daftar serah terima unit.',
  meters:'Catat meter awal dan akhir. Tinjau pemakaian yang ditahan sebelum tagihan terbit.',
  ipl:'Tinjau IPL, SF, meter, kredit dan layanan untuk satu periode.',
  we:'Komponen listrik dan air dalam penagihan bulanan.',debtor:'Saldo per invoice dan pembayaran yang sudah dicatat.'
};

export function caseSearch(row,columns,db,query) {
  const text=String(query).trim();
  if(!text) return true;
  const unit=row.lot&&db.units.find(u=>u.lot===row.lot);
  if(unit?.tower&&/^(?:q|p|queen|prince)(?:[ -]*\d{1,2}(?:[ -]*[a-z][a-z0-9'′’]*)?)?$|^\d{1,2}$/i.test(text)) return o.unitSearch(unit,text);
  const fields=[row.id,row.code,row.lot,row.requestId,row.woId,...columns.map(c=>c.value(row))];
  const q=text.toLowerCase();
  if(fields.some(v=>String(v??'').toLowerCase().includes(q))) return true;
  if (/^(tr|in|ex)[\s-]*\d*$/i.test(text)) {
    return [row.id,row.requestId,row.woId].some(v=>o.normalizeCode(v).startsWith(o.normalizeCode(text)));
  }
  return Boolean(unit&&o.unitSearch(unit,text));
}

const importShapes={
  'lot-master':{columns:['lot','owner','status','legal','guaranteeStart','guaranteeEnd'],apply:o.saveUnit},
  active:{columns:['lot','kind','name','start','end','household'],apply:o.savePerson},
  meters:{columns:['lot','period','date','e0','e1','w0','w1'],apply:o.saveMeter},
  items:{columns:['code','description','price'],apply:(db,row)=>d.saveItem(db,row)}
};
export function csvTemplate(screen) {
  return importShapes[screen].columns.join(',')+'\r\n';
}
function parseCSV(text) {
  const raw=text.replace(/^\uFEFF/,'');
  const delim=raw.split(/\r?\n/,1)[0].includes(';')?';':',';
  const rows=[];
  let current=[],cell='',quoted=false,closed=false;
  for(let i=0;i<raw.length;i++){
    const ch=raw[i];
    if(quoted){
      if(ch==='"'&&raw[i+1]==='"'){cell+='"';i++;}
      else if(ch==='"'){quoted=false;closed=true;}
      else cell+=ch;
    } else if (ch===delim||ch==='\n'||ch==='\r') {
      current.push(cell);cell='';closed=false;
      if(ch!==delim){if(current.some(x=>x.trim())) rows.push(current);current=[];if(ch==='\r'&&raw[i+1]==='\n')i++;}
    } else if (ch==='"'&&!cell&&!closed) quoted=true;
    else if (ch==='"'||closed) throw Error('Format kutip CSV tidak valid.');
    else cell+=ch;
  }
  if(quoted) throw Error('Tanda kutip CSV belum tertutup.');
  current.push(cell);
  if(current.some(x=>x.trim())) rows.push(current);
  return rows;
}
export function previewCSV(db,screen,text,actor) {
  const shape=importShapes[screen], [header,...rows]=parseCSV(text);
  if(!header||!rows.length||rows.length>500) throw Error('Impor membutuhkan 1–500 baris data.');
  const aliases=Object.fromEntries(shape.columns.map(k=>[k.toLowerCase(),k]));
  const keys=header.map(x=>aliases[x.trim().toLowerCase()]);
  const required=({ 'lot-master':['lot','owner'],active:['lot','kind','name','start'],meters:shape.columns,items:shape.columns })[screen];
  if(keys.some(k=>!k)||new Set(keys).size!==keys.length||required.some(k=>!keys.includes(k))) throw Error('Kolom CSV berbeda dari template.');
  const draft=structuredClone(db), seen=new Set();
  const errors=[];
  for(const [i,cells] of rows.entries()) {
    try {
      if(cells.length!==keys.length) throw Error('Jumlah kolom berbeda dari header.');
      const data=Object.fromEntries(keys.map((key,j)=>[key,cells[j].trim()]));
      const current=screen==='lot-master'?o.lotOf(draft,data.lot):null;
      if(current) Object.assign(data,{status:data.status||current.status,legal:data.legal??current.legal,guaranteeStart:data.guaranteeStart??current.guaranteeStart,guaranteeEnd:data.guaranteeEnd??current.guaranteeEnd});
      const key=[data.lot||data.code,data.period,data.name,data.start].map(o.normalizeCode).join('|');
      if(seen.has(key)) throw Error('Baris ganda.');
      seen.add(key);
      shape.apply(draft,data,actor);
    } catch (e) {
      errors.push('Baris '+(i+2)+': '+e.message);
    }
  }
  if(errors.length) throw Error(errors.slice(0,5).join(' · '));
  return {draft,count:rows.length};
}
export function stringifyCSV(rows) {
  return rows.map(row=>row.map(value=>'"'+String(value??'').replace(/^[=+\-@\t\r\n]/,c=>"'"+c).replaceAll('"','""')+'"').join(',')).join('\r\n');
}
export function operationHandler(ui){
 const {modal,input,dateField,select,options,textarea,lot,file,detail,field,E,today}=ui;
 const readOnly={attrs:'readonly'};
 const required={required:true};
 const number={required:true,attrs:'inputmode="decimal"'};
 const month=(name,label,value)=>input(name,label,value,{type:'month',required:true});
 const name=(label,defaultValue)=>input('officer',label,defaultValue,readOnly);
 const selectedLot=(row)=>row?.lot||'';
 function needRow(row){if(!row) throw Error('Pilih baris terlebih dahulu.');return row;}
 const prices=(name,value)=>input(name,'Tarif '+name.toUpperCase(),value,{required:true,attrs:'data-money inputmode="numeric"'});
 return (action,row,{db,period,actor,screen,finish})=>{
  const expect=(f,msg)=>async (v,form)=>{f(v,form);return finish(msg);};
  switch(action){
   case 'unit-edit':{
    const u=needRow(row);
    return modal('Ubah Unit · '+u.lot,detail('No. Unit',u.lot)+input('owner','Nama pemilik (demo)',u.name)+
     select('status','Kesiapan',ui.model.unitStates,u.status||ui.model.unitStates[0])+
     select('legal','Legal',options(['PPJB','AJB','Sertifikat']),u.legal||'',false)+
     dateField('guaranteeStart','Jaminan mulai',ui.model.dateLabel(u.guaranteeStart),false)+
     dateField('guaranteeEnd','Jaminan akhir',ui.model.dateLabel(u.guaranteeEnd),false),
    expect(v=>ui.model.saveUnit(db,{...v,lot:u.lot},actor),'Unit disimpan.'));
   }
   case 'person-add':
   case 'renter-add':
   case 'person-edit':{
    const p=action==='person-edit'?needRow(row):{};
    return modal(p.id?'Ubah Penghuni':'Tambah Penghuni',lot(p.lot)+input('name','Nama penghuni (demo)',p.name||'',required)+
     select('kind','Jenis',ui.model.peopleTypes,p.kind||(action==='renter-add'?'Penyewa':'Penghuni'))+
     dateField('start','Tanggal mulai',ui.model.dateLabel(p.start)||today())+
     dateField('end','Tanggal akhir (wajib untuk penyewa)',ui.model.dateLabel(p.end),false)+
     textarea('household','Anggota keluarga (satu nama per baris)',(p.household||[]).join('\n')),
    expect(v=>ui.model.savePerson(db,{...v,id:p.id},actor),'Penghuni disimpan.'));
   }
   case 'person-end':{
    const p=needRow(row);
    return modal('Catat Keluar',detail('Penghuni',p.name)+dateField('day','Tanggal keluar',today()),
     expect(v=>ui.model.endPerson(db,p.id,v.day,actor),'Penghuni dipindah ke riwayat.'));
   }
   case 'add-invite':{
    const u=needRow(row);
    return modal('Undangan · '+u.lot,detail('Pemilik',u.name)+dateField('invited','Tanggal undangan',today()),
     expect(v=>ui.model.saveHandover(db,{lot:u.lot,invite:true,invited:v.invited},actor),'Undangan dicatat.'));
   }
   case 'check-handover':
   case 'finish-handover':{
    const h=needRow(row), complete=action==='finish-handover';
    const checks=ui.model.handoverChecks.map(x=>'<label class="check-option"><input type="checkbox" name="checks" value="'+E(x)+'" '+(h.checks.includes(x)?'checked':'')+'> '+E(x)+'</label>').join('');
    return modal((complete?'Selesaikan STR':'Checklist')+' · '+h.lot,detail('Pemilik',h.name)+
     '<fieldset class="wide"><legend>Checklist Unit</legend>'+checks+'</fieldset>'+
     (complete?dateField('completed','Tanggal STR',today()):''),
    expect((v,f)=>ui.model.saveHandover(db,{...v,lot:h.lot,complete,checks:f.getAll('checks')},actor),
     complete?'Serah terima selesai.':'Checklist disimpan.'));
   }
   case 'meter-add':
   case 'meter-edit':{
    const r=action==='meter-edit'?needRow(row):{};
    return modal(r.id?'Koreksi Meter':'Tambah Meter',lot(r.lot)+month('period','Periode',period)+dateField('date','Tanggal baca',ui.model.dateLabel(r.date)||(period===ui.model.currentPeriod()?today():ui.model.dateLabel(period+'-01')))+
      input('e0','Listrik awal',r.e0==null?'':String(r.e0/100),number)+input('e1','Listrik akhir',r.e1==null?'':String(r.e1/100),number)+
      input('w0','Air awal',r.w0==null?'':String(r.w0/100),number)+input('w1','Air akhir',r.w1==null?'':String(r.w1/100),number)+
      file('ePhoto','Foto listrik','image/*')+file('wPhoto','Foto air','image/*')+name('Petugas',actor),
     expect(v=>ui.model.saveMeter(db,{...v,edit:r.id,ePhoto:v.ePhoto||r.photos?.[0],wPhoto:v.wPhoto||r.photos?.[1]},actor),'Pembacaan disimpan.'));
   }
   case 'meter-confirm':{
    const r=needRow(row);
    return modal('Tinjau Meter · '+r.lot,detail('Penanda',r.flags.join(' · '))+
     textarea('reason','Hasil pemeriksaan', '',true)+name('Petugas',actor),
     expect(v=>ui.model.confirmMeter(db,r.id,v.reason,actor),'Meter dikonfirmasi.'));
   }
   case 'issue-month':{
    const ready=operationsScreens.ipl.rows(db,period).filter(x=>x.state==='Siap');
    if (!ready.length) throw Error('Belum ada unit siap ditagih.');
    const items=ready.map(x=>'<label class="check-option"><input name="units" type="checkbox" value="'+E(x.lot)+'"> '+E(x.lot+' · '+x.recipient+' · '+ui.currency(x.total))+'</label>').join('');
    modal('Tinjau dan Terbitkan · '+period,'<fieldset class="wide"><legend>Unit siap</legend>'+
      '<label class="check-option"><input type="checkbox" data-toggle-batch> Pilih semua ('+ready.length+')</label>'+
      '<div class="batch-choices">'+items+'</div></fieldset>'+name('Petugas',actor),
      expect((_,f)=>ui.model.issueMonth(db,period,f.getAll('units'),actor),'Tagihan pilihan diterbitkan.'),'Terbitkan');
    ui.dialog.querySelector('[data-toggle-batch]').addEventListener('change',e=>{
      for(const box of ui.dialog.querySelectorAll('[name="units"]')) box.checked=e.target.checked;
    });
    return;
   }
   case 'service-add':
    return modal('Catat Layanan Tambahan',lot(selectedLot(row))+month('period','Periode',period)+
      select('code','Barang / jasa',options(db.items.map(x=>[x.code,x.description+' · '+ui.currency(x.price)])))+
      input('qty','Jumlah','1',{type:'number',required:true,attrs:'min="1" step="1"'})+
      input('reference','Nomor WO / Referensi','',required),
     expect(v=>ui.model.addCharge(db,v,actor),'Layanan disimpan untuk penagihan.'));
   case 'rate-save':{
    const u=needRow(row), rate=ui.model.rateFor(db,u.lot,period);
    return modal('Tarif IPL dan SF · '+u.lot,month('period','Berlaku mulai',period)+
      prices('ipl',ui.currency(rate.ipl))+prices('sf',ui.currency(rate.sf)),
      expect(v=>ui.model.saveRates(db,{...v,lot:u.lot},actor),'Tarif disimpan.'));
   }
   case 'break-save':{
    const u=ui.model.lotOf(db,needRow(row).lot);
    return modal('IPL Break · '+u.lot,dateField('from','Mulai',ui.model.dateLabel(u.iplBreak?.from),false)+
      dateField('until','Akhir',ui.model.dateLabel(u.iplBreak?.until),false),
      expect(v=>ui.model.saveBreak(db,{...v,lot:u.lot},actor),'Periode IPL break diperbarui.'));
   }
   case 'credit-save':
    return modal('Prabayar IPL',lot(selectedLot(row))+month('start','Periode awal',period)+month('end','Periode akhir',period)+
      input('amount','Jumlah prabayar','',required)+input('reference','Referensi pembayaran','',required),
     expect(v=>ui.model.saveCredit(db,v,actor),'Prabayar IPL disimpan.'));
   case 'view-invoice':{
    const i=needRow(row);
    const lines=[['IPL',i.IPL],['SF',i.SF],['Listrik',i.electricity],['Air',i.water],['Kredit IPL',-i.credit],
      ...(i.charges||[]).map(c=>[c.label+' × '+c.qty,c.qty*c.rate]),['Total',i.total],['Dibayar',i.paid],['Sisa',i.total-i.paid]];
    return modal('Invoice Demo · '+i.id,detail('Unit',i.lot)+detail('Penerima',i.recipient)+detail('Jatuh tempo',ui.model.dateLabel(i.due))+
      lines.map(([label,total])=>detail(label,ui.currency(total))).join(''));
   }
   case 'pay-invoice':{
    const i=needRow(row);
    return modal('Catat Pembayaran · '+i.id,detail('Sisa tagihan',ui.currency(i.total-i.paid))+
     input('amount','Jumlah dibayar','',required)+dateField('date','Tanggal bayar',today())+
     input('reference','Referensi pembayaran','',required)+name('Petugas',actor),
     expect(v=>ui.model.pay(db,{...v,invoice:i.id},actor),'Pembayaran dicatat.'));
   }
   case 'import-csv':{
    modal('Pra-tinjau Impor CSV',field('csv','Pilih CSV dari Excel','<input type="file" name="csv" id="import-operations-csv" accept=".csv,text/csv" required>',true,true)+
      '<p class="wide muted" id="csv-preview" role="status">Periksa hasil sebelum menyimpan.</p>',async(_,form)=>{
       const f=form.elements.csv.files[0];
       if(!f||f.size>500000) throw Error('Pilih CSV maksimal 500 KB.');
       const result=previewCSV(db,screen,await f.text(),actor);
       ui.replaceState(result.draft);
       return finish(result.count+' baris diimpor.');
      },'Terapkan CSV');
    const form=ui.dialog.querySelector('form'), button=form.querySelector('[type=submit]'), preview=form.querySelector('#csv-preview');
    button.disabled=true;
    let generation=0;
    form.elements.csv.addEventListener('change',async()=>{
      const waiting=++generation;
      button.disabled=true;
      try{
       const f=form.elements.csv.files[0];
       if(!f||f.size>500000) throw Error('Pilih CSV maksimal 500 KB.');
       const result=previewCSV(db,screen,await f.text(),actor);
       if(waiting===generation){preview.textContent=result.count+' baris valid. Terapkan CSV untuk menyimpan.';button.disabled=false;}
      }catch(e){if(waiting===generation)preview.textContent=e.message;}
    });
    return;
   }
   case 'template-csv':
    return ui.download('template-'+screen+'.csv',csvTemplate(screen));
  }
 };
}
