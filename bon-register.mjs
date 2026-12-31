import {dateJakarta,dateKey} from './domain.mjs';
import {billingCycle,invoicePeriod,isoDay,bonKey} from './cycle.mjs';
import {assertOpen} from './periods.mjs';
import {lotOf} from './operations.mjs';

// Preserve the exact printed number. Keys are only for checking duplicates
// and grouping a serial with its own prefix and suffix.
function parse(value){
  const raw=String(value??'').normalize('NFKC');
  const parts=[...raw.matchAll(/\d+/g)];
  if(!parts.length)return null;
  const selected=parts.length>1&&/^20\d\d$/.test(parts[0][0])?parts[1]:parts[0];
  const digits=selected[0],number=Number(digits);
  if(!Number.isSafeInteger(number)||number>=Number.MAX_SAFE_INTEGER)return null;
  const prefix=raw.slice(0,selected.index),suffix=raw.slice(selected.index+digits.length);
  const key=JSON.stringify([bonKey(prefix),bonKey(suffix)]);
  return {key,number,prefix,suffix,width:digits.startsWith('0')?digits.length:0};
}
const format=(s,n)=>s.prefix+String(n).padStart(s.width,'0')+s.suffix;
function checkNumber(number){
  if(typeof number!=='string'||!number.trim()||number!==number.trim()||number.length>64||
     /[\p{Cc}\p{Cf}]/u.test(number)||!/[\p{L}\p{N}]/u.test(number))
    throw Error('Salin nomor bon fisik persis, tanpa spasi awal atau akhir (maks. 64 karakter).');
}
function sameNumber(value,number,serial){
  if(!value)return false;
  if(bonKey(value)===bonKey(number))return true;
  if(!serial)return false;
  const s=parse(value);
  return s?.key===serial.key&&s.number===serial.number;
}
export function assertBonFree(db,number,manual=false){
  if(!manual)checkNumber(number);
  const part=parse(number),same=v=>sameNumber(v,number,part);
  const row=db.charges.find(c=>c.bonId?same(c.bonNumber):!manual&&!c.voided&&same(c.reference));
  if(row)throw Error('Nomor bon sudah dicatat untuk '+row.lot+'. Periksa riwayat bon. Nomor batal tidak dapat dipakai ulang.');
  if(db.cancelledBons?.some(b=>same(b.number)))throw Error('Nomor bon sudah dicatat sebagai batal dan tidak dapat dipakai ulang.');
  if(manual)return;
  if(db.orders.some(w=>same(w.id))||db.contracts.some(c=>same(c.id)))
    throw Error('Nomor sama dengan referensi WO atau kontrak. Periksa bon fisik.');
}
function verifyHK(db,period,actor,role){
  if(role!=='hk'||typeof actor!=='string'||!actor.trim())throw Error('Hanya Housekeeping (HK) yang dapat mengelola buku bon fisik.');
  billingCycle(period);
  assertOpen(db,period);
}
export function cancelBlankBon(db,{date,number,lot,reason},actor,role){
  const day=isoDay(date),period=invoicePeriod(day);
  verifyHK(db,period,actor,role);
  if(day>dateKey(dateJakarta()))throw Error('Tanggal pembatalan belum terjadi.');
  if(typeof reason!=='string'||reason.trim().length<5||reason.length>500||!/[\p{L}]/u.test(reason))
    throw Error('Alasan bon batal wajib diisi dengan jelas (5–500 karakter).');
  assertBonFree(db,number);
  if(db.practice?.building?.bons.some(t=>sameNumber(t.number,number,parse(number))))
    throw Error('Bon ini berisi layanan latihan. Salin dari bon fisik, jangan tandai batal.');
  const id='BATAL-'+String((db.cancelledBons?.length||0)+1).padStart(6,'0');
  const entry={id,number,period,date:day,lot:lot?.trim()?lotOf(db,lot).lot:'',reason:reason.trim(),actor:actor.trim(),role,at:new Date().toISOString()};
  (db.cancelledBons??=[]).push(entry);
  db.audit.push({event:'bon fisik batal',entity:id,...entry,amount:0});
  return entry;
}

// A book can be declared before entry starts. Never let a narrower declaration
// erase an unresolved number. New numbers beyond an edge need an extension.
export function validateBookRange(db,{period,first,last},correction){
  billingCycle(period);
  assertOpen(db,period);
  checkNumber(first);checkNumber(last);
  const a=parse(first),b=parse(last);
  if(!a||!b||a.key!==b.key||a.number>b.number)
    throw Error('Gunakan nomor awal dan akhir dari seri yang sama secara berurutan.');
  const old=db.bonBooks?.find(x=>x.period===period&&x.key===a.key);
  if(correction&&old!==correction)throw Error('Gunakan seri buku semula.');
  if(old&&!correction&&(parse(old.first).number<a.number||parse(old.last).number>b.number))
    throw Error('Rentang yang sudah tercatat tidak boleh dipersempit.');
  const outside=(p,s)=>s?.key===a.key&&(p===period?(s.number<a.number||s.number>b.number):p<period?s.number>=a.number:s.number<=b.number);
  for(const r of tickets(db))if(outside(r.period,parse(r.number)))
    throw Error('Rentang tidak sesuai dengan bon '+r.number+' pada periode '+r.period+'. Periksa seri buku.');
  for(const book of db.bonBooks||[])if(book.period!==period&&book.key===a.key&&outside(book.period,parse(book.period<period?book.last:book.first)))
    throw Error('Rentang bertumpuk dengan buku periode '+book.period+'.');
  return {key:a.key,old};
}
export function setBookRange(db,{period,first,last},actor,role){
  verifyHK(db,period,actor,role);
  const {key,old}=validateBookRange(db,{period,first,last});
  const entry={period,first,last,key,actor:actor.trim(),at:new Date().toISOString()};
  db.bonBooks=[...(db.bonBooks||[]).filter(b=>b!==old),entry];
  db.audit.push({event:'rentang buku bon',entity:period,...entry,previous:old?[old.first,old.last]:null});
  return entry;
}

function tickets(db){
  const grouped=new Map();
  for(const c of db.charges||[]){
    if(!c.bonId)continue;
    if(!grouped.has(c.bonId))grouped.set(c.bonId,{period:c.period,number:c.bonNumber,active:false});
    if(!c.voided)grouped.get(c.bonId).active=true;
  }
  return [...grouped.values(),...(db.cancelledBons||[]).map(b=>({period:b.period,number:b.number,active:false}))];
}
export function registerStatus(db,period){
  billingCycle(period);
  const groups=new Map(), issues=[],untracked=[],series=[],pending=[];
  let active=0,cancelled=0,missing=0;
  function group(part){
    if(!groups.has(part.key))groups.set(part.key,{part,items:new Map(),prev:-1,future:Infinity,expected:new Map()});
    const g=groups.get(part.key);
    if(part.width>g.part.width)g.part=part;
    return g;
  }
  for(const row of tickets(db)){
    if(row.period===period){if(row.active)active++;else cancelled++;}
    const s=parse(row.number);
    if(!s){if(row.period===period)untracked.push(row.number);continue;}
    const g=group(s);
    if(row.period<period)g.prev=Math.max(g.prev,s.number);
    else if(row.period>period)g.future=Math.min(g.future,s.number);
    else{
      if(g.items.has(s.number))issues.push('Nomor ganda · '+row.number);
      g.items.set(s.number,row);
    }
  }
  const declared=[];
  for(const book of db.bonBooks||[]){
    const a=parse(book.first),b=parse(book.last),g=group(a);
    if(book.period===period){g.book={a,b,first:book.first,last:book.last};g.part=a;declared.push([book.first,book.last]);}
    else if(book.period<period)g.prev=Math.max(g.prev,b.number);
    else g.future=Math.min(g.future,a.number);
  }
  if(db.practice?.period===period)for(const task of db.practice.building?.bons||[]){
    const s=parse(task.number);
    if(s)group(s).expected.set(s.number,task.number);
  }
  for(const g of groups.values()){
    const {part,items,prev,future,book,expected}=g;
    if(!items.size&&!book&&!expected.size)continue;
    let lo=book?.a.number??Infinity,hi=book?.b.number??-1;
    const nums=[...items.keys()].sort((a,b)=>a-b);
    for(const n of [...nums,...expected.keys()]){lo=Math.min(lo,n);hi=Math.max(hi,n);}
    if(book&&(lo<book.a.number||hi>book.b.number))
      issues.push('Perluas rentang buku untuk '+format(part,lo)+' – '+format(part,hi)+'.');
    if(prev>=lo||future<=hi)issues.push('Periksa urutan antarbulan untuk '+format(part,lo)+' – '+format(part,hi)+'.');
    else if(prev>=0&&prev+1<lo)lo=prev+1;
    // Store runs, never enumerate the integers between two arbitrary inputs.
    const gaps=[];
    let cursor=lo,used=0;
    for(const n of nums){
      if(n>cursor)gaps.push({first:format(part,cursor),last:format(part,n-1),count:n-cursor});
      cursor=n+1;
      if(items.get(n).active)used++;
    }
    if(cursor<=hi)gaps.push({first:format(part,cursor),last:format(part,hi),count:hi-cursor+1});
    const absent=gaps.reduce((n,x)=>n+x.count,0);
    const known=[...expected.entries()].filter(([n])=>!items.has(n)).map(([,number])=>number);
    pending.push(...known);
    missing+=absent;
    series.push({first:format(part,lo),last:format(part,hi),declared:!!book,bookFirst:book?.first,bookLast:book?.last,missing:absent,active:used,cancelled:items.size-used,gaps,pending:known});
  }
  const stamp=JSON.stringify([declared,(db.cancelledBons||[]).filter(b=>b.period===period).map(b=>[b.id,b.number,b.reason])]);
  return {period,active,cancelled,missing,untracked,series,pending,issues,stamp};
}

// A unit preview needs evidence across all units. This cache lives only for
// one calculation, never in saved state or across changes to the ledger.
const scope=Symbol('bookScope');
export function registerScope(db){return {[scope]:db[scope]||{db,byPeriod:new Map()}};}
export function bookCheck(db,period,report){
  const context=db[scope];
  let register=context?.byPeriod.get(period);
  if(!register){
    register=registerStatus(context?.db||db,period);
    context?.byPeriod.set(period,register);
  }
  const n=register.missing-register.pending.length;
  const pending=(context?.db||db).approvals?.some(x=>x.status==='Menunggu'&&x.payload?.period===period&&['bon-number','bon-range'].includes(x.action));
  const problem=pending?'Koreksi buku bon menunggu persetujuan GM.':register.issues[0]||
    (n>0?n+' nomor bon belum tercatat'+(register.pending.length?' di luar latihan':'')+'. Periksa buku bon HK.':'');
  const stale=!!report&&(report.bookStamp||'[[],[]]')!==register.stamp;
  return {register,problem,hold:problem||(stale?'Buku bon berubah. HK perlu menyerahkan ulang.':'')};
}
