// Demo workflow only. Role selection belongs to the browser, not an authenticated server.
// Every proposal is validated against a private staged copy. Nothing hits the live ledger
// until the GM reviews exactly the same values and the current business rules still pass.
import * as o from './operations.mjs';
import {money} from './domain.mjs';
import {assertBonFree,validateBookRange} from './bon-register.mjs';
import {assertOpen} from './periods.mjs';

const kinds={
  'invoice-void':'Pembatalan invoice',
  'payment-reverse':'Pembatalan pembayaran',
  'credit-note':'Penerbitan nota kredit',
  'credit-note-void':'Pembatalan nota kredit',
  'charge-void':'Pembatalan layanan',
  'bon-number':'Koreksi nomor bon',
  'bon-range':'Koreksi batas buku bon',
  'break-save':'Perubahan IPL break',
  'credit-save':'Pencatatan prabayar',
  'credit-void':'Pembatalan prabayar',
  'verify-str':'Rekonsiliasi STR'
};
const clean=v=>String(v??'').trim();
function person(name){
  const result=clean(name);
  if(!result||result.length>500)throw Error('Nama petugas wajib diisi.');
  return result;
}
function reasonFor(value){
  const why=clean(value);
  if(why.length<5||why.length>500)throw Error('Alasan wajib diisi, 5–500 karakter.');
  return why;
}
function normalize(db,action,input){
  if(!Object.hasOwn(kinds,action)||!input)throw Error('Jenis koreksi tidak valid.');
  const reason=reasonFor(input.reason);
  const lot=()=>o.lotOf(db,input.lot).lot;
  switch(action){
    case 'break-save':return {lot:lot(),from:clean(input.from),until:clean(input.until),reason};
    case 'credit-save':return {lot:lot(),component:clean(input.component),start:clean(input.start),end:clean(input.end),reference:clean(input.reference),amount:clean(input.amount),reason};
    case 'verify-str':return {lot:lot(),creditId:clean(input.creditId),sfCreditId:clean(input.sfCreditId),reason};
    case 'credit-note':return {invoice:clean(input.invoice),amount:clean(input.amount),reason};
    case 'bon-number':return {id:clean(input.id),period:clean(input.period),number:input.number,reason};
    case 'bon-range':return {id:clean(input.id),period:clean(input.period),first:input.first,last:input.last,reason};
    case 'charge-void':return {id:clean(input.id),period:clean(input.period),reason};
    default:return {id:clean(input.id),reason};
  }
}

function find(rows,id){
  const row=rows.find(r=>r.id===id);
  if(!row)throw Error('Catatan yang dipilih tidak ditemukan. Muat ulang data.');
  return row;
}

const range=b=>b?o.dateLabel(b.from)+'–'+o.dateLabel(b.until):'Tanpa IPL break';
const creditText=c=>c?c.id+' · '+c.reference+' · '+money(c.amount)+' · saldo '+money(c.balance):'tanpa prabayar';
const period=(a,b)=>o.periodLabel(a)+'–'+o.periodLabel(b);
const sum=(rows,get)=>rows.reduce((total,r)=>total+get(r),0);

// Copy only affected records. Avoid cloning a decade of unrelated invoices, audit rows
// or work order photographs merely to validate one payment reversal.
function prepare(db,action,p,actor){
  const draft={...db,audit:[]}, changed=[];
  function stage(key,choose,copy=r=>({...r})){
    const old=db[key];
    draft[key]=old.map(r=>{
      if(!choose(r))return r;
      const next=copy(r);
      changed.push(()=>Object.assign(r,next));
      return next;
    });
    changed.push(()=>old.push(...draft[key].slice(old.length)));
  }
  const snapshot=[];
  let target=p.id,lot,detail,amount=null,locks;
  if(['payment-reverse','invoice-void','credit-note','credit-note-void'].includes(action)){
    const payment=action==='payment-reverse'?find(db.payments,p.id):null;
    const note=action==='credit-note-void'?find(db.creditNotes,p.id):null;
    const inv=find(db.invoices,payment?.invoice??note?.invoice??p.invoice??p.id);
    lot=inv.lot;
    const group=action==='invoice-void'?o.voidGroup(db,inv):[inv];
    const ids=new Set(group.map(i=>i.id));
    const notes=db.creditNotes.filter(n=>ids.has(n.invoice));
    snapshot.push(group,notes,db.payments.filter(r=>ids.has(r.invoice)));
    locks=group.map(i=>'invoice:'+i.id);
    stage('invoices',i=>ids.has(i.id));
    if(inv.voided)throw Error('Invoice sudah dibatalkan.');
    const ref=inv.id+' · '+inv.recipient+' · sisa '+money(o.outstanding(inv));
    if(payment){
      stage('payments',r=>r===payment);
      if(payment.voided||inv.paid<payment.amount)throw Error('Pembayaran sudah dibatalkan atau saldo berubah.');
      o.reversePayment(draft,p.id,p.reason,actor);
      amount=payment.amount;
      detail=ref+' · '+payment.reference+' · '+o.dateLabel(payment.date)+' · sisa baru '+money(o.outstanding(inv)+amount);
    }else{
      stage('creditNotes',n=>ids.has(n.invoice));
      if(note){
        if(note.voided||inv.credited<note.amount)throw Error('Nota kredit sudah dibatalkan atau saldo berubah.');
        o.voidCreditNote(draft,p.id,p.reason,actor);
        amount=note.amount;
        detail=ref+' · sisa baru '+money(o.outstanding(inv)+amount);
      }else if(action==='credit-note'){
        const next=o.addCreditNote(draft,p,actor);
        target=inv.id;
        amount=next.amount;
        detail=ref+' · sisa baru '+money(o.outstanding(inv)-amount);
      }else{
        stage('credits',c=>c.lot===lot);
        snapshot.push(db.credits.filter(c=>c.lot===lot));
        for(const i of group){
          if(i.lot!==lot)throw Error('Kelompok invoice tidak sesuai unit.');
          for(const use of i.creditUse||[]){
            if(find(db.credits,use.id).lot!==lot)throw Error('Unit prabayar tidak sesuai invoice.');
          }
        }
        o.voidInvoice(draft,p.id,p.reason,actor);
        for(const c of draft.credits)if(c.lot===lot&&c.balance>c.amount)throw Error('Pengembalian melebihi nilai prabayar.');
        amount=sum(group,i=>i.total);
        detail=group.map(i=>i.id+' · '+i.recipient+' · '+money(i.total)).join(' / ')+
          ' · piutang dihapus '+money(sum(group,o.outstanding))+
          ' · prabayar kembali '+money(sum(group,i=>(i.credit||0)+(i.sfCredit||0)))+
          ' · nota ikut batal '+(notes.filter(n=>!n.voided).map(n=>n.id).join(', ')||'—');
      }
    }
  }else if(action==='bon-number'){
    assertOpen(db,p.period);
    const rows=db.charges.filter(c=>c.bonId&&c.bonId===p.id);
    const old=rows[0]?.bonNumber;
    if(!old||rows.some(c=>c.period!==p.period||c.bonNumber!==old||c.lot!==rows[0].lot||c.voided))
      throw Error('Pilih bon aktif yang belum ditagih dan belum pernah dibatalkan.');
    if(old===p.number)throw Error('Nomor bon tidak berubah.');
    if(db.invoices.some(i=>i.charges?.some(x=>x.bonId===p.id||rows.some(r=>r.id===x.id))))
      throw Error('Nomor bon yang pernah ditagih tidak boleh diubah.');
    if(db.practice?.building?.bons.some(t=>t.number===old||t.number===p.number))
      throw Error('Nomor pada bon latihan sudah ditentukan.');
    assertBonFree({...db,charges:db.charges.filter(c=>c.bonId!==p.id)},p.number);
    snapshot.push(rows);
    lot=rows[0].lot;
    amount=sum(rows,r=>r.total);
    detail=o.periodLabel(p.period)+' · '+old+' → '+p.number+' · '+rows.length+' layanan, biaya tetap';
    locks=rows.map(c=>'charge:'+c.id);
    stage('charges',c=>c.bonId===p.id,c=>({...c,bonNumber:p.number,reference:p.number}));
    draft.audit.push({event:'koreksi nomor bon',actor,entity:p.id,lot,period:p.period,previous:old,number:p.number,reason:p.reason,at:new Date().toISOString()});
  }else if(action==='bon-range'){
    const book=db.bonBooks?.find(x=>x.period===p.period&&x.first===p.id);
    if(!book)throw Error('Pilih batas buku yang sudah dicatat HK.');
    validateBookRange(db,p,book);
    if(book.first===p.first&&book.last===p.last)throw Error('Rentang bon tidak berubah.');
    snapshot.push(book);
    lot='Semua unit';
    target=o.periodLabel(p.period);
    detail=book.first+' – '+book.last+' → '+p.first+' – '+p.last;
    locks=['book:'+p.period+':'+book.key];
    const at=new Date().toISOString();
    stage('bonBooks',b=>b===book,b=>({...b,first:p.first,last:p.last,correctedBy:actor,correctedAt:at}));
    draft.audit.push({event:'koreksi batas buku bon',actor,entity:p.period,period:p.period,previous:[book.first,book.last],first:p.first,last:p.last,reason:p.reason,at});
  }else if(action==='charge-void'){
    const row=find(o.chargeRows(db,p.period),p.id);
    lot=row.lot;
    snapshot.push(row);
    if(row.source==='Work Order'){
      stage('orders',o=>o.id===row.reference,r=>({...r,lines:r.lines.map(l=>({...l}))}));
    }else if(row.source==='Housekeeping'&&!row.bonId)stage('contracts',c=>c.id===row.contract);
    else stage('charges',c=>c.id===row.id);
    o.voidCharge(draft,p.id,p.period,p.reason,actor);
    amount=row.total;
    detail=[o.periodLabel(row.period),row.label,row.source,row.reference].join(' · ');
    locks=['charge:'+p.id];
  }else if(action==='credit-void'){
    const credit=find(db.credits,p.id);
    lot=credit.lot;
    snapshot.push(credit);
    stage('credits',c=>c===credit);
    o.voidCredit(draft,p.id,p.reason,actor);
    amount=credit.balance;
    detail=creditText(credit)+' · '+period(credit.start,credit.end);
    locks=['credit:'+p.id];
  }else{
    lot=p.lot;
    target=lot;
    const unit=o.lotOf(db,lot);
    snapshot.push([unit.name,unit.area,unit.strDate]);
    if(action==='break-save'){
      stage('units',u=>u===unit);
      o.saveBreak(draft,p,actor);
      const next=o.lotOf(draft,lot).iplBreak;
      if(range(next)===range(unit.iplBreak))throw Error('Periode IPL break tidak berubah.');
      amount=null;
      detail=range(unit.iplBreak)+' → '+range(next);
      snapshot.push(unit.iplBreak,db.invoices.filter(i=>i.lot===lot&&!i.voided&&o.coversComponent(i,'ipl')).map(i=>i.id));
      locks=['break:'+lot];
    }else if(action==='credit-save'){
      stage('credits',()=>false);
      const c=o.saveCredit(draft,p,actor);
      amount=c.amount;
      target=c.reference;
      detail=p.component.toUpperCase()+' · '+period(c.start,c.end)+' · '+c.reference;
      locks=['advance:'+lot+':'+p.component+':'+o.normalizeCode(c.reference)];
    }else if(action==='verify-str'){
      stage('handover',h=>h.lot===lot,h=>({...h,reconciliations:[...h.reconciliations||[]]}));
      const h=db.handover.find(r=>r.lot===lot&&r.complete);
      const selected=[p.creditId,p.sfCreditId].map(id=>id==='none'?null:find(db.credits,id));
      o.reconcileSTR(draft,p,actor);
      snapshot.push(h,selected);
      amount=selected.reduce((n,c)=>n+(c?.amount||0),0);
      detail='STR '+o.dateLabel(h.complete)+' · '+o.periodLabel(h.details.paidPeriod)+' · '+h.details.advanceMonths+
        ' bulan · IPL '+creditText(selected[0])+' · SF '+creditText(selected[1]);
      locks=['str:'+lot,...selected.filter(Boolean).map(c=>'credit:'+c.id)];
    }else throw Error('Jenis koreksi tidak valid.');
  }

  const visible={action,label:kinds[action],lot,target,detail,amount,reason:p.reason};
  const basis=JSON.stringify([p,visible,snapshot]);
  return {visible,basis,locks,commit(id){
    for(const apply of changed)apply();
    for(const record of draft.audit)db.audit.push({...record,approvalId:id});
  }};
}

export function requestCorrection(db,action,input,actor,role){
  if(role!=='fin')throw Error('Hanya Finance yang dapat mengajukan koreksi.');
  actor=person(actor);
  const payload=normalize(db,action,input);
  const {visible,basis,locks}=prepare(db,action,payload,actor);
  const existing=db.approvals.find(r=>r.status==='Menunggu'&&r.locks.some(k=>locks.includes(k)));
  if(existing)throw Error('Pengajuan '+existing.id+' masih menunggu keputusan GM.');
  const id='GM-'+String(db.approvals.length+1).padStart(5,'0');
  const at=new Date().toISOString();
  const row={id,...visible,actor,at,status:'Menunggu',payload,basis:JSON.stringify([id,actor,at,basis]),locks};
  db.approvals.push(row);
  db.audit.push({event:'pengajuan koreksi',entity:id,actor,at,reason:row.reason});
  return row;
}

export function decideCorrection(db,id,approve,comment,actor,role){
  if(role!=='master')throw Error('Hanya GM (Master) yang dapat memutuskan pengajuan.');
  actor=person(actor);
  const row=find(db.approvals,id);
  if(row.status!=='Menunggu'||typeof approve!=='boolean')throw Error('Pilih pengajuan yang masih menunggu.');
  if(o.normalizeCode(actor)===o.normalizeCode(row.actor))throw Error('Pengaju tidak boleh memutuskan koreksinya sendiri.');
  const message=approve?clean(comment):reasonFor(comment);
  if(message.length>500)throw Error('Catatan maksimal 500 karakter.');
  if(approve){
    const p=normalize(db,row.action,row.payload);
    const prepared=prepare(db,row.action,p,actor);
    if(JSON.stringify([row.id,row.actor,row.at,prepared.basis])!==row.basis||Object.keys(prepared.visible).some(k=>row[k]!==prepared.visible[k])){
      throw Error('Data telah berubah. Tolak pengajuan ini dan minta Finance mengajukan ulang.');
    }
    prepared.commit(id);
  }
  const decidedAt=new Date().toISOString();
  Object.assign(row,{status:approve?'Disetujui':'Ditolak',decidedBy:actor,decidedAt,comment:message});
  db.audit.push({event:approve?'koreksi disetujui':'koreksi ditolak',entity:id,actor,at:decidedAt,reason:message||row.reason});
  return row;
}
