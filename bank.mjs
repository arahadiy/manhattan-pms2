// Incoming money is immutable. The unapplied balance is always derived from live
// payment rows, so reversing an allocation recovers the money exactly once.
import {dateJakarta,dateKey,parseMoney} from './domain.mjs';
import {dateLabel,normalizeCode,outstanding} from './operations.mjs';
import {assertOpen} from './periods.mjs';

const check=(ok,why)=>{if(!ok)throw Error(why);};
const today=()=>dateKey(dateJakarta());
const tidy=v=>String(v??'').trim();
const hasAccess=role=>['fin','master'].includes(role);
const officer=(actor,role)=>{
  check(hasAccess(role)&&tidy(actor),'Hanya Finance atau Master dapat mencatat transaksi.');
  return tidy(actor);
};
const cash=raw=>{
  const n=parseMoney(raw);
  check(Number.isSafeInteger(n)&&n>0&&n<=9e10,'Masukkan Rupiah bulat positif, maksimal 90 miliar.');
  return n;
};
const iso=raw=>{
  const v=tidy(raw);
  const d=dateKey(/^\d{4}-\d\d-\d\d$/.test(v)?dateLabel(v):v);
  check(d&&d<=today(),'Gunakan tanggal yang sah sampai hari ini (dd/mm/yyyy).');
  return d;
};
const entries=db=>db.bankEntries||[];
const lookup=(db,id)=>{
  const row=entries(db).find(e=>e.id===id);
  check(row&&!row.voided,'Pilih mutasi bank yang aktif.');
  return row;
};
const addAudit=(db,event,entity,actor,reason,at)=> (db.audit??=[]).push({event,entity,actor,reason,at});
export const debtorKey=row=>JSON.stringify([row.lot,row.recipient,row.party||'Pemilik']);
export function bankBalances(db){
  const amounts=new Map(entries(db).filter(e=>!e.voided).map(e=>[e.id,e.amount]));
  for(const p of db.payments)if(p.bankId&&!p.voided&&amounts.has(p.bankId)){
    amounts.set(p.bankId,amounts.get(p.bankId)-p.amount);
  }
  return amounts;
}
export function bankPending(db){
  const balances=bankBalances(db);
  return entries(db).filter(e=>balances.get(e.id)>0);
}
export function bankRemaining(db,entry){
  return entry.voided?0:entry.amount-db.payments.reduce((n,p)=>p.bankId===entry.id&&!p.voided?n+p.amount:n,0);
}
export function assertLinkedPayment(db,payment){
  if(!payment.bankId)return;
  const entry=lookup(db,payment.bankId);
  const inv=db.invoices.find(i=>i.id===payment.invoice);
  check(inv&&debtorKey(inv)===debtorKey(entry)&&payment.lot===entry.lot&&payment.recipient===entry.recipient&&
    entry.reference===payment.reference&&entry.date<=payment.date&&bankRemaining(db,entry)>=0,
    'Rincian alokasi tidak sesuai mutasi asal. Periksa bersama GM.');
}

export function previewDeposits(db,rows,actor,role){
  officer(actor,role);
  check(rows.length>=1&&rows.length<=500,'Pilih 1–500 transfer masuk.');
  const refs=new Set();
  for(const p of db.payments)if(!p.voided)refs.add(normalizeCode(p.reference));
  for(const e of entries(db))if(!e.voided)refs.add(normalizeCode(e.reference));
  return rows.map((r,index)=>{
    try{
      const reference=tidy(r.reference), description=tidy(r.description), key=normalizeCode(reference);
      check(key&&reference.length<=120&&!/[\u0000-\u001f]/.test(reference),'Isi ID transaksi bank (maks. 120 karakter).');
      check(!refs.has(key),'ID '+reference+' sudah digunakan. Periksa riwayat mutasi dan pembayaran.');
      check(description.length<=500,'Keterangan terlalu panjang.');
      const amount=cash(r.amount), date=iso(r.date);
      assertOpen(db,date);
      refs.add(key);
      return {reference,date,amount,description};
    }catch(error){throw Error('Transaksi '+(index+1)+' · '+error.message);}
  });
}
export function recordDeposits(db,rows,actor,role){
  const batch=previewDeposits(db,rows,actor,role);
  const at=new Date().toISOString();
  const saved=batch.map((item,index)=>({
    id:'BANK-'+String(entries(db).length+index+1).padStart(6,'0'),...item,actor,at
  }));
  (db.bankEntries??=[]).push(...saved);
  for(const e of saved)addAudit(db,'mutasi masuk',e.id,actor,e.reference,at);
  return saved;
}
export function cancelDeposit(db,id,reason,actor,role){
  check(role==='master'&&tidy(actor),'Hanya GM yang dapat membatalkan mutasi bank.');
  const e=lookup(db,id);
  assertOpen(db,e.date);
  check(!db.payments.some(p=>p.bankId===id&&!p.voided),'Batalkan semua alokasi melalui persetujuan GM dahulu.');
  check(tidy(reason).length>=5&&tidy(reason).length<=500,'Isi alasan pembatalan, 5–500 karakter.');
  const at=new Date().toISOString();
  e.voided={actor,reason:tidy(reason),at};
  addAudit(db,'batal mutasi',id,actor,e.voided.reason,at);
}

// Invoice identity is fixed at issuance, even when the unit has changed hands.
export function availableAccounts(db,entry,date=today()){
  const accounts=new Map();
  const binding=entry.lot?debtorKey(entry):null;
  for(const i of db.invoices){
    if(i.voided||!(outstanding(i)>0)||i.period>date.slice(0,7))continue;
    const id=debtorKey(i);
    if(binding&&binding!==id)continue;
    if(!accounts.has(id))accounts.set(id,{id,lot:i.lot,recipient:i.recipient,party:i.party||'Pemilik',balance:0});
    accounts.get(id).balance+=outstanding(i);
  }
  return [...accounts.values()].sort((a,b)=>a.lot.localeCompare(b.lot,'id',{numeric:true})||a.recipient.localeCompare(b.recipient));
}
export function previewAllocation(db,id,input,actor,role){
  officer(actor,role);
  const entry=lookup(db,id), date=iso(input.date);
  check(date>=entry.date,'Tanggal alokasi tidak boleh sebelum transfer masuk.');
  assertOpen(db,date);
  const key=input.account;
  check(!entry.lot||debtorKey(entry)===key,'Sisa dana hanya untuk unit dan penanggung tagihan yang sama.');
  const remaining=bankRemaining(db,entry);
  check(remaining>0&&remaining<=entry.amount,'Tidak ada dana yang dapat dialokasikan.');
  const cap=tidy(input.amount)?cash(input.amount):remaining;
  check(cap<=remaining,'Jumlah melebihi dana yang tersedia.');
  const invoices=db.invoices.filter(i=>!i.voided&&i.period<=date.slice(0,7)&&outstanding(i)>0&&debtorKey(i)===key)
    .sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
  check(invoices.length,'Tidak ada tagihan terbuka pada tanggal alokasi untuk pihak ini.');
  const locks=new Set((db.approvals||[]).filter(a=>a.status==='Menunggu').flatMap(a=>a.locks||[]));
  const lines=[];
  let total=0;
  for(const i of invoices){
    check(!locks.has('invoice:'+i.id),'Koreksi '+i.id+' menunggu keputusan GM. Periksa sebelum mengalokasikan.');
    const balance=outstanding(i), amount=Math.min(balance,cap-total);
    check(Number.isSafeInteger(amount)&&amount>0,'Periksa saldo invoice.');
    lines.push({invoice:i.id,period:i.period,due:i.due,balance,amount});
    total+=amount;
    if(total===cap)break;
  }
  const {lot,recipient,party='Pemilik'}=invoices[0];
  const signature=JSON.stringify([entry,key,db.payments.filter(p=>p.bankId===entry.id).map(p=>[p.id,p.amount,p.voided]),date,lines]);
  return {id,date,account:key,lot,recipient,party,remaining,lines,total,left:remaining-total,signature};
}

export function allocateBank(db,id,input,actor,role){
  const plan=previewAllocation(db,id,input,actor,role);
  check(input.verified===true&&input.signature===plan.signature,'Periksa kembali rincian transfer dan konfirmasi alokasi terbaru.');
  const entry=lookup(db,id), key=normalizeCode(entry.reference);
  check(!db.payments.some(p=>!p.voided&&p.bankId!==id&&normalizeCode(p.reference)===key),
    'ID transaksi ini sudah tercatat pada pembayaran lain.');
  // Validate everything before touching the ledger. Scan long payment histories once.
  let seq=0;
  for(const p of db.payments)seq=Math.max(seq,Number(String(p.id).split('-').at(-1))||0);
  const {lot,recipient,party,date}=plan, at=new Date().toISOString();
  const index=new Map(plan.lines.map(l=>[l.invoice,null]));
  for(const i of db.invoices)if(index.has(i.id))index.set(i.id,i);
  const payments=plan.lines.map(({invoice,amount})=>({
    id:'PAY-'+String(++seq).padStart(4,'0'),invoice,lot,recipient,reference:entry.reference,amount,date,actor,bankId:id
  }));
  Object.assign(entry,{lot,recipient,party});
  for(const p of payments){
    index.get(p.invoice).paid+=p.amount;
    db.payments.push(p);
    addAudit(db,'bayar',p.id,actor,'Alokasi '+id+' · '+p.invoice,at);
  }
  addAudit(db,'alokasi mutasi',id,actor,[lot,recipient,plan.total].join(' · '),at);
  return plan;
}
