import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../domain.mjs';
import * as o from '../operations.mjs';
import {operationsScreens as screens, invoiceLines} from '../operations-ui.mjs';
import {can,canOpen} from '../permissions.mjs';
import {draftRows,draftOpts,monthDetails} from '../batch-ui.mjs';
import {createPractice,practiceGuide} from '../practice.mjs';
import {queues} from '../desk.mjs';

const at='2026-12', actor='QA CS', date='30/12/2026';
const input={date,lot:'B-0803',name:'QA',reporter:'Pemilik',category:'Plumbing',via:'Visit'};
const fixed=t=>t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-30T08:00:00Z')});

test('Only post-STR intake becomes a tenant request. CR has separate history and cannot create WO.',t=>{
 fixed(t);
 const db=o.upgrade(d.seed()), initial=db.requests.length;
 const referral=d.addRequest(db,input,actor);
 assert.equal(referral.id,'CR0001');
 assert.equal(db.requests.length,initial);
 assert.throws(()=>d.verifyRequest(db,referral.id,{date,by:actor}));
 assert.throws(()=>d.createWO(db,referral.id,{date}));
 assert.throws(()=>d.resolveReferral(db,referral.id,{date:'29/12/2026',contact:'QA CR',note:'Diterima'},actor));
 const confirm={date,contact:'QA CR',note:'Diterima'};
 d.resolveReferral(db,referral.id,confirm,actor);
 assert.equal(queues('cs').cr.match(referral),false);
 assert.throws(()=>d.resolveReferral(db,referral.id,confirm,actor));
 assert.equal(db.referrals.length,1);
 o.saveHandover(db,{lot:input.lot,complete:true,completed:date,checks:o.handoverChecks},actor);
 assert.match(d.addRequest(db,{...input,date:'29/12/2026'},actor).id,/^CR/);
 assert.match(d.addRequest(db,input,actor).id,/^TR/);
});

test('Unassigned legacy complaint is referred exactly once and cannot create a WO later',t=>{
 fixed(t);
 const db=o.upgrade(d.seed());
 const r=db.requests.find(x=>!x.woId&&!x.dept);
 const unit=o.lotOf(db,r.lot);
 unit.str=false;
 assert.throws(()=>d.verifyRequest(db,r.id,{date,by:actor}),/Developer/);
 const cr=d.referOld(db,r.id,actor);
 assert.equal(cr.sourceId,r.id);
 assert.throws(()=>d.referOld(db,r.id,actor));
 unit.str=true;
 assert.throws(()=>d.verifyRequest(db,r.id,{date,by:actor}));
 assert.throws(()=>d.createWO(db,r.id,{date}));
});

test('Engineering sees only utility billing and readings, CS receives read-only enquiries',()=>{
 for(const screen of ['utilities','meters','handover-list'])assert.ok(canOpen('eng',screen));
 for(const role of ['eng','cs']){
  for(const screen of ['accounts','debtor','ipl','we','payments','approvals'])assert.equal(canOpen(role,screen),false);
  for(const act of ['view-statement','view-invoice','view-month','pay-invoice','credit-note','approval-view'])assert.equal(can(role,act),false);
 }
 assert.ok(can('eng','utility-detail')&&can('cs','enquiry-detail'));
 assert.ok(!can('eng','enquiry-detail')&&!can('cs','utility-detail'));
 for(const act of ['issue-month','post-month','undo-month','account-va','credit-save','pay-invoice','invoice-void','verify-str','edit-handover','resolve-referral'])assert.equal(can('eng',act),false);
 for(const act of ['edit-invite','edit-handover','add-handover','resolve-referral'])assert.ok(can('cs',act));
});

test('Active draft queue groups a three-month run and recovers its dates, WE and OT are distinct',t=>{
 fixed(t);
 const db=createPractice(125), {missing:lot}=db.practice.cases;
 const opts={scope:'ipl',months:3};
 o.generateDraft(db,at,[lot],actor,opts);
 const drafts=draftRows(db);
 assert.equal(drafts.length,1);
 assert.deepEqual(draftOpts(drafts[0]),opts);
 const row=screens.ipl.rows(db,at,opts).find(x=>x.lot===lot);
 assert.equal(row.issueTotal,drafts[0].amount);
 assert.match(monthDetails(row,String),/02\/2027/);
 assert.equal(row.state,'Draf');
 assert.equal(screens.we.rows(db,at,{scope:'we'}).find(x=>x.lot===lot).state,'Meter belum ada');
 const invoices=o.postDraft(db,at,[lot],actor,opts);
 assert.equal(invoices.length,3);
 assert.equal(draftRows(db).length,0);
 assert.equal(practiceGuide(db,'fin').steps.find(x=>x.id==='split-ipl').done,true);
 assert.equal(practiceGuide(db,'fin').steps.find(x=>x.id==='split-we').done,false);
 assert.equal(screens.debtor.columns.find(c=>c.label==='Jenis').value(invoices[0]),'MC · IPL/SF');
});

test('UI totals subtract both prepaid components from the same statement exactly once',t=>{
 fixed(t);
 const db=createPractice(88),lot=db.practice.cases.ready;
 o.saveRates(db,{lot,period:at,sf:500},actor);
 for(const component of ['ipl','sf']) o.saveCredit(db,{lot,start:at,end:at,amount:20000,reference:'SIM',component},actor);
 o.generateDraft(db,at,[lot],actor,{scope:'ipl'});
 const [i]=o.postDraft(db,at,[lot],actor,{scope:'ipl'});
 assert.equal(i.sfCredit,20000);
 assert.equal(invoiceLines(i).reduce((n,[,amount])=>n+amount,0),i.total);
 assert.equal(screens.accounts.rows(db).find(x=>x.lot===lot).balance,i.total);
});
