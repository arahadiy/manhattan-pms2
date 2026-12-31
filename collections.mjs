import {channels,dateKey,dateJakarta,statuses,money} from './domain.mjs';
import {dateLabel,outstanding,monthBounds} from './operations.mjs';
import {updateCase} from './cases.mjs';
import {bankPending,debtorKey} from './bank.mjs';

const today=()=>dateKey(dateJakarta());
const system='Sistem penagihan';
const active=r=>!r.closedDate&&r.status!==statuses[3]&&!r.referredTo;
const overdue=(bill,day)=>bill.due&&bill.due<day&&outstanding(bill)>0;
export const ageLabels=['1–30 hari','31–60 hari','61–90 hari','Lebih dari 90 hari'];
const bucket=days=>days<=30?0:days<=60?1:days<=90?2:3;

// Match by immutable invoice ID, never by the current occupant of the unit.
function indexCases(db,withBalances=false){
  const assigned=new Map(),disputes=new Map(),holds=new Set();
  for(const r of db.requests){
    if(!r.invoiceId||!active(r))continue;
    if(r.kind==='collection')assigned.set(r.invoiceId,r);
    if(r.kind==='dispute')disputes.set(r.invoiceId,r);
  }
  for(const a of db.approvals||[])if(a.status==='Menunggu'){
    for(const key of a.locks||[])if(key.startsWith('invoice:'))holds.add(key.slice(8));
  }
  const credits=new Set();
  if(withBalances&&db.bankEntries?.length){
    for(const entry of bankPending(db))if(entry.lot)credits.add(debtorKey(entry));
  }
  return {assigned,disputes,holds,credits};
}

// Append once per overdue bill. Login, reload and saving the same ledger must be idempotent.
// A settled, untouched task may retire automatically. A human case always stays with TR.
export function syncCollections(db,day=db.practice?.normal?.day||db.practice?.building?.day||today()){
  const {assigned,disputes,holds}=indexCases(db);
  const ids=new Set(db.requests.map(r=>r.id));
  const date=dateLabel(day);
  let changes=0;
  for(const i of db.invoices){
    const r=assigned.get(i.id);
    if(r){
      if(r.autoCollection&&r.lot===i.lot&&r.name===i.recipient&&r.status===statuses[2]&&
        !r.events?.length&&!r.escalated&&!disputes.has(i.id)&&!holds.has(i.id)&&outstanding(i)===0){
        const note=i.voided?'Invoice dibatalkan.':'Saldo tagihan telah selesai.';
        Object.assign(r,{status:statuses[3],closedBy:system,closedDate:date,
          events:[{actor:system,role:'system',at:new Date().toISOString(),action:'note',note}]});
        changes++;
      }
      continue;
    }
    if(!overdue(i,day)||!i.id||!i.lot||!i.recipient)continue;
    let id='AR-'+i.id, suffix=1;
    while(ids.has(id))id='AR-'+i.id+'-'+(++suffix);
    ids.add(id);
    const task={
      id,kind:'collection',direct:true,autoCollection:true,invoiceId:i.id,
      lot:i.lot,name:i.recipient,reporter:i.party||'Pemilik',date,via:'Sistem',
      category:'Layanan Penghuni',status:statuses[2],dept:'Finance',coordinator:'TR',pic:'TR dan Finance',
      due:date,description:'Tugas otomatis TR · Periksa tagihan yang jatuh tempo '+dateLabel(i.due)+' bersama Finance.',
    };
    db.requests.push(task);
    assigned.set(i.id,task);
    changes++;
  }
  return changes;
}

function indexedRow(i,index,day){
  const task=index.assigned.get(i.id), dispute=index.disputes.get(i.id);
  const days=(Date.parse(day)-Date.parse(i.due))/86400000;
  const events=task?.events||[];
  const last=events.findLast(e=>e.reminder), promise=events.findLast(e=>e.reminder?.promised)?.reminder.promised||'';
  const hold=!task?'Tugas belum tersedia':task.lot!==i.lot||task.autoCollection&&task.name!==i.recipient?'Periksa identitas':
    dispute?'Ada keberatan':index.holds.has(i.id)?'Menunggu koreksi':task.escalated?'Menunggu GM':
    index.credits.size&&index.credits.has(debtorKey(i))?'Periksa saldo bank':
    task.status!==statuses[2]?'Perlu ditinjau ulang':'';
  return {bill:i,task,days,bucket:bucket(days),balance:outstanding(i),hold,dispute,last,promise,
    broken:!!promise&&promise<day,attempts:events.reduce((n,e)=>n+Number(!!e.reminder),0)};
}

export function collectionRows(db,day=db.practice?.normal?.day||db.practice?.building?.day||today()){
  const index=indexCases(db,true), rows=[];
  for(const i of db.invoices)if(overdue(i,day))rows.push(indexedRow(i,index,day));
  return rows.sort((a,b)=>Number(b.broken)-Number(a.broken)||b.days-a.days||b.balance-a.balance);
}

export function collectable(db,id,role){
  if(!['cs','fin','master'].includes(role))throw Error('Hanya TR, Finance atau Master yang dapat menindaklanjuti tagihan.');
  const i=db.invoices.find(i=>i.id===id);
  const day=db.practice?.normal?.day||db.practice?.building?.day||today();
  if(!i||!overdue(i,day))throw Error('Invoice tidak lagi menunggak. Periksa saldo terbaru.');
  const row=indexedRow(i,indexCases(db,true),day);
  if(row.hold)throw Error(row.hold+'. Tunda pengingat dan periksa permintaan bersama TR.');
  return row;
}

export const outcomes={
  none:'Belum ada jawaban', reached:'Pengingat disampaikan', promise:'Janji pelunasan'
};
export function logReminder(db,id,input,actor,role){
  const {task,balance}=collectable(db,id,role);
  const {outcome,via}=input;
  if(!Object.hasOwn(outcomes,outcome)||!channels.includes(via)||['Google Review','Social Media'].includes(via))throw Error('Pilih cara dan hasil komunikasi.');
  const promised=dateKey(input.promised||'');
  if(outcome==='promise'&&(!promised||promised<today()))throw Error('Isi tanggal janji hari ini atau sesudahnya.');
  if(outcome!=='promise'&&input.promised)throw Error('Pilih Janji pelunasan atau kosongkan tanggal janji.');
  const note=String(input.note||'').trim();
  const summary=outcomes[outcome]+(promised?' pada '+dateLabel(promised):'')+' · Sisa '+money(balance);
  updateCase(db,task.id,'note',{note:summary+(note?' · '+note:''),contact:input.contact,via},actor,role);
  const entry=task.events.at(-1);
  entry.reminder={outcome,promised,balance};
  if(promised)task.due=dateLabel(promised);
  return entry;
}

// Invoice-period balances are current. Dated receipts and credit movements have a separate basis.
export function monthlyReport(db,period,day=db.practice?.normal?.day||db.practice?.building?.day||today()){
  monthBounds(period);
  const out={period,day,count:0,billed:0,applied:0,credited:0,remaining:0,penalties:0,prepaid:0,
    cancelled:0,collected:0,reversed:0,notes:0,cancelledNotes:0,unpaid:0,overdue:0,
    bank:0,unallocated:0,unmatched:0,approved:0,rejected:0,aging:ageLabels.map(label=>({label,count:0,total:0}))};
  for(const i of db.invoices){
    if(i.period===period){
      if(i.voided){out.cancelled+=i.total;continue;}
      out.count++;
      out.billed+=i.total;
      out.applied+=i.paid;
      out.credited+=i.credited||0;
      out.remaining+=outstanding(i);
      out.prepaid+=(i.credit||0)+(i.sfCredit||0);
      for(const fee of i.penalties||[])out.penalties+=fee.amount;
    }
    out.unpaid+=outstanding(i);
    if(overdue(i,day)){
      const age=out.aging[bucket((Date.parse(day)-Date.parse(i.due))/86400000)];
      age.count++;
      age.total+=outstanding(i);
      out.overdue+=outstanding(i);
    }
  }
  const fromBank=new Map();
  for(const p of db.payments||[]){
    if(!p.voided&&p.bankId)fromBank.set(p.bankId,(fromBank.get(p.bankId)||0)+p.amount);
    if(p.date?.slice(0,7)!==period)continue;
    if(p.voided)out.reversed+=p.amount;
    else out.collected+=p.amount;
  }
  for(const b of db.bankEntries||[])if(!b.voided&&b.date?.slice(0,7)===period){
    out.bank+=b.amount;
    if(b.lot)out.unallocated+=b.amount-(fromBank.get(b.id)||0);
    else out.unmatched+=b.amount;
  }
  for(const c of db.creditNotes||[])if(c.date?.slice(0,7)===period){
    if(c.voided)out.cancelledNotes+=c.amount;
    else out.notes+=c.amount;
  }
  for(const a of db.approvals||[]){
    if(!a.decidedAt||dateKey(dateJakarta(new Date(a.decidedAt))).slice(0,7)!==period)continue;
    if(a.status==='Disetujui')out.approved++;
    if(a.status==='Ditolak')out.rejected++;
  }
  return out;
}
