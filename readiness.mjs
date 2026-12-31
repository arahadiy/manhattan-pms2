import {bookCheck} from './bon-register.mjs';
// A department submission covers a named set of units in one invoice period.
// Recompute the evidence when reading it. Imports and approved corrections can
// replace a row without going through the screen that originally entered it.
import {dateJakarta,dateKey} from './domain.mjs';
import {assertOpen,closure} from './periods.mjs';
import {billingCycle} from './cycle.mjs';
import {inventory,normalizeCode} from './operations.mjs';
import {practiceMatch} from './building-practice.mjs';

let roster;
export function buildingUnit(u){
  roster??=new Set(inventory().map(x=>normalizeCode(x.lot)));
  return roster.has(normalizeCode(u.lot));
}
export const usesReports=db=>!!db.practice?.building||Array.isArray(db.departmentReports);
export function enableReports(db){db.departmentReports??=[];return db;}
export const isExercise=(db,p)=>!!db.practice?.building&&p===db.practice.period;
export const departmentName=k=>k==='hk'?'HK':'Engineering';
export const departmentReport=(db,p,k)=>db.departmentReports?.find(r=>r.period===p&&r.kind===k);

function inputs(db,p,lot,kind){
  if(kind==='hk'){
    const rows=db.charges.filter(c=>c.lot===lot&&c.period===p&&c.bonId);
    // Even a zero-ticket unit is explicitly accounted for. Include cancelled
    // line IDs so a cancellation followed by an apparent zero is a change.
    return {stamp:JSON.stringify(rows.map(c=>[c.id,c.bonId,c.bonNumber,c.code,c.qty,c.rate,c.total,c.serviceDate,c.bonOwner,!!c.voided])),missing:''};
  }
  const readings=db.meters.filter(m=>m.lot===lot&&m.period===p);
  const m=readings[0];
  if(!m)return {missing:'Meter listrik dan air belum diisi'};
  if(readings.length>1)return {missing:'Data meter ganda'};
  if(![m.e0,m.e1,m.w0,m.w1].every(x=>Number.isSafeInteger(x)&&x>=0)||m.e1<m.e0||m.w1<m.w0)return {missing:'Periksa angka meter'};
  if(m.flags?.length&&!m.confirmed)return {missing:'Meter perlu tinjauan · '+m.flags.join(' · ')};
  return {stamp:JSON.stringify([m.id,m.date,m.e0,m.e1,m.w0,m.w1,m.flags,m.confirmed,m.confirmedBy,m.history?.length,m.actor]),missing:''};
}
function exerciseHold(db,p,lot,kind){
  if(!isExercise(db,p))return '';
  const tasks=db.practice.building[kind==='hk'?'bons':'meters'];
  const t=tasks.find(x=>x.lot===lot);
  if(t&&practiceMatch(db,kind,t)!=='done')return kind==='hk'?'HK · bon latihan belum sesuai':'Engineering · meter latihan belum sesuai';
  return '';
}
function check(db,p,lot,kind,report,stamp){
  const input=stamp||inputs(db,p,lot,kind), label=departmentName(kind);
  if(input.missing)return input.missing;
  const training=exerciseHold(db,p,lot,kind);
  if(training)return training;
  if(!report)return 'Menunggu '+label;
  if(report.snapshots[lot]===input.stamp)return '';
  if(report.exceptions[lot])return label+' · '+(report.exceptions[lot]==='Bon belum lengkap'?'Bon belum lengkap':'lengkapi penyerahan')+' · kirim ulang';
  return label+' · data berubah, kirim ulang';
}
export function handoffHold(db,unit,p,scope='all'){
  if(!usesReports(db)||scope==='ipl'||!buildingUnit(unit))return '';
  if(scope!=='we'){
    const {hold}=bookCheck(db,p,departmentReport(db,p,'hk'));
    if(hold)return hold;
  }
  const roles=scope==='we'?['eng']:scope==='ot'?['hk']:['hk','eng'];
  return roles.map(k=>check(db,p,unit.lot,k,departmentReport(db,p,k))).filter(Boolean).join(' · ');
}

// Build a monthly index once for the two department summaries. This avoids
// scanning a decade of meter entries once for each of the 308 units.
export function departmentStatus(db,period,kind){
  if(!['hk','eng'].includes(kind))throw Error('Pilih HK atau Engineering.');
  const report=departmentReport(db,period,kind), cycle=billingCycle(period);
  const lots=new Map(db.units.filter(buildingUnit).map(u=>[u.lot,{...db,meters:[],charges:[]}]));
  const tickets=new Set(),served=new Set(), missing=[], exceptions=[],changed=[],ready=[];
  let recorded=0;
  for(const c of db.charges)if(c.period===period&&c.bonId&&lots.has(c.lot)){
    lots.get(c.lot).charges.push(c);
    if(!c.voided){tickets.add(c.bonId);served.add(c.lot);}
  }
  for(const m of db.meters)if(m.period===period&&lots.has(m.lot))lots.get(m.lot).meters.push(m);
  const snapshots={};
  for(const [lot,local] of lots){
    const input=inputs(local,period,lot,kind);
    const block=input.missing||exerciseHold(db,period,lot,kind);
    if(kind==='eng'&&local.meters.length)recorded++;
    if(block)missing.push({lot,reason:block});
    else snapshots[lot]=input.stamp;
    const why=block||check(local,period,lot,kind,report,input);
    if(!why)ready.push(lot);
    else if(report||block){
      exceptions.push({lot,reason:why});
      if(!block&&report&&report.snapshots[lot]!==undefined)changed.push(lot);
    }
  }
  const total=lots.size;
  const book=kind==='hk'?bookCheck(db,period,report):null;
  if(book?.hold)ready.length=0;
  const cutoff=cycle.end, tooEarly=dateKey(dateJakarta())<cutoff;
  return {period,kind,report,book,total,recorded,count:tickets.size,served:served.size,missing,ready,exceptions,changed,snapshots,
    closed:!!closure(db,period),cutoff,tooEarly,complete:!!report&&ready.length===total};
}
export function submitDepartment(db,period,actor,role,values={}){
  if(!['hk','eng'].includes(role)||!actor?.trim())throw Error('Hanya HK dan Engineering yang dapat menyerahkan data masing-masing.');
  assertOpen(db,period);
  const status=departmentStatus(db,period,role);
  if(status.tooEarly)throw Error('Tunggu sampai tanggal tutup input.');
  if(status.book?.problem)throw Error(status.book.problem);
  const {snapshots,count}=status;
  if(role==='hk'&&(!/^\d+$/.test(String(values.count??'').trim())||Number(values.count)!==count))
    throw Error('Jumlah bon fisik tidak cocok dengan '+count+' bon aktif. Cocokkan buku bon dan riwayat sebelum menyerahkan.');
  const exceptions=Object.fromEntries(status.missing.map(x=>[x.lot,x.reason]));
  if(role==='hk'&&values.exclude){
    const lotMap=new Map(db.units.filter(buildingUnit).map(u=>[normalizeCode(u.lot),u.lot]));
    for(const text of String(values.exclude).split(/[,;\n]+/).filter(s=>s.trim())){
      const lot=lotMap.get(normalizeCode(text));
      if(!lot)throw Error('Periksa nomor unit yang ditunda · '+text.trim());
      exceptions[lot]='Bon belum lengkap';
      delete snapshots[lot];
    }
  }
  if(!Object.keys(snapshots).length)throw Error('Belum ada unit yang dapat diserahkan.');
  const at=new Date().toISOString();
  const report={period,kind:role,actor:actor.trim(),at,snapshots,exceptions,
    ...(isExercise(db,period)?{simulationDay:status.cutoff}:{}),
    ...(role==='hk'?{count,served:status.served,bookStamp:status.book.register.stamp,cancelled:status.book.register.cancelled}:{recorded:status.recorded})};
  db.departmentReports=[...(db.departmentReports||[]).filter(r=>r.period!==period||r.kind!==role),report];
  db.audit.push({event:'penyerahan data '+departmentName(role),actor:report.actor,entity:period,at:report.at,
    period,count:report.count??report.recorded,units:Object.keys(snapshots).length,exceptions:Object.keys(exceptions)});
  return report;
}
