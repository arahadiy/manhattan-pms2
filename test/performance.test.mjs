import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../domain.mjs';
import * as o from '../operations.mjs';
import {operationsScreens,previewCSV,accountRows,operationHandler} from '../operations-ui.mjs';
import {draftRows} from '../batch-ui.mjs';

const actor='QA', period='2036-01', options={scope:'ipl',months:12};
function building(){
  const db=o.upgrade(d.seed());
  db.units=db.units.filter(u=>u.tower);
  for(const unit of db.units)unit.name='QA '+unit.lot;
  return db;
}
const reading=(lot,p=period,extra={})=>({lot,period:p,date:p+'-03',e0:0,e1:120,w0:0,w1:5,...extra});

test('Indexed monthly runs retain global tariffs, tenancy, work order amounts and fresh invoice status',t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2036-01-20T10:00:00Z')});
  const db=building(),lots=['Q7A','P7A'];
  o.saveRates(db,{lot:'*',period,ipl:19000,sf:2500},actor);
  o.savePerson(db,{lot:'Q7A',kind:'Penyewa',name:'QA Renter',start:'2036-01-13',end:'2036-06-12'},actor);
  o.saveMeterBatch(db,lots.map(l=>reading(l)),actor);
  o.saveHandover(db,{lot:'Q7A',complete:true,completed:'01/01/2036',checks:o.handoverChecks},'QA CS');
  const request=d.addRequest(db,{lot:'Q7A',date:'01/01/2036',name:'QA',reporter:'Pemilik',via:'Phone',category:'Plumbing'});
  d.verifyRequest(db,request.id,{date:request.date,by:'QA CS'});
  d.routeRequest(db,request.id,'Engineering');
  const service=d.createWO(db,request.id,{date:request.date});
  d.addLine(db,service.id,{code:'BRG-001',qty:1,billable:true});
  d.closeWO(db,service.id,{startDate:'02/01/2036',startTime:'08:00',closeDate:'02/01/2036',closeTime:'09:00',by:actor,action:'Uji',signed:true,
    beforePhoto:{name:'Sebelum.jpg'},photo:{name:'Sesudah.jpg'}},'eng');
  d.reviewWO(db,request.id,{decision:'confirm',via:'Phone',contact:'QA',note:'Sudah selesai.'},'QA CS','cs');
  o.addCharge(db,{lot:'P7A',period,qty:1,reference:'SIM',code:'BRG-001'},actor);
  const direct=lots.map(l=>o.billingPreview(db,l,period));
  const indexed=operationsScreens.ipl.rows(db,period);
  for(const [k,lot] of lots.entries()){
    const r=indexed.find(x=>x.lot===lot);
    for(const key of Object.keys(direct[k]))assert.deepEqual(r[key],direct[k][key],key);
  }
  o.generateDraft(db,period,lots,actor);
  assert.equal(draftRows(db).length,2);
  o.saveRates(db,{lot:'Q7A',period,ipl:20000},actor);
  assert.equal(draftRows(db).find(x=>x.lot==='Q7A').status,'Draf berubah');
  assert.throws(()=>o.postDraft(db,period,lots,actor),/berubah/);
  assert.equal(db.invoices.length,0);
  o.undoDraft(db,period,lots,'Diperbarui',actor);
  o.generateDraft(db,period,lots,actor);
  const posted=o.postDraft(db,period,lots,actor);
  assert.equal(posted.filter(i=>i.kind==='MC').length,3);
  assert.equal(posted.filter(i=>i.kind==='OT').length,2);
  assert.deepEqual(operationsScreens.ipl.rows(db,period).filter(r=>lots.includes(r.lot)).map(r=>r.state),['Terbit','Terbit']);
});

test('Meter batches validate in order, isolate the CSV preview and roll back dependent flags on error',()=>{
  const db=building();
  const feb=reading('Q7A','2036-02',{e0:110,e1:190,w0:5,w1:8});
  o.saveMeter(db,feb,actor);
  const after=structuredClone(db);
  const jan=reading('q-7a');
  assert.throws(()=>o.saveMeterBatch(db,[jan,reading('P7A',period,{w1:-10})],actor),/Baris 3/);
  assert.deepEqual(db,after);
  const csv='lot,period,date,e0,e1,w0,w1\nQ7A,2036-01,2036-01-03,0,120,0,5\nP7A,2036-01,2036-01-03,0,120,0,5';
  const {draft}=previewCSV(db,'meters',csv,actor,'eng');
  assert.equal(draft.meters.length,3);
  assert.equal(draft.meters[0].flags.length,1);
  assert.deepEqual(db,after);
  o.issueMonth(draft,period,['P7A'],actor);
  assert.throws(()=>o.saveMeterBatch(draft,[{...reading('P7A'),edit:'P7A|'+period}],actor),/terkunci/);
});

test('Ten years for 308 units can be queried before and after a full annual posting',t=>{
  const db=building(),lots=db.units.map(u=>u.lot);
  assert.equal(lots.length,308);
  for(let m=0;m<120;m++){
    const p=(2026+Math.floor(m/12))+'-'+String(m%12+1).padStart(2,'0');
    for(const lot of lots){
      const id='MC-'+String(db.invoices.length+1);
      db.invoices.push({lot,period:p,id,recipient:'QA '+lot,kind:'MC',total:100,paid:25,due:p+'-20'});
      db.payments.push({invoice:id,amount:25});
      db.drafts.push({lot,period:p,id:'DRF-'+db.drafts.length,postedAt:p+'-01'});
      db.meters.push({lot,id:lot+'|'+p,period:p,e0:0,e1:0,w0:0,w1:0,flags:[]});
    }
  }
  const start=performance.now();
  o.saveMeterBatch(db,lots.map(l=>reading(l,period,{e1:40,w1:2})),actor);
  assert.equal(operationsScreens.we.rows(db,period,{scope:'we'}).filter(x=>x.state==='Siap').length,308);
  assert.equal(operationsScreens.payments.rows(db).length,36960);
  assert.equal(accountRows(db).reduce((n,r)=>n+r.balance,0),36960*75);
  const grid=performance.now();
  o.generateDraft(db,period,lots,actor,options);
  assert.equal(draftRows(db).length,308);
  const saved=o.postDraft(db,period,lots,actor,options);
  assert.equal(saved.length,3696);
  assert.equal(new Set(db.invoices.map(i=>i.id)).size,40656);
  assert.equal(draftRows(db).length,0);
  assert.equal(accountRows(db).reduce((n,r)=>n+r.balance,0),36960*75+saved.reduce((n,i)=>n+i.total,0));
  t.diagnostic('308 units × 120 historical months. Read/prepare '+Math.round(grid-start)+' ms, generate, review, post and reconcile next 12 months '+Math.round(performance.now()-grid)+' ms.');
});

test('A full building CSV submits through FormData without replacing the live ledger during preview',async()=>{
  const db=building();
  let submit,change,next;
  const f=new File(['lot,period,date,e0,e1,w0,w1\n'+db.units.map(u=>u.lot+',2036-01,2036-01-03,0,40,0,2').join('\n')],'meter.csv');
  const form={querySelector:()=>({}),elements:{csv:{files:[f],addEventListener:(_,fn)=>{change=fn;}}}};
  const ui={dialog:{querySelector:()=>form},field:()=>'',modal:(_,body,fn)=>{submit=fn;},replaceState:data=>{next=data;}};
  operationHandler(ui)('import-csv',null,{db,actor,role:'eng',screen:'meters',finish:s=>s});
  await change();
  assert.equal(db.meters.length,0);
  assert.equal(next,undefined);
  const data=new FormData();
  data.append('csv',f);
  assert.match(await submit({},data),/308 baris/);
  assert.equal(next.meters.length,308);
  assert.equal(next.meters[307].lot,'P38P2');
  assert.equal(db.meters.length,0);
});
