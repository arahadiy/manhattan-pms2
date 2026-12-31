import {setupReadOnly} from '../access-views.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPractice,practiceGuide} from '../practice.mjs';
import {accountRows,operationsScreens} from '../operations-ui.mjs';
import {setupHandover,deskSummary,queues} from '../desk.mjs';
import {can,canOpen} from '../permissions.mjs';
import * as o from '../operations.mjs';
import * as d from '../domain.mjs';

setupHandover(operationsScreens);
setupReadOnly(operationsScreens,[]);
test('Dashboard links resolve to accessible queues and reflect cash and due dates',()=>{
 const db=createPractice(50), period=db.practice.period;
 for(const role of ['master','fin','cs','eng']){
   const summary=deskSummary(db,role,period,operationsScreens,String);
   for(const [,screen,id] of summary.matchAll(/data-screen="([^"]+)" data-queue="([^"]+)"/g)){
     assert.ok(canOpen(role,screen),role+' '+screen);
     assert.equal(queues(role)[id].screen,screen);
   }
 }
 const all=accountRows(db),rows=all.filter(queues('master').overdue.match);
 assert.equal(rows.length,d.dateJakarta().slice(0,2)>'20'?3:2);
 assert.equal(all.reduce((n,x)=>n+x.balance,0),db.invoices.reduce((n,i)=>n+o.outstanding(i),0));
 assert.equal(operationsScreens.renters.rows(db).filter(queues('cs').expired.match).length,1);
 assert.ok(!can('eng','post-month')&&can('fin','post-month'));
});
test('Prepaid STR exercise keeps one unit blocked, then credits only verified IPL',()=>{
 const db=createPractice(105), {period,cases}=db.practice, lot=cases.prepaid;
 const h=operationsScreens.str.rows(db).find(x=>x.lot===lot);
 assert.equal(h.details.advanceMonths,3);
 assert.throws(()=>o.generateDraft(db,period,[lot],'QA'));
 const credit=o.saveCredit(db,{lot,start:period,end:period.slice(0,4)*1+1+'-12',reference:'SIM-STR-03',amount:cases.prepaidAmount},'QA');
 o.reconcileSTR(db,{lot,creditId:credit.id,reason:'SIM-STR-03'},'QA');
 assert.equal(o.billingPreview(db,lot,period).credit,cases.prepaidAmount/3);
 assert.ok(practiceGuide(db,'fin').steps.find(s=>s.id==='cek-str').done);
});
test('CS waiting queue clears only on WO creation; engineering count excludes CS work',()=>{
 const db=createPractice(2),r=db.requests.find(x=>x.id===db.practice.cases.request);
 d.verifyRequest(db,r.id,{date:d.dateJakarta(),by:'CS'});
 d.routeRequest(db,r.id,'Engineering');
 assert.ok(queues('cs').routed.match(r));
 const w=d.createWO(db,r.id);
 assert.ok(!queues('cs').routed.match(r));
 assert.ok(queues('eng').noStaff.match(w));
 assert.ok(!queues('eng').noStaff.match({...w,dept:'CS'}));
});
