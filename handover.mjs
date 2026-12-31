import {can,canOpen} from './permissions.mjs';
import {dateKey, dateTimeLabel} from './domain.mjs';
import {dateLabel, periodLabel, lotOf, saveHandover, handoverChecks, unitDocuments, documentLabel, statusLabel} from './operations.mjs';

export const handoverScreens=['str','handover-report','handover-list','invite','invite3','checklist'];
// Rendering and dispatch use the same role + record rules. The row always
// identifies the unit, independently of a previous selection in the grid.
export function handoverActions(screen,r,role){
  if(!canOpen(role,screen)||!handoverScreens.includes(screen))return [];
  if(!can(role,'unit-edit'))return can(role,'handover-view')?[['handover-view','Rincian STR']]:[];
  const done=!!r.str;
  const primary=screen==='checklist'&&!done?['check-handover','Isi checklist']:
    (screen==='invite'||screen==='invite3')&&r.invitations?.length?['edit-invite','Ubah undangan']:
    screen==='invite'&&!done?['add-invite','Undang']:
    done?['edit-handover','Ubah STR']:['finish-handover','Proses STR'];
  return [primary,['unit-edit','Ubah unit']].filter(([action])=>can(role,action));
}
export function handoverButtons(screen,r,role,E){
  return handoverActions(screen,r,role).map(([action,label])=>
    '<button type="button" data-str-action="'+action+'" data-str-lot="'+E(r.lot)+'" aria-label="'+label+' · '+E(r.lot)+'">'+label+'</button>').join('');
}

const text = value => String(value ?? '').trim();
const hasPayment = a => !!(a?.paidDate || a?.paidPeriod || a?.advanceMonths);
const paymentKeys = ['paidDate','paidPeriod','advanceMonths','nextMonths'];
const eventNames = {
  invite:'Undangan', invitationEdit:'Koreksi undangan', checklist:'Checklist',
  complete:'Serah terima', edit:'Koreksi STR'
};
const detailLabels = {
  cmgDate:'Tanggal CMG',pic:'PIC',bast:'No. BAST',officer:'Petugas STR',
  paidDate:'Tanggal bayar IPL/SF',paidPeriod:'Bulan mulai',advanceMonths:'Bulan dibayar',nextMonths:'Bulan berikutnya',
  keys:'Jumlah kunci',fingerprint:'Sidik jari',face:'Wajah',intercom:'Interkom',providerId:'ID Provider'
};
// The hidden default makes unchecking work with the shared FormData serializer.
function toggle(key,label,on) {
  return '<label class="check-option"><input type="hidden" name="'+key+'" value="0">'+
    '<input type="checkbox" name="'+key+'" value="1" '+(on?'checked':'')+'> '+label+'</label>';
}
export function documentFields(u,dateField,includeCertificate=false) {
  return '<fieldset class="wide"><legend>Dokumen unit (opsional)</legend><div class="form-grid">'+
    ['ppjb','ajb'].map(key=>toggle(key+'Checked',key.toUpperCase(),u[key+'Checked'])+
      dateField(key+'Date','Tanggal '+key.toUpperCase()+' (opsional)',dateLabel(u[key+'Date']),false)).join('')+
    (includeCertificate?toggle('certificate','Sertifikat',u.certificate):'')+'</div></fieldset>';
}
export function accessFields(record) {
  return '<fieldset class="wide"><legend>Akses terdaftar (opsional)</legend><div class="form-grid">'+
    toggle('fingerprint','Sidik jari',record.fingerprint)+toggle('face','Wajah',record.face)+'</div></fieldset>';
}
function fields(record,unit) {
  const r=record||{}, result={
    'Pemilik':unit?.name||'', 'Undangan':(r.invitations||[]).map(dateLabel).join(' · '),
    'Checklist':handoverChecks.filter(k=>r.checks?.includes(k)).join(', '),'Tanggal STR':dateLabel(r.complete),
    PPJB:documentLabel(unit,'ppjb'),AJB:documentLabel(unit,'ajb')
  };
  for(const [key,label] of Object.entries(detailLabels)){
    const value=r.details?.[key];
    result[label]=['fingerprint','face'].includes(key)?statusLabel(value):key.endsWith('Date')?dateLabel(value):key==='paidPeriod'?periodLabel(value):text(value);
  }
  return result;
}

// Existing drafts, posted invoices and decisions by Finance must be corrected in Finance.
// Even a pending claim must stay visible there until it is reviewed.
function locks(db,unit,record){
  const linked=!!record?.reconciliations?.length;
  const documents=[...db.invoices,...db.drafts.filter(i=>!i.postedAt)].filter(i=>i.lot===unit.lot&&!i.voided);
  return {date:!!(unit.strDate && (linked||documents.length)),payment:linked||hasPayment(record?.details),documents};
}

// Validate on a temporary copy of one unit. Reuse the original date, checklist and payment
// rules, then commit only the validated fields. Never replace an earlier reconciliation.
export function saveEntry(db,mode,input,actor) {
  if(!Object.hasOwn(eventNames,mode)) throw Error('Pilih tindakan serah terima.');
  const u=lotOf(db,input.lot), h=db.handover.find(r=>r.lot===u.lot);
  const done=!!(h?.complete||u.str), editing=mode==='edit'||mode==='invitationEdit';
  const reason=editing?text(input.reason):'';
  if(editing&&(reason.length<5||reason.length>500)) throw Error('Isi alasan koreksi sepanjang 5–500 karakter.');
  if(!text(actor)) throw Error('Petugas wajib diisi.');
  if(done&&!editing) throw Error('Serah terima sudah selesai. Pilih Ubah STR untuk koreksi.');
  const record={lot:u.lot,checks:[...(h?.checks||[])],invitations:[...(h?.invitations||[])]};
  const stage={units:[{...u}],handover:[record],audit:[]};
  if(mode==='invite'){
    saveHandover(stage,{lot:u.lot,invite:true,invited:input.invited},actor);
  } else if(mode==='invitationEdit'){
    if(!record.invitations.length) throw Error('Belum ada undangan untuk dikoreksi.');
    if(!Array.isArray(input.invitations)||input.invitations.length!==record.invitations.length)
      throw Error('Koreksi tanggal tanpa menghapus atau menambah undangan.');
    record.invitations=[];
    for(const invited of input.invitations) saveHandover(stage,{lot:u.lot,invite:true,invited},actor);
    if(done && record.invitations.at(-1)>(h?.complete||u.strDate||''))
      throw Error('Undangan terakhir tidak boleh setelah tanggal STR.');
  } else {
    if(mode==='edit'&&!done) throw Error('Serah terima belum selesai. Pilih Selesaikan STR.');
    const a=h?.details||{}, complete=mode!=='checklist';
    // The first owner and the STR are one save. A failed date or checklist
    // must not leave behind a partially registered unit.
    if(complete&&!text(u.name)){
      const owner=text(input.owner);
      if(!owner||owner.length>120)throw Error('Isi nama pemilik (maks. 120 karakter).');
      stage.units[0].name=owner;
    }
    if(complete){
      const missing=handoverChecks.filter(k=>!(input.checks??record.checks).includes(k));
      if(missing.length)throw Error('Lengkapi checklist berikut sebelum menyelesaikan STR · '+missing.join(', ')+'.');
    }
    const data={...a,cmgDate:dateLabel(a.cmgDate),completed:h?.complete||u.strDate,...input,lot:u.lot,invite:false,complete,checks:input.checks??record.checks};
    saveHandover(stage,data,actor);
    if(complete){
      const b=record.details;
      b.officer=a.officer||actor;
      b.cmgDate=text(data.cmgDate)?dateKey(text(data.cmgDate)):'';
      if(text(data.cmgDate)&&!b.cmgDate) throw Error('Tanggal CMG tidak valid.');
      for(const key of ['pic','bast']){
        b[key]=text(data[key]);
        if(b[key].length>100) throw Error(detailLabels[key]+' maksimal 100 karakter.');
      }
      const locked=locks(db,u,h);
      if(paymentKeys.some(k=>String(b[k]||'')!==String(a[k]||''))){
        const month=p=>Number(p.slice(0,4))*12+Number(p.slice(5,7));
        const overlaps=hasPayment(b)&&locked.documents.some(i=>
          !b.paidPeriod||!b.advanceMonths||!i.period||
          (i.period>=b.paidPeriod && month(i.period)-month(b.paidPeriod)<b.advanceMonths));
        if(locked.payment||overlaps)
          throw Error('Pembayaran STR terkait dengan Finance. Periksa rekonsiliasi, draf atau invoice terlebih dahulu.');
      }
      if(done&&record.complete!==(h?.complete||u.strDate)){
        if(locked.date) throw Error('Tanggal STR terkait dengan rekonsiliasi, draf atau invoice. Periksa dengan Finance.');
        if((db.requests||[]).some(r=>r.lot===u.lot && dateKey(r.date)<record.complete && (!u.strDate||dateKey(r.date)>=u.strDate)))
          throw Error('Tanggal STR tidak boleh melewati tanggal laporan penghuni yang sudah tercatat.');
      }
      record.details={...a,...b};
    }
  }
  const next={...h,...record};
  const before=fields(h,u), after=fields(next,stage.units[0]);
  const changes=Object.keys(before).filter(k=>before[k]!==after[k]).map(label=>({label,from:before[label],to:after[label]}));
  if(!changes.length) throw Error('Tidak ada perubahan yang perlu disimpan.');
  const entry={event:eventNames[mode],entity:u.lot,actor,at:new Date().toISOString(),reason};
  next.changes=[...(h?.changes||[]),{...entry,changes}];
  if(h) Object.assign(h,next);
  else db.handover.push(next);
  if(mode!=='invite'&&mode!=='invitationEdit') Object.assign(u,unitDocuments(stage.units[0]));
  if(record.complete) Object.assign(u,{name:stage.units[0].name,str:true,strDate:record.complete});
  db.audit.push(entry);
  return next;
}

export function handoverDialog(ui,db,action,row,actor,finish,practiceLot,fixedUnit=false){
  const {modal,input,dateField,lot,detail,textarea,E,today}=ui;
  const reason=()=>textarea('reason','Alasan koreksi (min. 5 karakter)','',true);
  const save=(mode,values)=>{
    const saved=saveEntry(db,mode,values,actor);
    ui.focusHandover?.(saved.lot);
    return finish(eventNames[mode]+' '+saved.lot+' disimpan.');
  };
  if(action==='add-handover'){
    return modal('Buka STR berdasarkan nomor unit',lot(row?.lot||practiceLot),
      v=>editForm(lotOf(db,v.lot),'auto'),'Buka STR');
  }
  if(action==='add-invite'){
    const field=fixedUnit?detail('No. Unit',row.lot):lot(row?.lot||practiceLot);
    return modal('Catat Undangan',field+dateField('invited','Tanggal undangan',today()),
      v=>save('invite',fixedUnit?{...v,lot:row.lot}:v));
  }
  if(!row?.lot) throw Error('Pilih baris unit terlebih dahulu.');
  const u=lotOf(db,row.lot), h=db.handover.find(r=>r.lot===u.lot);
  if(action==='edit-invite'){
    if(!h?.invitations?.length) throw Error('Pilih unit yang sudah diundang.');
    return modal('Ubah Undangan · '+u.lot,detail('Pemilik',u.name)+detail('Tanggal STR',dateLabel(u.strDate))+
      h.invitations.map((v,i)=>dateField('invited'+i,'Undangan ke-'+(i+1),dateLabel(v))).join('')+reason(),
      v=>save('invitationEdit',{lot:u.lot,invitations:h.invitations.map((_,i)=>v['invited'+i]),reason:v.reason}));
  }
  if(action==='handover-history'){
    const historyValue=(label,v)=>label==='Checklist'?text(v).split(', ').filter(k=>handoverChecks.includes(k)).join(', '):v;
    const entries=[...(h?.changes||[]),...(u.unitChanges||[])].reverse().sort((a,b)=>b.at.localeCompare(a.at)).map(entry=>({...entry,changes:entry.changes
      .filter(c=>!(/kartu|no[.]? PPJB/i.test(c.label)))
      .map(c=>({label:c.label==='Telkom'?'ID Provider':c.label,from:historyValue(c.label,c.from),to:historyValue(c.label,c.to)}))
      .filter(c=>c.from!==c.to)})).filter(entry=>entry.changes.length);
    return modal('Riwayat Perubahan · '+u.lot,entries.length?entries.map(entry=>
      '<fieldset class="wide"><legend>'+E(entry.event)+' · '+E(dateTimeLabel(entry.at))+' · '+E(entry.actor)+'</legend>'+
      (entry.reason?'<p>'+E(entry.reason)+'</p>':'')+
      '<table class="invoice-lines"><thead><tr><th>Data</th><th>Sebelum</th><th>Sesudah</th></tr></thead><tbody>'+
      entry.changes.map(c=>'<tr><td>'+E(c.label)+'</td><td>'+E(c.from||'—')+'</td><td>'+E(c.to||'—')+'</td></tr>').join('')+
      '</tbody></table></fieldset>').join(''):'<p class="wide">Belum ada perubahan yang tercatat sejak pembaruan ini.</p>');
  }
  return editForm(u,action==='check-handover'&&!u.str?'checklist':'auto');

  function editForm(unit,mode){
    const r=db.handover.find(x=>x.lot===unit.lot), a=r?.details||{};
    const editing=!!(unit.str||r?.complete);
    if(mode==='auto'||editing)mode=editing?'edit':'complete';
    const locked=locks(db,unit,r);
    const checks=handoverChecks.map(x=>'<label class="check-option"><input type="checkbox" name="checks" value="'+E(x)+'" '+
      (r?.checks?.includes(x)?'checked':'')+'> '+E(x)+'</label>').join('');
    const count=(key,label)=>input(key,label,a[key]??'',{type:'number',attrs:'min="0" max="999" step="1"'});
    const meta=key=>input(key,detailLabels[key],a[key]||'',{attrs:'maxlength="100"'});
    const owner=unit.name||mode==='checklist'?detail('Pemilik',unit.name||'Belum diisi'):
      input('owner','Nama pemilik','',{required:true,attrs:'maxlength="120" autocomplete="off"'});
    const intro=owner+detail('Undangan terakhir',dateLabel(r?.invitations?.at(-1))||'—')+
      '<fieldset class="wide str-checks"><legend>'+(mode==='checklist'?'Checklist serah terima':'Checklist wajib')+'</legend>'+checks+'</fieldset>';
    const payment=locked.payment?'<p class="wide notice">Perubahan pembayaran perlu diperiksa Finance. Periksa rekonsiliasi, draf atau invoice unit ini.</p>'+
      paymentKeys.map(k=>detail(detailLabels[k],fields(r)[detailLabels[k]])).join(''):
      dateField('paidDate','Tanggal bayar IPL/SF',dateLabel(a.paidDate),false)+
      input('paidPeriod','Periode pembayaran IPL/SF',a.paidPeriod||'',{type:'month'})+
      count('advanceMonths','Bulan dibayar')+count('nextMonths','Bulan berikutnya');
    const body=mode==='checklist'?'':(locked.date?detail('Tanggal STR (terkait Finance)',dateLabel(unit.strDate)):
      dateField('completed','Tanggal STR',dateLabel(r?.complete||unit.strDate)||(editing?'':today())))+
      detail('Petugas STR',a.officer||actor)+
      meta('bast')+count('keys','Jumlah kunci')+dateField('cmgDate','Tanggal CMG',dateLabel(a.cmgDate),false)+meta('pic')+
      input('intercom','Interkom',a.intercom||'')+input('providerId','ID Provider',a.providerId||'')+accessFields(a)+
      '<details class="wide str-payment" '+(locked.payment||a.nextMonths?'open':'')+'><summary>Pembayaran IPL / SF '+(locked.payment?'· diperiksa Finance':'(bila ada)')+'</summary><div class="form-grid">'+payment+'</div></details>';
    const label=editing?'Simpan koreksi':mode==='checklist'?'Simpan checklist':'Selesaikan STR';
    return modal((editing?'Ubah STR':mode==='checklist'?'Checklist':'Selesaikan STR')+' · '+unit.lot,
      intro+body+documentFields(unit,dateField)+(editing?reason():''),
      (v,f)=>save(mode,{...v,lot:unit.lot,checks:f.getAll('checks')}),label);
  }
}
