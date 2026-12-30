// Local, synthetic performance fixture. Nothing here is included in the public demo.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dateKey, dateJakarta } from '../domain.mjs';
import * as ops from '../operations.mjs';

const actor='QA Finance', lots=ops.inventory();
const monthlyRate={ipl:17500,sf:1000};
const tariff={electricity:1870,water:7150,ppn:0};
const owner=lot=>'QA Pemilik '+lot;
const scopes=split=>split?['ipl','we']:['all'];
function offset(period,n) {
  const [y,m]=period.split('-').map(Number);
  return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7);
}
function payment(total,serial){
  const type=serial%10;
  return type===0?0:type===1?Math.floor(total/2):total;
}
function usage(index,month) {
  return {electricity:200+(index*7+month*3)%100,water:8+(index*3+month)%6};
}

// The ledger is append-only. Limit fixture preparation to the two adjacent meter
// periods and the latest ID of each sequence. All rows pass through the real
// routines. At the last period, run a full month against the complete history.
export function buildHistory(years=10,split=false) {
  assert.ok(Number.isSafeInteger(years)&&years>=1&&years<=10);
  const db=ops.upgrade({items:[],orders:[],requests:[]});
  assert.equal(db.units.length,308);
  const last=ops.currentPeriod(), first=offset(last,1-years*12);
  const today=dateKey(dateJakarta());
  const codes=lots.map(u=>u.lot);
  ops.saveRates(db,{lot:'*',period:first,...monthlyRate},actor);
  ops.saveUtilityRate(db,{period:first,...tariff},actor);
  for(const lot of codes) {
    ops.saveUnit(db,{lot,owner:owner(lot),status:'Standard ready'},'QA CS');
    ops.savePerson(db,{lot,name:owner(lot),kind:'Pemilik',start:first+'-01'},'QA CS');
    ops.saveHandover(db,{lot,complete:true,checks:ops.handoverChecks,completed:first+'-01'},'QA CS');
  }
  let prior=[];
  for(let n=0;n<years*12;n++) {
    const period=offset(first,n), date=period+'-15'>today?today:period+'-15';
    const month=period===last?db:{...db,meters:[...prior],drafts:db.drafts.slice(-1),invoices:db.invoices.slice(-1)};
    const inputs=codes.map((lot,k)=>{
      const prev=prior[k],e0=prev?prev.e1/100:10000+k,w0=prev?prev.w1/100:500+k;
      const use=usage(k,n);
      return {lot,period,date,e0,e1:e0+use.electricity,w0,w1:w0+use.water};
    });
    const readings=ops.saveMeterBatch(month,inputs,'QA Engineering');
    const drafts=[],invoices=[];
    for(const scope of scopes(split)){
      drafts.push(...ops.generateDraft(month,period,codes,actor,{scope}));
      invoices.push(...ops.postDraft(month,period,codes,actor,{scope}));
    }
    if(month!==db) {
      db.meters.push(...readings);
      db.drafts.push(...drafts);
      db.invoices.push(...invoices);
    }
    for(const [k,i] of invoices.entries()) {
      const amount=payment(i.total,n*invoices.length+k);
      if(!amount)continue;
      const cursor=period===last&&k>=invoices.length-2?db:{...month,payments:db.payments.slice(-1),invoices:[i]};
      const p=ops.pay(cursor,{invoice:i.id,date,amount,reference:'SIM-'+i.id},actor);
      if(cursor!==db)db.payments.push(p);
    }
    prior=readings;
  }
  return db;
}

export function verifyHistory(db,years=10,split=false) {
  const expected=years*12*lots.length;
  const index=(rows,key='id')=>{
    const lookup=new Map(rows.map(r=>[r[key],r]));
    assert.equal(lookup.size,rows.length,'Duplicate '+key+' in fixture');
    return lookup;
  };
  assert.equal(db.units.length,308);
  assert.equal(db.people.length,308);
  assert.equal(db.handover.length,308);
  const types=scopes(split),expectedBills=expected*types.length;
  assert.equal(db.meters.length,expected);
  for(const key of ['drafts','invoices'])assert.equal(db[key].length,expectedBills,key);
  const meters=index(db.meters), drafts=index(db.drafts);
  const invoices=index(db.invoices), payments=index(db.payments,'invoice');
  index(db.payments);
  const first=db.meters.reduce((min,m)=>m.period<min?m.period:min,'9999-12');
  let billed=0, paid=0, open=0, countPaid=0;
  const positions=lots.map((u,k)=>({e:10000+k,w:500+k}));
  const byMonthLot=new Map([...invoices.values()].map(i=>[i.lot+'|'+i.period+'|'+i.scope,i]));
  for(let n=0;n<years*12;n++) {
    const period=offset(first,n);
    for(const [k,u] of lots.entries()) {
      const key=u.lot+'|'+period;
      const m=meters.get(key), reading=positions[k];
      assert.ok(m,key);
      const use=usage(k,n);
      assert.equal(m.e0,reading.e*100);assert.equal(m.w0,reading.w*100);
      reading.e+=use.electricity;reading.w+=use.water;
      assert.equal(m.e1,reading.e*100);assert.equal(m.w1,reading.w*100);
      const monthly=rate=>Math.round(Math.round(u.area*100)*rate/100);
      const ipl=monthly(monthlyRate.ipl)+monthly(monthlyRate.sf);
      const we=tariff.electricity*use.electricity+tariff.water*use.water;
      for(const [j,scope] of types.entries()){
        const i=byMonthLot.get(key+'|'+scope);
        assert.ok(i,key+'|'+scope);
        assert.equal(i.recipient,owner(u.lot));
        const total=scope==='all'?ipl+we:scope==='ipl'?ipl:we;
        const amount=payment(total,(n*types.length+j)*lots.length+k);
        const draft=drafts.get(i.draftId);
        assert.equal(draft?.invoices?.[0],i.id);
        assert.equal(draft.preview.issueTotal,total);
        assert.equal(i.total,total);assert.equal(i.paid,amount);
        assert.equal(ops.outstanding(i),total-amount);
        const p=payments.get(i.id);
        if(amount) {
          countPaid++;
          assert.equal(p?.amount,amount);
          assert.equal(p.reference,'SIM-'+i.id);
        } else assert.equal(p,undefined);
        billed+=total;paid+=amount;open+=ops.outstanding(i);
      }
    }
  }
  assert.equal(payments.size,countPaid);
  assert.equal(db.audit.length,2+3*lots.length+expected+3*expectedBills+countPaid);
  assert.equal(open,billed-paid);
  return {years,first,last:offset(first,years*12-1),units:db.units.length,meters:meters.size,
    drafts:drafts.size,invoices:invoices.size,payments:payments.size,audit:db.audit.length,billed,paid,open};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const years=Number(process.argv[2]||10), split=process.argv[3]==='split';
  console.time('buildHistory');
  const db=buildHistory(years,split);
  console.timeEnd('buildHistory');
  console.time('JSON round trip and reconciliation');
  const raw=JSON.stringify(db);
  const summary=verifyHistory(JSON.parse(raw),years,split);
  console.timeEnd('JSON round trip and reconciliation');
  console.log({...summary,bytes:Buffer.byteLength(raw)});
}
