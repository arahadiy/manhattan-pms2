import {bankPending,debtorKey} from './bank.mjs';
import {dateJakarta,dateKey} from './domain.mjs';
import {assertOpen} from './periods.mjs';

export const rates=[5,7,10];
const month=p=>Number(p.slice(0,4))*12+Number(p.slice(5,7));
const asOf=()=>dateKey(dateJakarta()).slice(0,7);
export function configurePenalty(db,v,actor,role){
  if(role!=='master'||!actor?.trim())throw Error('Hanya GM yang dapat menetapkan denda.');
  const enabled=v.mode!=='off';
  if(!['off','difference','each','first'].includes(v.mode)||!['ipl','principal'].includes(v.base))
    throw Error('Pilih dasar dan cara menghitung denda.');
  if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(v.start))throw Error('Periksa periode mulai.');
  assertOpen(db,v.start);
  const stages=[1,Number(v.second),Number(v.third)];
  if(!stages.every((n,i)=>Number.isInteger(n)&&n<=36&&(!i||n>stages[i-1])))throw Error('Urutkan bulan tahap I, II, III dari 1 sampai 36.');
  if(enabled&&!v.confirm)throw Error('Konfirmasikan ketentuan terlebih dahulu.');
  if(!v.reason||v.reason.trim().length<5)throw Error('Isi alasan minimal 5 karakter.');
  db.penaltyPolicy={enabled,mode:v.mode,base:v.base,start:v.start,stages,actor,at:new Date().toISOString()};
  db.audit.push({...db.penaltyPolicy,event:'kebijakan denda',entity:v.start,reason:v.reason.trim()});
}

// Only assess a stage once per source invoice. Payments/notes reduce principal
// first. No compounding, backfilling missed stages, or billing a later occupier.
export function penaltyLines(db,period,lot,preview=false){
  const p=db.penaltyPolicy;
  if(!p?.enabled&&!preview||period>asOf()||p?.enabled&&period<p.start)return [];
  const policy=p?.enabled?p:{mode:'first',base:'ipl',stages:[1,2,3]};
  const rows=db.invoices.filter(i=>!i.voided&&(!lot||i.lot===lot));
  const previous=new Map();
  for(const i of rows)for(const charge of i.penalties||[]){
    const id=charge.sourceId,prior=previous.get(id)||{stage:0,amount:0};
    previous.set(id,{stage:Math.max(prior.stage,charge.stage),amount:prior.amount+charge.amount});
  }
  const {hold,credits}=db.penaltyHolds||penaltyHolds(db);
  const charges=[];
  for(const i of rows){
    if(i.kind!=='MC'||!i.due||i.period>=period||hold.has(i.id)||credits.has(debtorKey(i)))continue;
    const stage=policy.stages.indexOf(month(period)-month(i.due))+1;
    const prior=previous.get(i.id)||{stage:0,amount:0};
    if(!stage||stage<=prior.stage||policy.mode==='first'&&stage>1)continue;
    const principal=policy.base==='ipl'?(i.IPL||0)-(i.credit||0):i.total-(i.penalties||[]).reduce((n,c)=>n+c.amount,0)-(i.charges||[]).reduce((n,c)=>n+c.total,0);
    const base=Math.min(principal,i.total)-(i.paid||0)-(i.credited||0);
    if(!Number.isSafeInteger(base)||base<=0)continue;
    const rate=rates[stage-1],amount=Math.round(base*rate/100)-(policy.mode==='difference'?prior.amount:0);
    if(amount>0)charges.push({lot:i.lot,name:i.recipient,party:i.party||'Pemilik',sourceId:i.id,sourceNumber:i.number||'',period:i.period,stage,rate,base,amount});
  }
  return charges;
}
export function applyPenalties(db,lot,period,parts){
  if(!db.penaltyPolicy?.enabled)return;
  for(const {name,party,lot:unit,...line} of penaltyLines(db,period,lot)){
    const part=parts.find(x=>x.name===name&&x.kind===party);
    if(!part)continue;
    (part.penalties??=[]).push(line);
    part.total+=line.amount;
  }
}

export function penaltyHolds(db){
  const hold=new Set((db.requests||[]).filter(r=>r.kind==='dispute'&&!r.closedDate).map(r=>r.invoiceId));
  for(const a of db.approvals||[])if(a.status==='Menunggu')for(const lock of a.locks||[])if(lock.startsWith('invoice:'))hold.add(lock.slice(8));
  const credits=new Set((db.bankEntries?.length?bankPending(db):[]).filter(e=>e.lot).map(debtorKey));
  return {hold,credits};
}
