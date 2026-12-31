import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuildingPractice} from '../building-practice.mjs';
import {saveBon} from '../bon.mjs';
import {submitReading} from '../meter-entry.mjs';
import {departmentStatus,submitDepartment} from '../readiness.mjs';
import {monthlyPanel,monthlyAction} from '../monthly-ui.mjs';
import {submissionPanel} from '../readiness-ui.mjs';
import {buildingRun,issueBuilding} from '../monthly.mjs';
import {money} from '../domain.mjs';

test('The Finance dashboard starts with exceptions and shows no issue action before both handoffs',()=>{
  const db=createBuildingPractice(1234),period=db.practice.period;
  const ui={db,period,E:String,role:'fin',monthView:{filter:'held',query:'',lot:''}};
  const first=monthlyPanel(ui);
  assert.match(first,/305 Menunggu tim|305<\/strong>Menunggu tim/);
  assert.match(first,/3 unit ditampilkan/);
  assert.doesNotMatch(first,/data-monthly="(?:building|batch)"/);
  assert.equal(submissionPanel(ui,'hk'),'');
  assert.equal(submissionPanel({...ui,role:'cs'},'hk'),'');
  assert.match(submissionPanel({...ui,role:'hk'},'hk'),/Serahkan ke Finance/);
  submitDepartment(db,period,'Engineering','eng');
  assert.doesNotMatch(monthlyPanel(ui),/data-monthly="building"/);
  submitDepartment(db,period,'HK','hk',{count:departmentStatus(db,period,'hk').count});
  const second=monthlyPanel(ui);
  assert.match(second,/Terbitkan semua 305 invoice siap/);
  assert.match(second,/3 unit ditampilkan/);
  assert.doesNotMatch(second,/data-monthly="batch"/);
});

test('A filtered review never shrinks the building action. Printing includes every completed invoice exactly once.',async()=>{
  const db=createBuildingPractice(61),period=db.practice.period;
  for(const t of db.practice.building.bons)saveBon(db,{...t,lines:[{code:t.code,qty:t.qty}]},'HK','hk');
  for(const t of db.practice.building.meters)submitReading(db,t,'Engineering','eng');
  submitDepartment(db,period,'HK','hk',{count:departmentStatus(db,period,'hk').count});
  submitDepartment(db,period,'Engineering','eng');
  const ui={db,period,E:String,role:'fin',actor:'Finance',monthView:{filter:'all',query:'Q7A',lot:''},
    issueWhole:token=>issueBuilding(db,period,token,'Finance','fin'),
    printInvoice:(_,html)=>html};
  const page=monthlyPanel(ui),plan=buildingRun(db,period);
  assert.match(page,/1 unit ditampilkan/);
  assert.match(page,/Terbitkan semua 308 invoice siap/);
  const invoices=await monthlyAction({monthly:'building'},ui);
  assert.equal(invoices.length,308);
  assert.ok(invoices.every(i=>!i.delivery));
  ui.monthView.filter='held';ui.monthView.query='';
  const posted=monthlyPanel(ui);
  assert.ok(posted.includes('Sudah terbit · '+money(plan.amount)));
  assert.match(posted,/Cetak 308 invoice \/ PDF/);
  assert.doesNotMatch(posted,/data-monthly="building"/);
  const print=await monthlyAction({monthly:'print-building'},ui);
  assert.equal(print.split('GRAND TOTAL').length-1,308);
  await assert.rejects(monthlyAction({monthly:'building'},ui));
  assert.equal(db.invoices.length,308);
});
