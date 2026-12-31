import {bookCheck} from './bon-register.mjs';
// The accounting date controls a posting. A later payment against an old invoice
// belongs to the payment month, never to the locked invoice month.
import {dateJakarta,dateKey} from './domain.mjs';
const current=()=>dateKey(dateJakarta()).slice(0,7);
const valid=p=>/^20\d\d-(0[1-9]|1[0-2])$/.test(p);
export const closure=(db,period)=>db.monthLocks?.find(r=>r.period===period&&!r.reopened);
export function assertOpen(db,iso){
  const period=String(iso).slice(0,7);
  if(!valid(period))throw Error('Periode pembukuan tidak valid.');
  if(closure(db,period))throw Error('Periode '+period+' sudah ditutup. Minta GM membuka kembali sebelum mengubah transaksi.');
}
export function openRange(db,start,end){
  if(!start||!end)return;
  const lock=db.monthLocks?.find(x=>!x.reopened&&x.period>=start.slice(0,7)&&x.period<=end.slice(0,7));
  if(lock)assertOpen(db,lock.period);
}
const sum=rows=>rows.reduce((n,x)=>n+x.amount,0);
export function reviewPeriod(db,period){
  if(!valid(period))throw Error('Pilih bulan pembukuan.');
  const bills=db.invoices.filter(i=>!i.voided&&i.period===period);
  const payments=db.payments.filter(p=>!p.voided&&p.date?.startsWith(period));
  const notes=db.creditNotes.filter(n=>!n.voided&&n.date?.startsWith(period));
  const entries=(db.bankEntries||[]).filter(e=>!e.voided&&e.date.startsWith(period));
  const snapshot={count:bills.length,billed:bills.reduce((n,i)=>n+i.total,0),payments:sum(payments),credits:sum(notes),bank:sum(entries)};
  const checks=[];
  const book=bookCheck(db,period,db.departmentReports?.find(r=>r.period===period&&r.kind==='hk'));
  if(book.hold)checks.push(book.hold);
  const count=(n,label)=>{if(n)checks.push(n+' '+label)};
  // Count actual bon numbers, including partially billed tickets. A later invoice
  // may already include an earlier ticket that arrived after the regular run.
  const pending=(db.charges||[]).filter(c=>c.bonId&&!c.voided&&c.period===period);
  if(pending.length){
    const posted=new Set();
    for(const i of db.invoices)if(!i.voided)for(const c of i.charges||[])if(c.bonId)posted.add(c.id);
    count(new Set(pending.filter(c=>!posted.has(c.id)).map(c=>c.bonId)).size,'bon layanan belum ditagih');
  }
  count(db.drafts.filter(r=>!r.postedAt&&!r.voided&&r.period===period).length,'draf belum diproses');
  count(entries.filter(e=>!e.lot).length,'transfer belum dicocokkan');
  count(db.orders.filter(o=>o.awaitingConfirmation&&dateKey(o.closing?.closeDate).startsWith(period)&&o.lines.some(l=>!l.removed&&!l.waived&&l.billable!==false)).length,'WO berbiaya menunggu konfirmasi TR');
  const ids=new Set(bills.map(i=>i.id)), paid=new Set(payments.map(p=>p.id));
  count((db.approvals||[]).filter(a=>a.status==='Menunggu'&&(
    a.locks?.some(k=>k.startsWith('invoice:')&&ids.has(k.slice(8)))||paid.has(a.target)||
    a.payload?.period===period||a.payload?.start<=period&&a.payload?.end>=period||
    ['break-save','credit-void','verify-str'].includes(a.action))).length,'pengajuan GM perlu diperiksa');
  const paidBy=new Map(),creditBy=new Map(),bankBy=new Map();
  for(const p of db.payments)if(!p.voided){
    paidBy.set(p.invoice,(paidBy.get(p.invoice)||0)+p.amount);
    if(p.bankId)bankBy.set(p.bankId,(bankBy.get(p.bankId)||0)+p.amount);
  }
  for(const n of db.creditNotes)if(!n.voided)creditBy.set(n.invoice,(creditBy.get(n.invoice)||0)+n.amount);
  count(bills.filter(i=>i.paid!==(paidBy.get(i.id)||0)||(i.credited||0)!==(creditBy.get(i.id)||0)||i.paid+(i.credited||0)>i.total).length,'saldo invoice tidak cocok dengan mutasi');
  count(entries.filter(e=>(bankBy.get(e.id)||0)>e.amount).length,'transfer melebihi mutasi bank');
  return {snapshot,checks};
}
function stamp(actor,reason){
  if(!actor?.trim()||!reason?.trim()||reason.trim().length<5)throw Error('Isi petugas dan alasan minimal 5 karakter.');
  return {actor,reason:reason.trim(),at:new Date().toISOString()};
}
function audit(db,period,event,entry){
  db.audit.push({event,entity:period,actor:entry.actor,reason:entry.reason,at:entry.at});
}
export function closePeriod(db,period,reason,actor,role){
  if(!['fin','master'].includes(role))throw Error('Hanya Finance atau GM dapat menutup periode.');
  assertOpen(db,period);
  if(period>=current())throw Error('Tunggu hingga bulan berakhir sebelum menutup periode.');
  const {snapshot,checks}=reviewPeriod(db,period);
  if(checks.length)throw Error(checks.join(' · '));
  const entry={period,snapshot,...stamp(actor,reason)};
  (db.monthLocks??=[]).push(entry);
  audit(db,period,'tutup buku',entry);
  return entry;
}
export function requestReopen(db,period,reason,actor,role){
  const row=closure(db,period);
  if(role!=='fin'||!row||row.pending)throw Error('Pilih periode tertutup tanpa pengajuan aktif sebagai Finance.');
  row.pending=stamp(actor,reason);
  audit(db,period,'permintaan buka buku',row.pending);
}
export function decideReopen(db,period,allow,reason,actor,role){
  const row=closure(db,period);
  if(role!=='master'||!row?.pending||typeof allow!=='boolean'||row.pending.actor.trim().toLowerCase()===actor.trim().toLowerCase())
    throw Error('Hanya GM dapat memutuskan permintaan Finance yang masih aktif.');
  const decision={...stamp(actor,reason),request:row.pending,allow};
  (row.decisions??=[]).push(decision);
  if(allow)row.reopened=decision;
  delete row.pending;
  audit(db,period,allow?'buka kembali buku':'tolak buka buku',decision);
}
