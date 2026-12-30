import {dateTimeLabel,money} from './domain.mjs';
import {periodLabel,billingByLot,activeDraft,billingPreview,saveCredit,strHold,reconcileSTR} from './operations.mjs';

const scopeLabels={ipl:'IPL/SF',we:'WE · air dan listrik',all:'Gabungan · IPL/SF + WE + OT',ot:'OT · layanan'};
export const scopeLabel=scope=>scopeLabels[scope||'all']||'Gabungan';
export const draftOpts=r=>({scope:r.scope||'all',months:r.months||1});
export const billLabel=i=>i.kind==='OT'?'OT':i.scope==='ipl'?'MC · IPL/SF':i.scope==='we'?'MC · WE':'MC · Gabungan';

export function billingControls(screen,batch) {
  const option=(value,text,current)=>'<option value="'+value+'" '+(value===current?'selected':'')+'>'+text+'</option>';
  return '<label>Jenis tagihan<select id="billing-scope">'+
    (screen==='we'?['we','all']:['ipl','all','ot']).map(s=>option(s,scopeLabel(s),batch.scope)).join('')+'</select></label>'+
    (batch.scope==='ipl'?'<label class="month-count">Jumlah bulan<select id="billing-months">'+
      Array.from({length:12},(_,i)=>option(i+1,String(i+1),batch.months)).join('')+'</select></label>':'');
}

// A batch spanning several months appears once in the active draft queue.
export function draftRows(db){
  const drafts=(db.drafts||[]).filter(d=>!d.postedAt&&!d.voided&&(!d.start||d.period===d.start));
  if(!drafts.length)return [];
  const byLot=billingByLot(db);
  return drafts.map(d=>{
    const ledger=byLot.get(d.lot), opts=draftOpts(d), combined=activeDraft(ledger,d.lot,d.period,opts);
    const p=billingPreview(ledger,d.lot,d.period,opts);
    return {...d,months:opts.months,status:p.stale?'Draf berubah':combined?'Draf':'Periksa periode',
      label:scopeLabel(opts.scope),amount:combined?.preview.issueTotal??d.preview.issueTotal,created:dateTimeLabel(d.at)};
  }).reverse();
}

export function monthDetails(r,E){
  if(!r.monthly)return '';
  const asMoney=n=>n==null?'—':money(n);
  return '<div class="wide month-preview"><h3>Rincian bulanan</h3><table class="invoice-lines"><thead><tr><th>Periode</th><th>Penerima</th><th>Tarif IPL / SF per m²</th><th>Potongan IPL / SF</th><th>Tagihan</th></tr></thead><tbody>'+
    r.monthly.map(m=>'<tr>'+[periodLabel(m.period),m.recipient,asMoney(m.rates?.ipl)+' / '+asMoney(m.rates?.sf),
      asMoney(m.credit)+' / '+asMoney(m.sfCredit||0),m.state==='Siap'?asMoney(m.issueTotal):m.status].map(v=>'<td>'+E(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

// Match IPL and SF independently. Both allocations and the review are committed together.
export function reviewHandover(ui,db,r,period,actor,finish){
  const {modal,detail,select,options,textarea,input,E,dialog}=ui;
  const h=strHold(db,r.lot);
  const review=db.handover.find(x=>x.lot===r.lot)?.reconciliations?.at(-1);
  if(!h){
    if(!review)throw Error('Tidak ada pembayaran STR yang menunggu pemeriksaan untuk '+r.lot+'.');
    const info=(key,label,entry)=>detail('Prabayar '+label,review[key]&&review[key]!=='none'?review[key]+' · '+entry.reference+' · '+money(entry.amount):'Tidak ada');
    return modal('Rekonsiliasi STR · '+r.lot,detail('Petugas',review.actor)+detail('Tanggal',dateTimeLabel(review.at))+
      info('creditId','IPL',review)+info('sfCreditId','SF',review.sf)+detail('Catatan',review.reason));
  }
  const first=h.paidPeriod||period;
  const [year,m]=first.split('-').map(Number);
  const last=new Date(Date.UTC(year,m-1+Math.max((h.advanceMonths||1)-1,0),1)).toISOString().slice(0,7);
  const pair=[['ipl','creditId'],['sf','sfCreditId']];
  const section=([part,key])=>{
    const title=part.toUpperCase();
    const choices=db.credits.filter(c=>c.lot===r.lot&&!c.voided&&(c.component||'ipl')===part&&(c.balance>0||review?.[key]===c.id))
      .map(c=>[c.id,c.id+' · '+c.reference+' · '+money(c.balance)+' · '+periodLabel(c.start)+'–'+periodLabel(c.end)]);
    return '<fieldset class="wide credit-section"><legend>'+title+'</legend>'+
      select(key,'Pemeriksaan '+title,options([...choices,['new','Catat prabayar '+title+' baru'],['none','Tanpa prabayar '+title]]))+
      '<div data-credit="'+part+'" class="form-grid" hidden>'+
      input(part+'Start','Periode awal',first,{type:'month',required:true})+input(part+'End','Periode akhir',last,{type:'month',required:true})+
      input(part+'Amount','Nilai '+title+' terverifikasi','',{required:true,attrs:'data-money inputmode="numeric"'})+
      input(part+'Ref','Referensi bukti '+title,'',{required:true})+'</div></fieldset>';
  };
  modal('Rekonsiliasi STR · '+r.lot,detail('Pemilik',r.owner)+detail('Periode STR',periodLabel(h.paidPeriod))+
    detail('Tanggal pembayaran',ui.model.dateLabel(h.paidDate))+detail('Bulan dibayar',h.advanceMonths||'Belum diisi')+
    '<p class="wide notice">Cocokkan bukti untuk setiap komponen. Jika bukti belum lengkap, batalkan dan lanjutkan setelah verifikasi.</p>'+
    pair.map(section).join('')+textarea('reason','Catatan pemeriksaan dan bukti (min. 5 karakter)','',true)+detail('Diperiksa oleh',actor),
    async v=>{
      const next=structuredClone(db);
      for(const [part,key] of pair){
        if(!v[key])throw Error('Pilih hasil pemeriksaan IPL dan SF.');
        if(v[key]==='new')v[key]=saveCredit(next,{lot:r.lot,component:part,start:v[part+'Start'],end:v[part+'End'],
          amount:v[part+'Amount'],reference:v[part+'Ref']},actor).id;
      }
      reconcileSTR(next,{...v,lot:r.lot},actor);
      Object.assign(db,next);
      return finish('Pembayaran STR '+r.lot+' sudah diperiksa. Periksa kembali rincian sebelum Generate.');
    },'Konfirmasi');
  const form=dialog.querySelector('form');
  for(const [part,key] of pair){
    const fields=form.querySelector('[data-credit="'+part+'"]');
    const toggle=()=>{
      fields.hidden=form.elements[key].value!=='new';
      for(const el of fields.querySelectorAll('input'))el.disabled=fields.hidden;
    };
    form.elements[key].addEventListener('change',toggle);
    toggle();
  }
}
