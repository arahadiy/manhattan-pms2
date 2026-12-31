import {usesReports,buildingUnit,departmentStatus} from './readiness.mjs';
import {dateKey,dateJakarta} from './domain.mjs';
import {billingByLot,routinePreview,issueRoutine,outstanding,activeInvoices,coversComponent,chargeRows,normalizeCode,pay} from './operations.mjs';
import {allocateBank,previewAllocation,bankPending,debtorKey} from './bank.mjs';
import {invoiceNumber} from './invoice-print.mjs';

const fail=reason=>{throw Error(reason);};
function authorize(actor,role){
  if(!actor?.trim()||!['master','fin'].includes(role))fail('Hanya Finance atau GM yang dapat memproses tagihan.');
}
export const asOf=db=>db.practice?.normal?.day||db.practice?.building?.day||dateKey(dateJakarta());
const sum=(rows,value)=>rows.reduce((n,r)=>n+value(r),0);
function holds(db){
  const blocked=new Set(db.requests.filter(r=>r.kind==='dispute'&&!r.closedDate).map(r=>r.invoiceId));
  for(const a of db.approvals||[])if(a.status==='Menunggu')for(const k of a.locks||[])if(k.startsWith('invoice:'))blocked.add(k.slice(8));
  const credits=new Set(bankPending(db).filter(e=>e.lot).map(debtorKey));
  return i=>blocked.has(i.id)||credits.has(debtorKey(i));
}
function previous(db,period,held){
  return db.invoices.filter(i=>i.period<period&&outstanding(i)>0).map(i=>({
    id:i.id,number:invoiceNumber(i),key:debtorKey(i),name:i.recipient,party:i.party||'Pemilik',period:i.period,amount:outstanding(i),held:held(i)
  }));
}
export function routineRows(db,period,lot=''){
  const byLot=billingByLot(db), held=holds(db);
  const rows=[];
  for(const [key,unit] of byLot){
    const u=unit.units[0];
    if(lot?key!==lot:!(usesReports(db)&&buildingUnit(u))&&!u.name&&!unit.invoices.length&&!unit.meters.length&&!unit.charges.length&&!unit.contracts.length&&!unit.people.length&&!unit.orders.length)continue;
    const preview=routinePreview(unit,key,period);
    const issued=activeInvoices(unit,key,period);
    const prior=previous(unit,period,held);
    const missing=['ipl','we'].filter(c=>!issued.some(i=>coversComponent(i,c)));
    const pendingServices=issued.length?chargeRows(unit,period,key).filter(c=>c.status==='Belum ditagih'):[];
    const complete=issued.length>0&&!missing.length&&!pendingServices.length;
    const unsent=issued.filter(i=>!i.delivery);
    const left=sum(issued,outstanding);
    const owner=u.name, name=preview.recipient||owner||'Belum ada nama';
    const reason=pendingServices.length?'Layanan tambahan belum ditagih':issued.length&&missing.length?
      (missing.length===2?'IPL dan utilitas':missing[0]==='we'?'Listrik & air':'IPL/SF')+' belum terbit':preview.reason;
    const group=complete?(unsent.length?'unsent':left>0?'unpaid':'paid'):preview.reviewEarlier?.length?'held':preview.ready?(preview.multiple?'split':'ready'):'held';
    rows.push({lot:key,name,owner,unit:u,preview,prior,issued,pendingServices,missing,complete,unsent,left,reason,group,
      total:issued.length?sum(issued,i=>i.total):preview.ready?preview.issueTotal:null});
  }
  return rows;
}
// The printed prior balance is informational. It belongs to the original invoices,
// for the same named debtor and role, and never creates another receivable.
export function issueMonthly(db,period,selected,actor,role){
  authorize(actor,role);
  if(!selected?.length||new Set(selected.map(r=>r.lot)).size!==selected.length)fail('Pilih unit siap tagih yang berbeda.');
  const fresh=new Map(routineRows(db,period,selected.length===1?selected[0].lot:'').map(r=>[r.lot,r]));
  const chosen=selected.map(s=>{
    const r=fresh.get(s.lot);
    if(!r?.preview.ready||JSON.stringify([r.preview,r.prior])!==JSON.stringify([s.preview,s.prior]))
      fail('Tagihan '+s.lot+' berubah. Periksa kembali sebelum menerbitkan.');
    if(selected.length>1&&r.group!=='ready')fail('Periksa unit dengan beberapa penerima satu per satu.');
    return r;
  });
  const issued=issueRoutine(db,period,chosen.map(r=>r.lot),actor,role);
  const seen=new Set();
  for(const i of issued){
    if((db.practice?.normal||db.practice?.building)&&period===db.practice.period)i.issuedAt=asOf(db)+'T01:00:00.000Z';
    const key=debtorKey(i);
    if(seen.has(key))continue;
    seen.add(key);
    const prior=fresh.get(i.lot).prior.filter(p=>p.key===key&&!p.held);
    if(prior.length)i.priorBalance={amount:sum(prior,p=>p.amount),count:prior.length,day:asOf(db)};
  }
  return issued;
}
export function markDelivered(db,id,values,actor,role){
  authorize(actor,role);
  const i=db.invoices.find(b=>b.id===id&&!b.voided);
  if(!i||i.delivery)fail('Invoice tidak aktif atau pengiriman sudah dicatat.');
  if(db.approvals.some(a=>a.status==='Menunggu'&&a.locks?.includes('invoice:'+i.id)))fail('Tunggu keputusan GM sebelum mencatat pengiriman.');
  const {channel,confirmed}=values;
  const reference=String(values.reference||'').trim();
  if(!['WhatsApp','Email','Diserahkan langsung','Kurir'].includes(channel)||confirmed!==true||values.recipient!==i.recipient)
    fail('Periksa penerima dan konfirmasikan pengiriman.');
  if(!normalizeCode(reference)||reference.length<3||reference.length>120)
    fail('Isi referensi bukti kirim, 3–120 karakter.');
  const recordedAt=new Date().toISOString();
  const at=db.practice?.normal&&i.period===db.practice.period?asOf(db)+'T02:00:00.000Z':recordedAt;
  i.delivery={at,actor,channel,recipient:i.recipient,reference};
  db.audit.push({at:recordedAt,actor,entity:id,event:'pengiriman invoice dicatat',reason:channel});
  return i.delivery;
}
export function retractDelivery(db,id,reason,actor,role){
  authorize(actor,role);
  const i=db.invoices.find(b=>b.id===id&&!b.voided);
  if(role!=='master'||!i?.delivery||!reason?.trim()||reason.trim().length<5)fail('Hanya GM yang dapat mengoreksi catatan kirim dengan alasan.');
  db.audit.push({actor,at:new Date().toISOString(),entity:id,event:'koreksi catatan kirim',reason:reason.trim(),previous:{...i.delivery}});
  delete i.delivery;
}
export function payFull(db,id,expected,values,actor,role){
  authorize(actor,role);
  const i=db.invoices.find(b=>b.id===id&&!b.voided);
  if(!i||outstanding(i)!==expected||!expected)fail('Periksa sisa tagihan terbaru.');
  if(holds(db)(i))fail('Periksa sengketa, koreksi GM atau dana yang belum dialokasikan sebelum mencatat pelunasan.');
  if(values.verified!==true)fail('Periksa mutasi bank dan konfirmasi pembayaran.');
  return pay(db,{invoice:i.id,amount:expected,date:values.date,reference:values.reference},actor);
}

// A fast match needs an exact document number AND the full outstanding amount.
// The regular allocation preview must agree, including oldest-debt priority.
export function exactTransfer(db,i,actor,role){
  authorize(actor,role);
  if(!i||i.voided||outstanding(i)<=0||holds(db)(i))return;
  const identifiers=[i.id,invoiceNumber(i)].map(x=>x.trim().toUpperCase());
  const matches=bankPending(db).filter(b=>!b.lot&&identifiers.includes(b.description?.trim().toUpperCase()));
  if(matches.length!==1||matches[0].amount!==outstanding(i))return;
  const entry=matches[0], input={account:debtorKey(i),date:entry.date};
  try{
    const plan=previewAllocation(db,entry.id,input,actor,role);
    if(plan.lines.length===1&&plan.lines[0].invoice===i.id&&!plan.left&&plan.total===outstanding(i))
      return {entry,input,plan};
  }catch{ /* Closed dates or a review request require bank reconciliation. */ }
}

export function settleTransfer(db,id,bankId,actor,role){
  const i=db.invoices.find(x=>x.id===id);
  const match=exactTransfer(db,i,actor,role);
  if(!match||match.entry.id!==bankId)fail('Mutasi tidak lagi cocok. Buka Rekonsiliasi bank.');
  return allocateBank(db,bankId,{...match.input,verified:true,signature:match.plan.signature},actor,role);
}

// Always run against the physical building. A search narrows only the review
// list, never the scope of the action or its visible amount.
export function buildingRun(db,period){
  if(!usesReports(db))throw Error('Pilih ruang kerja atau latihan 308 unit.');
  const hk=departmentStatus(db,period,'hk'),eng=departmentStatus(db,period,'eng');
  const rows=routineRows(db,period).filter(r=>buildingUnit(r.unit));
  const held=[],ready=[],waiting=[],complete=[];
  const byLot=new Map();
  for(const e of [...hk.exceptions,...eng.exceptions]){
    const reasons=byLot.get(e.lot)||[];
    reasons.push(e.reason);byLot.set(e.lot,reasons);
  }
  for(const r of rows){
    const e=byLot.get(r.lot)||[],p=r.preview;
    if(r.complete){complete.push(r);continue;}
    if(!r.owner)e.unshift('Data pemilik belum lengkap');
    if(p.reviewEarlier?.length)e.push('Periksa layanan bulan sebelumnya');
    if(r.group==='split')e.push('Penanggung terpisah');
    if(!e.length&&r.group==='ready'&&p.ready&&p.invoiceCount===1&&r.total>0){ready.push(r);continue;}
    if(!e.length&&p.handoff&&r.reason===p.handoff&&(!hk.report||!eng.report||hk.book?.hold)){
      r.group='waiting';waiting.push(r);continue;
    }
    const duplicate=e.length&&['Meter belum ada','Tinjau SPV','Lengkapi penghuni','Lengkapi pemilik'].includes(r.reason);
    if(!duplicate&&r.reason&&r.reason!==p.handoff&&!e.includes(r.reason))e.push(r.reason);
    r.reason=e.join(' · ')||'Periksa jumlah tagihan';
    r.group='held';held.push(r);
  }
  const amount=sum(ready,r=>r.total);
  // The reviewed lot set and all billable values must still agree at click time.
  const token=JSON.stringify([period,hk.report?.at,eng.report?.at,ready.map(r=>[r.lot,r.preview,r.prior])]);
  return {period,hk,eng,rows,held,ready,waiting,complete,amount,token};
}
export function issueBuilding(db,period,token,actor,role){
  authorize(actor,role);
  const plan=buildingRun(db,period);
  if(!token||plan.token!==token)fail('Data tagihan berubah. Periksa kembali unit siap dan totalnya.');
  if(!plan.ready.length||plan.hk.book?.hold||!plan.hk.report||!plan.eng.report)fail('Belum ada unit siap. Periksa penyerahan HK dan Engineering.');
  const issued=issueMonthly(db,period,plan.ready,actor,role);
  db.audit.push({event:'terbit massal',entity:period,period,actor,at:new Date().toISOString(),count:issued.length,
    amount:plan.amount,hk:plan.hk.report.at,engineering:plan.eng.report.at,skipped:plan.held.length+plan.waiting.length});
  return issued;
}
