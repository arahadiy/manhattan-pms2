import test from 'node:test';
import assert from 'node:assert/strict';
import {createPractice,practiceGuide} from '../practice.mjs';
import {billingPreview,saveMeter} from '../operations.mjs';
import * as o from '../operations.mjs';
import * as d from '../domain.mjs';

test('seeds vary but always include the department scenarios and critical meter cases',()=>{
  for(const when of ['2026-12-01','2026-12-31','2026-01-01','2026-02-28']){
    const start=new Date(when+'T10:00:00Z');
    const unique=new Set();
    for(const seed of [1,2,105,687,29338]){
      const db=createPractice(seed,start);
      const {cases:c,period}=db.practice;
      unique.add(c.ready);
      assert.equal(db.units.length,308);
      assert.equal(db.units.filter(u=>u.name).length,20);
      assert.equal(billingPreview(db,c.flagged,period).state,'Tinjau SPV');
      const meter=db.meters.find(r=>r.lot===c.flagged&&r.period===period);
      saveMeter(db,{lot:meter.lot,period,date:meter.date,edit:meter.id,
        e0:meter.e0/100,e1:c.correctedElectric,w0:meter.w0/100,w1:meter.w1/100},'QA SPV');
      assert.equal(billingPreview(db,c.flagged,period).state,'Siap');
      assert.equal(billingPreview(db,c.missing,period).state,'Meter belum ada');
      assert.equal(billingPreview(db,c.ready,period).state,'Siap');
      assert.match(billingPreview(db,c.rented,period).recipient,/^Latihan/);
      assert.ok(db.invoices.find(i=>i.id===c.overdue)?.paid>0);
      assert.ok(db.invoices.find(i=>i.id===c.payment));
      assert.ok(db.contracts.length>=2);
      assert.ok(db.units.filter(x=>x.name).every(x=>x.name.startsWith('Latihan ')));
      for(const role of ['cs','eng','fin','hk','master']) assert.ok(practiceGuide(db,role).steps.length>=3);
    }
    assert.ok(unique.size>1);
  }
});

test('old practice invoices get an explicit tariff without backdating the real default',()=>{
  const db=createPractice(27,new Date('2026-01-08T10:00:00Z'));
  assert.equal(o.utilityRateFor(db,db.practice.agedPeriod).period,'2025-11');
  assert.equal(o.utilityRateFor(db,'2025-10'),null);
  assert.equal(o.utilityRateFor(o.upgrade(d.seed()),'2025-11'),null);
});

test('Q7A follows the same complaint, WO, billable repair, draft, invoice and payment',t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-30T07:00:00Z')});
  const db=createPractice(100), {period}=db.practice, date=d.dateJakarta();
  const step=(role,id)=>practiceGuide(db,role).steps.find(s=>s.id==='alur-'+id);
  const lot=step('cs','unit').query;
  const report=db.requests.find(r=>r.id===step('cs','laporan').query);
  assert.equal(lot,'Q7A');
  assert.equal(report.lot,lot);
  assert.equal(report.via,'WhatsApp');
  assert.equal(step('eng','petugas').blocked,true);
  assert.equal(step('fin','terbit').blocked,true);
  d.verifyRequest(db,report.id,{date,by:'QA CS'});
  d.routeRequest(db,report.id,'Engineering');
  assert.equal(step('cs','laporan').done,false);
  const wo=d.createWO(db,report.id,{date});
  assert.ok(step('cs','laporan').done);
  assert.equal(step('eng','petugas').query,wo.id);
  assert.equal(step('eng','tutup').blocked,true);
  d.assignStaff(db,wo.id,['QA Teknik 1']);
  const line=d.addLine(db,wo.id,{code:'SIM-WASTAFEL',qty:1,billable:true});
  assert.equal(line.total,45000);
  assert.equal(step('eng','tutup').blocked,false);
  assert.equal(step('fin','terbit').blocked,true);
  const photo={name:'latihan.png',data:'data:image/png;base64,QQ=='};
  d.closeWO(db,wo.id,{startDate:date,startTime:'08:00',closeDate:date,closeTime:'09:00',
    by:'QA Teknik 1',action:'Ganti pipa wastafel',beforePhoto:photo,photo,signed:true},'eng');
  assert.equal(step('cs','laporan').screen,'open');
  assert.equal(step('cs','konfirmasi').blocked,false);
  assert.equal(step('fin','terbit').blocked,true);
  assert.ok(!o.chargeRows(db,period,lot).length);
  d.reviewWO(db,report.id,{decision:'confirm',via:'Phone',contact:'Penghuni',note:'Selesai'},'QA CS','cs');
  assert.equal(step('cs','laporan').screen,'done');
  assert.equal(step('eng','tutup').done,true);
  assert.equal(step('fin','terbit').blocked,false);
  assert.equal(step('fin','terbit').query,lot);
  assert.equal(billingPreview(db,lot,period).services,45000);
  o.generateDraft(db,period,[lot],'QA Finance');
  assert.equal(step('fin','bayar').blocked,true);
  const invoice=o.postDraft(db,period,[lot],'QA Finance').find(i=>i.kind==='OT');
  assert.equal(invoice.total,45000);
  assert.equal(step('fin','bayar').query,invoice.id);
  assert.equal(step('fin','bayar').done,false);
  const payment=o.pay(db,{invoice:invoice.id,date,amount:20000,reference:'SIM-WO-01'},'QA Finance');
  assert.equal(step('fin','bayar').done,true);
  assert.equal(step('fin','saldo').query,lot);
  assert.equal(o.outstanding(invoice),25000);
  o.reversePayment(db,payment.id,'Koreksi pembayaran','QA Finance');
  assert.equal(step('fin','bayar').done,false);
  o.voidInvoice(db,invoice.id,'Koreksi biaya perbaikan','QA Finance');
  assert.equal(step('fin','terbit').done,false);
  assert.equal(step('fin','bayar').blocked,true);
});
