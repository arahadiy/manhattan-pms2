import {dateKey, dateTimeLabel} from './domain.mjs';
import {dateLabel, periodLabel, lotOf, saveHandover, handoverChecks} from './operations.mjs';

const text = value => String(value ?? '').trim();
const hasPayment = a => !!(a?.paidDate || a?.paidPeriod || a?.advanceMonths);
const paymentKeys = ['paidDate','paidPeriod','advanceMonths','nextMonths'];
const eventNames = {
  invite:'Undangan', invitationEdit:'Koreksi undangan', checklist:'Checklist',
  complete:'Serah terima', edit:'Koreksi STR'
};
const detailLabels = {
  cmgDate:'Tanggal CMG',pic:'PIC',ppjb:'No. PPJB',bast:'No. BAST',officer:'Petugas STR',
  paidDate:'Tanggal bayar IPL/SF',paidPeriod:'Bulan mulai',advanceMonths:'Bulan dibayar',nextMonths:'Bulan berikutnya',
  keys:'Jumlah kunci',cards:'Jumlah kartu',accessCard:'No. kartu akses',intercom:'Interkom',telkom:'Telkom'
};
function fields(record) {
  const r=record||{}, result={
    'Undangan':(r.invitations||[]).map(dateLabel).join(' · '),
    'Checklist':(r.checks||[]).join(', '),'Tanggal STR':dateLabel(r.complete)
  };
  for(const [key,label] of Object.entries(detailLabels)){
    const value=r.details?.[key];
    result[label]=key.endsWith('Date')?dateLabel(value):key==='paidPeriod'?periodLabel(value):text(value);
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
    const data={...a,cmgDate:dateLabel(a.cmgDate),completed:h?.complete||u.strDate,...input,lot:u.lot,invite:false,complete,checks:input.checks??record.checks};
    saveHandover(stage,data,actor);
    if(complete){
      const b=record.details;
      b.officer=a.officer||actor;
      b.cmgDate=text(data.cmgDate)?dateKey(text(data.cmgDate)):'';
      if(text(data.cmgDate)&&!b.cmgDate) throw Error('Tanggal CMG tidak valid.');
      for(const key of ['pic','ppjb','bast']){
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
  const before=fields(h), after=fields(next);
  const changes=Object.keys(before).filter(k=>before[k]!==after[k]).map(label=>({label,from:before[label],to:after[label]}));
  if(!changes.length) throw Error('Tidak ada perubahan yang perlu disimpan.');
  const entry={event:eventNames[mode],entity:u.lot,actor,at:new Date().toISOString(),reason};
  next.changes=[...(h?.changes||[]),{...entry,changes}];
  if(h) Object.assign(h,next);
  else db.handover.push(next);
  if(record.complete) Object.assign(u,{str:true,strDate:record.complete});
  db.audit.push(entry);
  return next;
}

export function handoverDialog(ui,db,action,row,actor,finish,practiceLot){
  const {modal,input,dateField,lot,detail,textarea,E,today}=ui;
  const reason=()=>textarea('reason','Alasan koreksi (min. 5 karakter)','',true);
  const save=(mode,values)=>{
    const saved=saveEntry(db,mode,values,actor);
    ui.focusHandover?.(saved.lot);
    return finish(eventNames[mode]+' '+saved.lot+' disimpan.');
  };
  if(action==='add-handover'){
    return modal('Tambah Serah Terima',lot(row?.lot||practiceLot),
      v=>editForm(lotOf(db,v.lot),'complete'),'Lanjut');
  }
  if(action==='add-invite'){
    return modal('Catat Undangan',lot(row?.lot||practiceLot)+dateField('invited','Tanggal undangan',today()),
      v=>save('invite',v));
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
    const entries=[...(h?.changes||[])].reverse();
    return modal('Riwayat Perubahan · '+u.lot,entries.length?entries.map(entry=>
      '<fieldset class="wide"><legend>'+E(entry.event)+' · '+E(dateTimeLabel(entry.at))+' · '+E(entry.actor)+'</legend>'+
      (entry.reason?'<p>'+E(entry.reason)+'</p>':'')+
      '<table class="invoice-lines"><thead><tr><th>Data</th><th>Sebelum</th><th>Sesudah</th></tr></thead><tbody>'+
      entry.changes.map(c=>'<tr><td>'+E(c.label)+'</td><td>'+E(c.from||'—')+'</td><td>'+E(c.to||'—')+'</td></tr>').join('')+
      '</tbody></table></fieldset>').join(''):'<p class="wide">Belum ada perubahan yang tercatat sejak pembaruan ini.</p>');
  }
  return editForm(u,action==='check-handover'?'checklist':action==='edit-handover'?'edit':'complete');

  function editForm(unit,mode){
    const r=db.handover.find(x=>x.lot===unit.lot), a=r?.details||{}, editing=mode==='edit';
    if(editing&&!unit.str) throw Error('Serah terima belum selesai. Pilih Selesaikan STR.');
    if(!editing&&unit.str) throw Error('Serah terima sudah selesai. Pilih Ubah STR untuk koreksi.');
    if(mode!=='checklist'&&!unit.name) throw Error('Isi nama pemilik di Lot Master File terlebih dahulu.');
    const locked=locks(db,unit,r);
    const checks=handoverChecks.map(x=>'<label class="check-option"><input type="checkbox" name="checks" value="'+E(x)+'" '+
      (r?.checks?.includes(x)?'checked':'')+'> '+E(x)+'</label>').join('');
    const count=(key,label)=>input(key,label,a[key]??'',{type:'number',attrs:'min="0" max="999" step="1"'});
    const meta=key=>input(key,detailLabels[key],a[key]||'',{attrs:'maxlength="100"'});
    const intro=detail('Pemilik',unit.name)+detail('Undangan terakhir',dateLabel(r?.invitations.at(-1)))+
      '<fieldset class="wide"><legend>Kelengkapan serah terima</legend>'+checks+'</fieldset>';
    const payment=locked.payment?'<p class="wide notice">Perubahan pembayaran perlu diperiksa Finance. Periksa rekonsiliasi, draf atau invoice unit ini.</p>'+
      paymentKeys.map(k=>detail(detailLabels[k],fields(r)[detailLabels[k]])).join(''):
      dateField('paidDate','Tanggal bayar IPL/SF',dateLabel(a.paidDate),false)+
      input('paidPeriod','Periode pembayaran IPL/SF',a.paidPeriod||'',{type:'month'})+
      count('advanceMonths','Bulan dibayar')+count('nextMonths','Bulan berikutnya');
    const body=mode==='checklist'?'':(locked.date?detail('Tanggal STR (terkait Finance)',dateLabel(unit.strDate)):
      dateField('completed','Tanggal STR',dateLabel(unit.strDate)||today()))+
      detail('Petugas STR',a.officer||actor)+dateField('cmgDate','Tanggal CMG',dateLabel(a.cmgDate),false)+
      meta('pic')+meta('ppjb')+meta('bast')+payment+
      count('keys','Jumlah kunci')+count('cards','Jumlah kartu akses')+input('accessCard','Nomor kartu akses',a.accessCard||'')+
      input('intercom','Interkom',a.intercom||'')+input('telkom','Telkom',a.telkom||'')+(editing?reason():'');
    return modal((editing?'Ubah STR':mode==='checklist'?'Checklist':'Selesaikan STR')+' · '+unit.lot,intro+body,
      (v,f)=>save(mode,{...v,lot:unit.lot,checks:f.getAll('checks')}));
  }
}
