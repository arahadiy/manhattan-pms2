import {dateTimeLabel,money} from './domain.mjs';
import {periodLabel,billingByLot,activeDraft,billingPreview,strHold} from './operations.mjs';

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

// STR only links posted credits. New credits must pass their own approval first.
export function reviewHandover(ui,db,r,actor,propose){
  const {modal,detail,select,options,textarea}=ui;
  const h=strHold(db,r.lot);
  const review=db.handover.find(x=>x.lot===r.lot)?.reconciliations?.at(-1);
  if(!h){
    if(!review)throw Error('Tidak ada pembayaran STR yang menunggu pemeriksaan untuk '+r.lot+'.');
    const info=(key,label,entry)=>detail('Prabayar '+label,review[key]&&review[key]!=='none'?review[key]+' · '+entry.reference+' · '+money(entry.amount):'Tidak ada');
    return modal('Rekonsiliasi STR · '+r.lot,detail('Petugas',review.actor)+detail('Tanggal',dateTimeLabel(review.at))+
      info('creditId','IPL',review)+info('sfCreditId','SF',review.sf)+detail('Catatan',review.reason));
  }
  const pair=[['ipl','creditId'],['sf','sfCreditId']];
  const section=([part,key])=>{
    const title=part.toUpperCase();
    const choices=db.credits.filter(c=>c.lot===r.lot&&!c.voided&&(c.component||'ipl')===part&&(c.balance>0||review?.[key]===c.id))
      .map(c=>[c.id,c.id+' · '+c.reference+' · '+money(c.balance)+' · '+periodLabel(c.start)+'–'+periodLabel(c.end)]);
    return '<fieldset class="wide credit-section"><legend>'+title+'</legend>'+
      select(key,'Pemeriksaan '+title,options([...choices,['none','Tanpa prabayar '+title]]))+'</fieldset>';
  };
  return propose('Rekonsiliasi STR · '+r.lot,detail('Pemilik',r.owner)+detail('Periode STR',periodLabel(h.paidPeriod))+
    detail('Tanggal pembayaran',ui.model.dateLabel(h.paidDate))+detail('Bulan dibayar',h.advanceMonths||'Belum diisi')+
    '<p class="wide notice">Cocokkan bukti IPL dan SF. Jika prabayar belum tercatat, ajukan melalui Prabayar IPL/SF dan tunggu persetujuan GM. Pilih Tanpa prabayar hanya jika hasil pemeriksaan memastikan tidak ada pembayaran untuk komponen tersebut.</p>'+
    pair.map(section).join('')+textarea('reason','Catatan pemeriksaan dan bukti (min. 5 karakter)','',true)+detail('Diperiksa oleh',actor),
    v=>({lot:r.lot,creditId:v.creditId,sfCreditId:v.sfCreditId,reason:v.reason}));
}
