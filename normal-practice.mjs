import {dateJakarta,dateKey,addDays,assignStaff,staff} from './domain.mjs';
import {createCase} from './cases.mjs';
import {billingCycle} from './cycle.mjs';
import {saveBon} from './bon.mjs';
import {
  upgrade,lotOf,savePerson,saveUnit,addMember,saveHandover,handoverChecks,monthBounds,
  saveMeter,saveUtilityRate,issueMonth,pay,saveContract,
} from './operations.mjs';

const finance='Finance Latihan', tr='TR Latihan', engineering='Engineering Latihan', hk='Housekeeping Latihan';
const units=[
  {lot:'Q7A',owner:'Alya Angkasa'},
  {lot:'Q8A',owner:'Bima Mentari'},
  {lot:'P9B1',owner:'Raka Danau',tenant:'Dewi Surya'},
];

// Service dates and meter readings precede the invoice month. The simulated
// payment never falls after today, even on day one in Jakarta.
export function createNormalPractice(seed,now=new Date()){
  const today=dateKey(dateJakarta(now)), period=today.slice(0,7);
  const day=today<period+'-10'?today:period+'-10';
  const start=monthBounds(period).start;
  const cycle=billingCycle(period), previous=cycle.sourcePeriod;
  const priorCycle=billingCycle(previous), since=priorCycle.start;
  const db=upgrade({units:[],items:[],requests:[],orders:[]});
  const lots=units.map(u=>u.lot);
  const lot=lots[0];
  for(const month of [previous,period]){
    saveUtilityRate(db,{period:month,electricity:1700,water:7150,ppju:10},finance);
  }
  for(const [index,u] of units.entries()){
    const {lot,owner,tenant}=u;
    saveUnit(db,{lot,owner,status:'Furnished ready',legal:'AJB'},tr);
    const person=savePerson(db,{lot,name:owner,kind:'Pemilik',start:since},tr);
    saveHandover(db,{lot,checks:handoverChecks,complete:true,completed:since,keys:2,fingerprint:true,face:true},tr);
    if(lot===lots[0]){
      addMember(db,person.id,{name:'Ardi Angkasa',relation:'Suami'},tr);
      addMember(db,person.id,{name:'Nara Angkasa',relation:'Anak'},tr);
    }
    if(tenant)savePerson(db,{lot,name:tenant,kind:'Penyewa',start:since,end:monthBounds(period).end},tr);
    const e0=3600+index*830, w0=220+index*115;
    const e1=e0+240+index*10,w1=w0+11;
    saveMeter(db,{lot,period:previous,cycle:true,date:priorCycle.meterDue,e0,e1,w0,w1},engineering);
    saveMeter(db,{lot,period,cycle:true,date:cycle.meterDue,e0:e1,e1:e1+225+index*10+(seed>>>0)%20,w0:w1,w1:w1+10},engineering);
  }

  // A paid previous month gives TR a real comparison without introducing arrears.
  for(const invoice of issueMonth(db,previous,lots,finance)){
    invoice.issuedAt=previous+'-01T02:00:00.000Z';
    invoice.delivery={at:previous+'-03T02:00:00.000Z',actor:finance,channel:'WhatsApp',
      recipient:invoice.recipient,reference:'SIM-KIRIM-'+invoice.id};
    pay(db,{invoice:invoice.id,date:previous+'-10',amount:invoice.total,reference:'SIM-BAYAR-'+invoice.id},finance);
  }

  saveContract(db,{lot,code:'HK-BULAN',start,end:monthBounds(period).end},tr);
  saveBon(db,{lot,number:'000101/HK',date:cycle.start,lines:[{code:'BON-AQUA',qty:2}]},hk,'hk');
  saveBon(db,{lot,number:'000102/HK',date:previous+'-08',lines:[{code:'BON-GAS',qty:1}]},hk,'hk');
  saveBon(db,{lot,number:'000103/TR',date:cycle.end,lines:[{code:'BON-LAUNDRY',qty:'2,5'}]},tr,'cs');

  // An open work order must be visible to TR but has no charge on this bill.
  const technician=staff.find(s=>s.dept==='Engineering').name;
  const date=dateJakarta(now);
  const request=createCase(db,{kind:'technical',lot,name:lotOf(db,lot).name,reporter:'Pemilik',
    category:'Elektrikal',subCategory:'Pencahayaan',via:'WhatsApp',date,due:addDays(date,1),pic:technician,
    description:'Lampu balkon berkedip. Penghuni meminta pemeriksaan oleh Engineering.'},tr,'cs');
  assignStaff(db,request.woId,[technician]);
  db.practice={seed,period,normal:{lot,lots,day,paymentDate:day,requestId:request.id,woId:request.woId},
    cases:{},checked:{}};
  return db;
}
