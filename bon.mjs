import {dateJakarta,dateKey,isPackage,itemRate} from './domain.mjs';
import {addCharge,lotOf,normalizeCode} from './operations.mjs';
import {assertOpen} from './periods.mjs';
import {billingCycle,invoicePeriod,isoDay,bonKey,isParking} from './cycle.mjs';

export const bonPeriod=date=>invoicePeriod(date,'service');
export const bonWindow=billingCycle;
export function bonCatalog(db,lot){
  const unit=lot?lotOf(db,lot):null;
  return db.items.filter(i=>i.active!==false&&!isPackage(i)&&!isParking(i))
    .map(i=>({code:i.code,description:i.description,quantityUnit:i.quantityUnit||'kali',price:itemRate(i,unit)}))
    .sort((a,b)=>Number(b.code.startsWith('BON-'))-Number(a.code.startsWith('BON-'))||a.description.localeCompare(b.description,'id'));
}

// A physical ticket can contain multiple items. Its number is a string throughout.
// One active number per building, across units, periods and departments.
export function saveBon(db,input,actor,role){
  if(!['hk','cs'].includes(role)||!actor?.trim())throw Error('Hanya Housekeeping atau TR yang dapat mencatat bon.');
  const u=lotOf(db,input.lot);
  if(!u.name?.trim())throw Error('Lengkapi data pemilik unit bersama TR sebelum mencatat bon.');
  const date=isoDay(input.date),period=bonPeriod(date);
  if(date>dateKey(dateJakarta()))throw Error('Tanggal layanan belum terjadi.');
  assertOpen(db,period);
  if(db.ownership.some(x=>x.lot===u.lot&&x.end>date))throw Error('Tanggal layanan mendahului pemilik saat ini. Periksa riwayat pemilik bersama TR.');
  const number=input.number;
  if(typeof number!=='string'||!number.trim()||number!==number.trim()||number.length>64||
    /[\p{Cc}\p{Cf}]/u.test(number)||!/[\p{L}\p{N}]/u.test(number))
    throw Error('Salin nomor bon fisik persis, tanpa spasi awal atau akhir (maks. 64 karakter).');
  const key=bonKey(number);
  const existing=db.charges.find(c=>!c.voided&&bonKey(c.bonNumber||c.reference)===key);
  if(existing)throw Error('Nomor bon sudah dicatat untuk '+existing.lot+'. Periksa riwayat bon.');
  if(db.orders.some(w=>bonKey(w.id)===key)||db.contracts.some(c=>bonKey(c.id)===key))
    throw Error('Nomor sama dengan referensi WO atau kontrak. Periksa bon fisik.');
  if(!Array.isArray(input.lines)||input.lines.length<1||input.lines.length>20)throw Error('Masukkan 1–20 layanan per bon.');
  const seen=new Set(), catalog=bonCatalog(db,u.lot);
  const stage={...db,charges:db.charges.slice(),audit:[]}, rows=[];
  let total=0;
  const at=new Date().toISOString();
  for(const line of input.lines){
    const item=catalog.find(i=>i.code===line.code);
    if(!item||!Number.isSafeInteger(item.price)||item.price<=0)throw Error('Pilih layanan aktif dengan tarif yang sudah ditetapkan Master.');
    const code=normalizeCode(item.code);
    if(seen.has(code))throw Error('Gabungkan jumlah layanan yang sama dalam satu baris.');
    seen.add(code);
    addCharge(stage,{lot:u.lot,period,code:item.code,qty:line.qty,reference:number},actor,{ticket:true});
    const row=stage.charges.at(-1);
    if(!Number.isSafeInteger(row.total)||row.total<=0)throw Error('Periksa tarif dan jumlah layanan.');
    total+=row.total;
    rows.push(row);
  }
  if(!Number.isSafeInteger(total))throw Error('Nilai bon di luar batas Rupiah.');
  const id='BON-'+rows[0].id;
  for(const r of rows)Object.assign(r,{bonId:id,bonNumber:number,bonRole:role,serviceDate:date,enteredAt:at,bonOwner:u.name});
  db.charges.push(...rows);
  db.audit.push({event:'pencatatan bon',actor,role,at,entity:id,lot:u.lot,period,reason:number,amount:total,lines:rows.map(r=>r.id)});
  return {id,number,total,lot:u.lot,period,date};
}
export function bonRows(db){
  const billed=new Map(),tickets=new Map();
  for(const i of db.invoices)if(!i.voided)for(const row of i.charges||[])if(row.bonId)billed.set(row.id,i.id);
  for(const c of db.charges){
    if(!c.bonId)continue;
    if(!tickets.has(c.bonId))tickets.set(c.bonId,{id:c.bonId,lot:c.lot,number:c.bonNumber,date:c.serviceDate,period:c.period,
      actor:c.actor,role:c.bonRole,lines:[],total:0});
    const t=tickets.get(c.bonId);
    t.lines.push({id:c.id,code:c.code,label:c.label,qty:c.qty,quantityUnit:c.quantityUnit,rate:c.rate,total:c.total,
      invoice:billed.get(c.id)||'',voided:!!c.voided});
    if(!c.voided)t.total+=c.total;
  }
  return [...tickets.values()].reverse().map(t=>{
    const active=t.lines.filter(l=>!l.voided);
    const count=active.filter(l=>l.invoice).length;
    return {...t,status:!active.length?'Dibatalkan':count===active.length?'Terbit':count?'Sebagian terbit':'Belum ditagih'};
  });
}
