import {cancelBlankBon} from './bon-register.mjs';
import {dateJakarta,dateKey} from './domain.mjs';
import {billingCycle,bonKey} from './cycle.mjs';
import {saveBon} from './bon.mjs';
import {
  upgrade,saveUnit,savePerson,saveHandover,handoverChecks,
  saveUtilityRate,saveRates,saveMeter,
} from './operations.mjs';

const exerciseLots=['Q7A','Q8A','P9B1'];
const services=['BON-AQUA','BON-GAS','BON-LAUNDRY'];
const first=['Alya','Bima','Dewi','Farah','Raka','Gita','Hana','Indra','Jaya','Laras','Monika','Nina','Ratna','Sari','Tari','Umar','Wulan','Yusuf','Zahra','Anisa','Putri','Reza'];
const last=['Angkasa','Mentari','Surya','Embun','Kencana','Fajar','Langit','Pertiwi','Samudra','Senja','Melati','Bintang','Cakrawala','Pratama'];
const ownerName=i=>first[i%first.length]+' '+last[Math.floor(i/first.length)];
const offset=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const numeric=value=>Number(String(value).replace(',','.'));

function generator(seed){
  let state=seed>>>0;
  return max=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return Math.floor(state/4294967296*max);
  };
}

// Allocate a numbered book in service-date order, including the three physical
// slips awaiting transcription. No charges for those slips exist at this point.
function serviceBook(db,cycle,random){
  const days=1+(Date.parse(cycle.end)-Date.parse(cycle.start))/86400000;
  const dates=[offset(cycle.start,random(7)),offset(cycle.end,-13-random(6)),offset(cycle.end,-random(7))];
  const quantity=code=>code==='BON-AQUA'?String(1+random(4)):code==='BON-GAS'?String(1+random(2)):(2+random(5))+',5';
  const tasks=exerciseLots.map((lot,i)=>({
    lot,date:dates.splice(random(dates.length),1)[0],code:services[i],qty:quantity(services[i]),
  }));
  const tickets=[...tasks];
  // Many units have no HK activity. Other residents order several times or
  // combine services on a single paper receipt.
  const available=db.units.filter(u=>!exerciseLots.includes(u.lot));
  const customers=55+random(40);
  for(let i=0;i<customers;i++){
    const [{lot}]=available.splice(random(available.length),1);
    const code=services[random(services.length)];
    const lines=[{code,qty:quantity(code)}];
    if(i%4===0)lines.push({code:'BON-SETRIKA',qty:quantity('BON-SETRIKA')});
    const position=random(days);
    const date=offset(cycle.start,position);
    tickets.push({lot,date,lines});
    if(i%5===0)tickets.push({lot,date:offset(cycle.start,(position+10+random(5))%days),
      lines:[{code:'BON-AQUA',qty:quantity('BON-AQUA')}]});
  }
  tickets.push({date:cycle.end,spoiled:true});
  const start=10000+random(80000);
  tickets.sort((a,b)=>a.date.localeCompare(b.date)).forEach((ticket,i)=>{
    ticket.number=String(start+i).padStart(6,'0')+'/HK';
    if(ticket.spoiled)cancelBlankBon(db,{number:ticket.number,date:ticket.date,reason:'Lembar rusak sebelum digunakan'},'Housekeeping Latihan','hk');
    if(ticket.lines)saveBon(db,ticket,'Housekeeping Latihan','hk');
  });
  return tasks;
}

export function createBuildingPractice(seed,now=new Date()){
  const random=generator(seed);
  const period=dateKey(dateJakarta(now)).slice(0,7);
  const cycle=billingCycle(period),previous=billingCycle(cycle.sourcePeriod);
  const db=upgrade({units:[],items:[],requests:[],orders:[]});
  const tr='TR Latihan',engineering='Engineering Latihan',master='GM Latihan';
  saveRates(db,{lot:'*',period,ipl:17500,sf:0},master);
  saveUtilityRate(db,{period,electricity:1700,water:7150,ppju:10},master);
  const meters=[];
  const readingDays=[0,1,2,3,4];
  for(const [i,{lot,area}] of db.units.entries()){
    const owner=ownerName(i);
    saveUnit(db,{lot,owner,status:'Furnished ready',legal:'AJB'},tr);
    savePerson(db,{lot,name:owner,kind:'Pemilik',start:previous.start},tr);
    saveHandover(db,{lot,complete:true,completed:previous.start,checks:handoverChecks,keys:2},tr);
    // The preceding cycle supplies both registers and an ordinary comparison
    // for Engineering's anomaly checks. Only the current month is billable here.
    const power=Math.round(area*(1.3+random(16)/10)),water=6+random(16);
    const e=1100+random(18000),w=90+random(900);
    saveMeter(db,{lot,period:previous.period,cycle:true,date:previous.meterDue,e0:e,e1:e+power,w0:w,w1:w+water},engineering);
    const manual=exerciseLots.includes(lot);
    const date=offset(cycle.meterDue,-(manual?readingDays.splice(random(readingDays.length),1)[0]:random(5)));
    const reading={lot,date,e0:String(e+power),e1:String(e+2*power+random(41)-20),w0:String(w+water),w1:String(w+2*water+random(5)-2)};
    if(manual)meters.push(reading);
    else saveMeter(db,{...reading,period,cycle:true},engineering);
  }
  const bons=serviceBook(db,cycle,random);
  db.practice={seed,period,role:'hk',building:{day:period+'-01',bons,meters},cases:{},checked:{}};
  return db;
}

// Derive completion from active records every time, including after reload,
// correction, or void. Merely opening a task cannot complete it.
export function practiceMatch(db,kind,task){
  const period=db.practice.period;
  if(kind==='eng'){
    const row=db.meters.find(m=>m.lot===task.lot&&m.period===period);
    if(!row)return 'missing';
    return row.date===task.date&&['e0','e1','w0','w1'].every(k=>row[k]===Math.round(numeric(task[k])*100))?'done':'wrong';
  }
  if(kind!=='hk')throw Error('Pilih latihan HK atau Engineering.');
  const key=bonKey(task.number);
  const active=db.charges.filter(c=>c.bonId&&!c.voided);
  const matches=active.filter(c=>bonKey(c.bonNumber)===key);
  if(!matches.length)return active.some(c=>c.lot===task.lot&&c.period===period&&c.code===task.code)?'wrong':'missing';
  const [line]=matches;
  return matches.length===1&&line.bonNumber===task.number&&line.lot===task.lot&&line.period===period&&
    line.serviceDate===task.date&&line.code===task.code&&line.qty===numeric(task.qty)?'done':'wrong';
}
