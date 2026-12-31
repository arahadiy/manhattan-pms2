import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../domain.mjs';
import * as o from '../operations.mjs';
import { operationsScreens, invoiceLines, invoiceTotals, csvRows, stringifyCSV } from '../operations-ui.mjs';

// Fixed clock: payment, STR and reversal dates are all checked against "today".
const clock=t=>t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-22T03:00:00Z')});
const fin='QA Finance', eng='QA Engineering', master='QA Master';
const period='2026-12', lot='Q7A';
const reading={lot,period,date:'20/12/2026',e0:'1000',e1:'1100',w0:'50',w1:'60'};
function setup({meter=true}={}) {
  const db=o.upgrade(d.seed());
  o.saveUnit(db,{lot,owner:'Pemilik Uji',status:'Standard ready'},master);
  if(meter) o.saveMeter(db,reading,eng,'eng');
  return db;
}
const renter=(db,name,start,end)=>o.savePerson(db,{lot,kind:'Penyewa',name,start,end},'QA CS');
const charge=(db,extra={})=>o.addCharge(db,{lot,period,code:'BRG-001',qty:'2',reference:'REF-1',...extra},fin);
const issue=db=>o.issueMonth(db,period,[lot],fin);
const preview=(db,p=period)=>o.billingPreview(db,lot,p);
const dead=(row,reason,actor)=>{
  assert.equal(row.voided.reason,reason);
  assert.equal(row.voided.actor,actor);
  assert.equal(row.voided.at,'2026-12-22T03:00:00.000Z');
};
function closedOrder(db,{type='EX',lines=[{code:'JS-001',qty:1}],closeDate='15/12/2026'}={}) {
  let id;
  if(type==='EX') {
    // This fixture represents a resident repair after handover.
    if(!o.lotOf(db,lot).str)o.saveHandover(db,{lot,complete:true,completed:'01/12/2026',checks:o.handoverChecks},'QA CS');
    const r=d.addRequest(db,{lot,date:'10/12/2026',name:'Uji',reporter:'Pemilik',category:'Mekanikal',via:'Phone'});
    d.verifyRequest(db,r.id,{date:'10/12/2026',by:'QA CS'}); d.routeRequest(db,r.id,'Engineering');
    id=d.createWO(db,r.id,{date:'10/12/2026'}).id;
  } else id=d.addWO(db,{lot,date:'10/12/2026',requestBy:'Uji',via:'Phone',category:'Mekanikal'},'eng').id;
  for(const line of lines) d.addLine(db,id,line);
  d.closeWO(db,id,{startDate:'14/12/2026',startTime:'08:00',closeDate,closeTime:'10:00',by:eng,action:'Selesai',signed:true,beforePhoto:{name:'Awal'},photo:{name:'Akhir'}},'eng');
  if(type==='EX')d.reviewWO(db,db.orders.find(w=>w.id===id).requestId,{decision:'confirm',via:'Phone',contact:'Penghuni',note:'Selesai'},'QA CS','cs');
  return id;
}

test('the recorder of a flagged meter cannot approve it; a different role can',t=>{
  clock(t);
  const db=setup({meter:false});
  const row=o.saveMeter(db,{...reading,e1:'4200'},eng,'eng');
  assert.equal(preview(db).state,'Tinjau SPV');
  assert.throws(()=>o.confirmMeter(db,row.id,'Sudah dicek di lokasi',eng,'eng'),/pencatat tidak dapat/);
  assert.throws(()=>o.confirmMeter(db,row.id,'Sudah dicek di lokasi','Teknisi Lain','eng'),/pencatat tidak dapat/);
  assert.throws(()=>o.confirmMeter(db,row.id,'Sudah dicek di lokasi',fin,'fin'),/Hanya Master atau Engineering/);
  assert.throws(()=>o.confirmMeter(db,row.id,'singkat',master,'master'),/10 karakter/);
  o.confirmMeter(db,row.id,'Sudah dicek di lokasi',master,'master');
  assert.equal(row.confirmedBy,master);
  assert.equal(preview(db).state,'Siap');
  assert.equal(db.audit.at(-1).reason,'Sudah dicek di lokasi');

  o.saveMeter(db,{...reading,e1:'4300',edit:row.id},master,'master');
  assert.throws(()=>o.confirmMeter(db,row.id,'Sudah dicek di lokasi',master,'master'),/Engineering harus meninjaunya/);
  o.confirmMeter(db,row.id,'Sudah dicek di lokasi',eng,'eng');
});

test('readings stored before roles were recorded still count as Engineering entries',t=>{
  clock(t);
  const db=setup({meter:false});
  const row=o.saveMeter(db,{...reading,e1:'4200'},'QA Demo');
  delete row.actorRole;
  assert.throws(()=>o.confirmMeter(db,row.id,'Sudah dicek di lokasi',eng,'eng'),/pencatat/);
});

test('correcting an earlier month re-flags the next month and withdraws its approval',t=>{
  clock(t);
  const db=setup({meter:false});
  const nov=o.saveMeter(db,{lot,period:'2026-11',date:'20/11/2026',e0:'900',e1:'1000',w0:'40',w1:'50'},eng,'eng');
  const dec=o.saveMeter(db,reading,eng,'eng');
  assert.deepEqual(dec.flags,[]);
  const edit={lot,period:'2026-11',edit:nov.id,e0:'900',w0:'40',w1:'50'};
  o.saveMeter(db,{...edit,date:'20/11/2026',e1:'980'},eng,'eng');
  assert.deepEqual(dec.flags,['Meter awal berbeda dari catatan terakhir']);
  assert.equal(preview(db).state,'Tinjau SPV');
  o.confirmMeter(db,dec.id,'Meter diganti di tengah bulan',master,'master');
  o.saveMeter(db,{...edit,date:'21/11/2026',e1:'980'},eng,'eng');
  assert.ok(dec.confirmed,'changing only the read date keeps the approval');
  o.saveMeter(db,{...edit,date:'21/11/2026',e1:'970'},eng,'eng');
  assert.equal(dec.confirmed,'');
  assert.equal(dec.reviews[0].confirmedBy,master);
  o.saveMeter(db,{...edit,date:'21/11/2026',e1:'1000'},eng,'eng');
  assert.deepEqual(dec.flags,[]);
  assert.equal(preview(db).state,'Siap');
});

test('a reading inserted between two months re-checks the later one',t=>{
  clock(t);
  const db=setup();
  o.saveMeter(db,{lot,period:'2026-10',date:'20/10/2026',e0:'800',e1:'990',w0:'40',w1:'50'},eng,'eng');
  assert.match(db.meters.find(m=>m.period===period).flags[0],/Meter awal berbeda/);
});

test('meter photos must be images',t=>{
  clock(t);
  const db=setup({meter:false});
  const photo=type=>({name:'uji',data:'data:'+type+';base64,aGFsbw=='});
  for(const type of ['text/plain','image/svg+xml','application/pdf']) {
    assert.throws(()=>o.saveMeter(db,{...reading,ePhoto:photo(type)},eng,'eng'),/harus berupa gambar/,type);
    assert.throws(()=>o.saveMeter(db,{...reading,wPhoto:photo(type)},eng,'eng'),/harus berupa gambar/,type);
  }
  assert.equal(db.meters.length,0);
  assert.ok(o.saveMeter(db,{...reading,ePhoto:photo('image/png'),wPhoto:photo('image/jpeg')},eng,'eng'));
});

test('utility tariffs and PPN follow their effective month and keep history',t=>{
  clock(t);
  const db=setup();
  assert.deepEqual([preview(db).electricity,preview(db).water,preview(db).tax],[187000,71500,0]);
  assert.equal(o.utilityRateFor(db,'2025-06'),null);
  o.saveUtilityRate(db,{period:'2027-01',electricity:'Rp 2.000',water:'Rp 8.000',ppn:'11'},master);
  assert.equal(preview(db).electricity,187000);
  o.saveUtilityRate(db,{period,electricity:'Rp 1.900',water:'Rp 7.200',ppn:'11,5'},master);
  const bill=preview(db);
  assert.deepEqual([bill.electricity,bill.water,bill.tax],[190000,72000,Math.round(262000*.115)]);
  assert.equal(bill.total,bill.IPL+190000+72000+bill.tax);
  const [invoice]=issue(db);
  assert.equal(invoice.tax,bill.tax);
  o.saveUtilityRate(db,{period,electricity:'9999',water:'9999',ppn:''},master);
  assert.equal(invoice.electricity,190000);
  assert.deepEqual(invoice.tariffs,{electricity:1900,water:7200,ppn:11.5});
  const row=db.utilityRates.find(r=>r.period===period);
  assert.equal(row.history[0].electricity,1900);
  for(const ppn of ['100','-1','abc','1,234']) assert.throws(()=>o.saveUtilityRate(db,{period,electricity:'1',water:'1',ppn},master),/PPN/);
});

test('a tariff is archived with a reason, and one must always remain',t=>{
  clock(t);
  const db=setup();
  assert.throws(()=>o.archiveUtilityRate(db,'UTL-2026-01','Salah input',master),/Setidaknya satu/);
  o.saveUtilityRate(db,{period,electricity:'5000',water:'7150',ppn:'0'},master);
  assert.throws(()=>o.archiveUtilityRate(db,'UTL-'+period,'',master),/Alasan/);
  o.archiveUtilityRate(db,'UTL-'+period,'Salah bulan',master);
  dead(db.utilityRates.find(r=>r.period===period),'Salah bulan',master);
  assert.equal(o.utilityRateFor(db,period).electricity,1870);
  o.saveUtilityRate(db,{period,electricity:'2100',water:'7150',ppn:'0'},master);
  assert.equal(o.utilityRateFor(db,period).electricity,2100);
  assert.equal(db.utilityRates.find(r=>r.period===period).history[0].voided.reason,'Salah bulan');
});

test('housekeeping packages are billed in the month each cycle starts',t=>{
  clock(t);
  const weekly={group:'Paket mingguan',start:'2026-12-10',end:'2027-01-20'};
  assert.equal(o.contractCycles(weekly,'2026-11'),0);
  assert.equal(o.contractCycles(weekly,'2026-12'),4);
  assert.equal(o.contractCycles(weekly,'2027-01'),2);
  assert.equal(o.contractCycles(weekly,'2027-02'),0);
  const monthly={group:'Paket bulanan',start:'2026-01-31',end:'2026-04-29'};
  assert.deepEqual(['2025-12','2026-01','2026-02','2026-03','2026-04'].map(p=>o.contractCycles(monthly,p)),[0,1,1,1,0]);

  const db=setup();
  o.saveContract(db,{lot,code:'HK-MINGGU',start:'2026-12-01',end:'2026-12-31'},'QA CS');
  const bill=preview(db);
  assert.equal(bill.status,'MC + OT Siap');
  assert.equal(bill.services,5*150000);
  const [,ot]=issue(db);
  assert.equal(ot.total,750000);
  assert.equal(ot.charges[0].source,'Housekeeping');
  assert.equal(preview(db).state,'Terbit');
  assert.throws(()=>o.voidContract(db,db.contracts[0].id,'Salah unit',master,'master'),/sudah ditagih/);
  o.voidInvoice(db,ot.id,'Salah unit',fin);
  o.voidContract(db,db.contracts[0].id,'Salah unit',master,'master');
  assert.equal(preview(db).services,null);
  o.saveContract(db,{lot,code:'HK-BULAN',start:'2026-12-01',end:'2026-12-31'},'QA CS');
  assert.equal(preview(db).services,550000);
});

test('closed Work Order lines reach the bill once, only when billable',t=>{
  clock(t);
  const db=setup();
  const id=closedOrder(db,{lines:[{code:'JS-001',qty:1},{code:'BRG-001',qty:2},{code:'BRG-002',qty:1,billable:false}]});
  closedOrder(db,{type:'IN'});
  closedOrder(db,{closeDate:'02/01/2027'});
  const rows=o.chargeRows(db,period,lot);
  assert.deepEqual(rows.map(r=>[r.reference,r.code,r.total]),[[id,'JS-001',125000],[id,'BRG-001',90000]]);
  assert.throws(()=>charge(db,{reference:id.toLowerCase()}),/ditagih otomatis/);
  const [,ot]=issue(db);
  assert.equal(ot.total,215000);
  assert.ok(o.chargeRows(db,period,lot).every(r=>r.invoice===ot.id&&r.status==='Terbit'));
  assert.throws(()=>issue(db),/Pilih tagihan/);
  charge(db,{reference:'SUSULAN'});
  assert.equal(preview(db).status,'MC Terbit · OT Siap');
  const [extra]=issue(db);
  assert.equal(extra.total,90000,'a later service gets its own invoice without repeating earlier lines');
});

test('a WO item Finance already keyed by hand is not billed twice',t=>{
  clock(t);
  const db=setup();
  const id=closedOrder(db);
  db.charges.push({id:'OT-0001',lot,period,code:'JS-001',label:'Lama',qty:1,rate:125000,total:125000,reference:id});
  assert.deepEqual(o.chargeRows(db,period,lot).map(r=>r.source),['Manual']);
});

test('service charges are cancelled with a reason from any source and never deleted',t=>{
  clock(t);
  const db=setup();
  charge(db);
  const id=closedOrder(db);
  o.saveContract(db,{lot,code:'HK-BULAN',start:'2026-12-01',end:'2027-01-31'},'QA CS');
  const rows=o.chargeRows(db,period,lot);
  assert.equal(rows.length,3);
  assert.throws(()=>o.voidCharge(db,rows[0].id,period,'',fin),/Alasan/);
  assert.throws(()=>o.voidCharge(db,rows[0].id,period,'xx',fin),/5 karakter/);
  for(const row of rows) o.voidCharge(db,row.id,period,'Salah catat',fin);
  assert.equal(o.chargeRows(db,period,lot).length,3);
  for(const row of o.chargeRows(db,period,lot)) dead(row,'Salah catat',fin);
  assert.equal(preview(db).services,null);
  assert.equal(preview(db,'2027-01').services,550000,'only this month of the contract is waived');
  assert.throws(()=>o.voidCharge(db,rows[0].id,period,'Salah catat',fin),/belum dibatalkan/);
  charge(db);
  assert.throws(()=>charge(db,{code:'JS-001',reference:id}),/ditagih otomatis/);
  issue(db);
  assert.throws(()=>o.voidCharge(db,db.charges.at(-1).id,period,'Salah catat',fin),/sudah terbit/);
});

test('voiding an invoice keeps it, returns IPL credit, and reopens the month',t=>{
  clock(t);
  const db=setup();
  o.saveCredit(db,{lot,start:period,end:'2027-01',amount:'Rp 100.000',reference:'A'},fin);
  o.saveCredit(db,{lot,start:period,end:'2027-01',amount:'Rp 50.000',reference:'B'},fin);
  charge(db);
  const [mc,ot]=issue(db);
  assert.deepEqual(db.credits.map(c=>c.balance),[0,0]);
  assert.throws(()=>o.voidCredit(db,db.credits[0].id,'Salah unit',fin),/sudah dipakai/);
  assert.throws(()=>o.voidInvoice(db,mc.id,' ',fin),/Alasan/);
  o.voidInvoice(db,mc.id,'Meter salah unit',fin);
  dead(mc,'Meter salah unit',fin);
  assert.equal(o.outstanding(mc),0);
  assert.equal(o.invoiceStatus(mc),'Dibatalkan');
  assert.deepEqual(db.credits.map(c=>c.balance),[100000,50000]);
  assert.equal(db.invoices.length,2);
  assert.throws(()=>o.voidInvoice(db,mc.id,'Meter salah unit',fin),/sudah dibatalkan/);
  assert.throws(()=>o.pay(db,{invoice:mc.id,reference:'X',amount:'1',date:'20/12/2026'},fin),/sudah dibatalkan/);
  assert.equal(preview(db).status,'MC Siap · OT Terbit');
  o.saveMeter(db,{...reading,e1:'1050',edit:lot+'|'+period},eng,'eng');
  const [again]=issue(db);
  assert.notEqual(again.id,mc.id);
  assert.equal(again.electricity,93500);
  o.voidInvoice(db,ot.id,'Layanan batal',fin);
  assert.equal(o.chargeRows(db,period,lot)[0].status,'Belum ditagih');
});

test('invoices issued before credit use was recorded still return their credit',t=>{
  clock(t);
  const db=setup();
  o.saveCredit(db,{lot,start:period,end:period,amount:'100000',reference:'A'},fin);
  const [mc]=issue(db);
  delete mc.creditUse; delete mc.credited;
  assert.throws(()=>o.voidCredit(db,db.credits[0].id,'Salah unit',fin),/sudah dipakai/);
  o.voidInvoice(db,mc.id,'Salah unit',fin);
  assert.equal(db.credits[0].balance,100000);
  o.voidCredit(db,db.credits[0].id,'Salah unit',fin);
  dead(db.credits[0],'Salah unit',fin);
  assert.equal(preview(db).credit,0);
  o.saveCredit(db,{lot,start:period,end:period,amount:'70000',reference:'A'},fin);
  assert.equal(preview(db).credit,70000);
});

test('payments are reversed, and credit notes reduce the balance',t=>{
  clock(t);
  const db=setup();
  const [mc]=issue(db), total=mc.total;
  const payment=o.pay(db,{invoice:mc.id,reference:'TRF-1',amount:'Rp 1.000.000',date:'21/12/2026'},fin);
  assert.throws(()=>o.voidInvoice(db,mc.id,'Salah unit',fin),/sudah menerima pembayaran/);
  assert.throws(()=>o.reversePayment(db,payment.id,'',fin),/Alasan/);
  o.reversePayment(db,payment.id,'Nominal keliru',fin);
  dead(payment,'Nominal keliru',fin);
  assert.equal(mc.paid,0);
  assert.equal(db.payments.length,1);
  assert.throws(()=>o.reversePayment(db,payment.id,'Nominal keliru',fin),/belum dibatalkan/);
  o.pay(db,{invoice:mc.id,reference:'TRF-1',amount:'100.000',date:'21/12/2026'},fin);

  const note=o.addCreditNote(db,{invoice:mc.id,amount:'Rp 71.500',reason:'Air terhitung dua kali'},fin);
  assert.match(note.id,/^CN-202612-0001$/);
  assert.equal(o.outstanding(mc),total-171500);
  assert.throws(()=>o.addCreditNote(db,{invoice:mc.id,amount:String(total),reason:'Terlalu besar'},fin),/melebihi sisa/);
  assert.throws(()=>o.addCreditNote(db,{invoice:mc.id,amount:'1',reason:''},fin),/Alasan/);
  assert.throws(()=>o.pay(db,{invoice:mc.id,reference:'TRF-2',amount:String(total-100000),date:'21/12/2026'},fin),/melebihi sisa/);
  o.voidCreditNote(db,note.id,'Koreksi keliru',fin);
  dead(note,'Koreksi keliru',fin);
  assert.equal(o.outstanding(mc),total-100000);
  o.addCreditNote(db,{invoice:mc.id,amount:String(total-100000),reason:'Dibebaskan GM'},fin);
  assert.equal(o.invoiceStatus(mc),'Lunas');
  assert.match(o.paymentBlock(mc),/sudah lunas/);
  assert.throws(()=>o.pay(db,{invoice:mc.id,reference:'TRF-3',amount:'1',date:'21/12/2026'},fin),/sudah lunas/);
});

test('voiding an invoice also closes its credit notes',t=>{
  clock(t);
  const db=setup();
  const [mc]=issue(db);
  o.addCreditNote(db,{invoice:mc.id,amount:'1000',reason:'Koreksi awal'},fin);
  o.voidInvoice(db,mc.id,'Terbit ulang',fin);
  dead(db.creditNotes[0],'Terbit ulang',fin);
});

test('payment dates stay between the billing period and today',t=>{
  clock(t);
  const db=setup();
  const [mc]=issue(db);
  const pay=date=>o.pay(db,{invoice:mc.id,reference:date,amount:'1000',date},fin);
  assert.throws(()=>pay('01/01/2000'),/sebelum periode tagihan \(01\/12\/2026\)/);
  assert.throws(()=>pay('30/11/2026'),/sebelum periode/);
  assert.throws(()=>pay('23/12/2026'),/masa depan/);
  pay('01/12/2026'); pay('22/12/2026');
  assert.equal(mc.paid,2000);
});

test('STR dates cannot precede the last invitation or fall outside a sensible range',t=>{
  clock(t);
  const db=setup({meter:false});
  const finish=(completed,extra)=>o.saveHandover(db,{lot,complete:true,completed,checks:o.handoverChecks,...extra},'QA CS');
  assert.throws(()=>finish('01/01/2000'),/terlalu lama/);
  assert.throws(()=>o.saveHandover(db,{lot,invite:true,invited:'01/01/2000'},'QA CS'),/terlalu lama/);
  o.saveHandover(db,{lot,invite:true,invited:'20/12/2026'},'QA CS');
  assert.throws(()=>finish('01/01/2020'),/sebelum tanggal undangan 20\/12\/2026/);
  assert.throws(()=>finish('19/12/2026'),/sebelum tanggal undangan/);
  assert.throws(()=>finish('23/12/2026'),/masa depan/);
  assert.throws(()=>finish('21/12/2026',{paidDate:'01/01/2000'}),/Tanggal bayar IPL\/SF terlalu lama/);
  assert.notEqual(o.lotOf(db,lot).str,true);
  finish('21/12/2026');
  assert.equal(o.lotOf(db,lot).strDate,'2026-12-21');
});

test('a mid-month tenant change splits every component by days without losing a Rupiah',t=>{
  clock(t);
  const db=setup();
  o.saveUtilityRate(db,{period,electricity:'1873',water:'7151',ppn:'11'},master);
  o.saveRates(db,{lot,period,sf:'1333'},master);
  const whole=preview(db);
  o.saveCredit(db,{lot,start:period,end:period,amount:'100001',reference:'A'},fin);
  const first=renter(db,'Penyewa A','2026-11-01','2027-10-31');
  o.endPerson(db,first.id,'2026-12-10',"QA CS",'Pindah');
  renter(db,'Penyewa B','2026-12-15','2027-12-14');
  const bill=preview(db);
  assert.deepEqual(bill.parts.map(p=>[p.name,p.kind,p.days]),[['Penyewa A','Penyewa',10],['Pemilik Uji','Pemilik',4],['Penyewa B','Penyewa',17]]);
  assert.match(bill.note,/Penyewa A tgl 1–10 \(10 hari\)/);
  assert.equal(bill.recipient,'Penyewa A + Pemilik Uji + Penyewa B');
  for(const key of ['IPL','SF','electricity','water','tax']) {
    assert.equal(bill[key],whole[key],key);
    assert.equal(bill.parts.reduce((n,p)=>n+p[key],0),whole[key],key);
  }
  assert.equal(bill.total,whole.total-100001);
  const invoices=issue(db);
  assert.deepEqual(invoices.map(i=>i.recipient),['Penyewa A','Pemilik Uji','Penyewa B']);
  assert.equal(invoices.reduce((n,i)=>n+i.total,0),bill.total);
  assert.equal(db.credits[0].balance,0);
  assert.equal(invoices[2].from,'2026-12-15');
  assert.equal(preview(db).status,'MC Terbit');

  o.pay(db,{invoice:invoices[0].id,reference:'T',amount:'1000',date:'20/12/2026'},fin);
  assert.throws(()=>o.voidInvoice(db,invoices[2].id,'Salah tanggal',fin),new RegExp(invoices[0].id));
  o.reversePayment(db,db.payments[0].id,'Salah tanggal',fin);
  assert.equal(o.voidInvoice(db,invoices[2].id,'Salah tanggal',fin).length,3);
  assert.equal(db.credits[0].balance,100001);
  assert.equal(preview(db).state,'Siap');
});

test('IPL break days are not charged to whoever lives there on those days',t=>{
  clock(t);
  const db=setup();
  o.saveBreak(db,{lot,from:'2026-12-01',until:'2026-12-10'},fin);
  const whole=preview(db).IPL;
  const first=renter(db,'Penyewa A','2026-11-01','2027-10-31');
  o.endPerson(db,first.id,'2026-12-10','QA CS','Pindah');
  renter(db,'Penyewa B','2026-12-11','2027-12-10');
  assert.deepEqual(preview(db).parts.map(p=>p.IPL),[0,whole]);
});

test('full-month tenants and same-tenant renewals still get one invoice',t=>{
  clock(t);
  const db=setup();
  renter(db,'Penyewa A','2026-06-01','2026-12-14');
  renter(db,'Penyewa A','2026-12-15','2027-06-14');
  assert.equal(preview(db).note,'');
  assert.deepEqual(issue(db).map(i=>[i.recipient,i.days]),[['Penyewa A',31]]);
});

test('days without a named payer hold the bill instead of moving to the tenant',t=>{
  clock(t);
  const db=setup();
  renter(db,'Penyewa A','2026-12-10','2027-12-09');
  o.saveUnit(db,{lot,owner:'',status:'Standard ready'},master);
  assert.equal(preview(db).state,'Lengkapi penghuni');
  assert.match(preview(db).note,/Pemilik belum diisi/);
});

test('Penagihan Bulanan shows MC and OT together',t=>{
  clock(t);
  const db=setup();
  charge(db);
  const [mc,ot]=issue(db), bill=preview(db);
  assert.equal(bill.status,'MC + OT Terbit');
  assert.equal(bill.total,mc.total+ot.total);
  assert.equal(bill.services,90000);
  assert.deepEqual(bill.invoices,[mc.id,ot.id]);
  const screen=operationsScreens.ipl, row=screen.rows(db,period).find(r=>r.lot===lot);
  const cell=label=>screen.columns.find(c=>c.label===label).value(row);
  assert.equal(cell('Status'),'MC + OT Terbit');
  assert.equal(cell('Total'),d.money(mc.total+90000));
  assert.equal(cell('No. Invoice'),mc.id+' · '+ot.id);
});

test('invoice lines never show Rp -0 and list what was charged',t=>{
  clock(t);
  const db=setup();
  charge(db);
  const [mc,ot]=issue(db);
  const shown=[...invoiceLines(mc),...invoiceTotals(mc)].map(([label,total])=>label+' '+d.money(total));
  assert.ok(shown.includes('Kredit IPL Rp\u00a00'));
  assert.ok(shown.every(x=>!x.includes('-0')));
  assert.match(shown.join('|'),/Listrik · 100 kWh × Rp\u00a01\.870/);
  assert.deepEqual(invoiceLines(ot),[['Lampu LED 9 W × 2 kali',90000]]);
  assert.ok(invoiceLines({...mc,credit:5000}).some(([label,n])=>label==='Kredit IPL'&&n===-5000));
});

test('period labels use mm/yyyy on screen and keep YYYY-MM in CSV',()=>{
  assert.equal(o.periodLabel('2026-12'),'12/2026');
  assert.equal(o.periodLabel(''),'');
  const periodCol=operationsScreens.debtor.columns.find(c=>c.label==='Periode');
  assert.equal(periodCol.value({period:'2026-12'}),'12/2026');
  assert.equal(periodCol.csv({period:'2026-12'}),'2026-12');
});

test('CSV exports carry plain numbers and dd/mm/yyyy dates; the screen keeps Rupiah',t=>{
  clock(t);
  const db=setup();
  const [mc]=issue(db);
  const screen=operationsScreens.debtor;
  const text=stringifyCSV(csvRows(screen.columns,screen.rows(db,period)));
  assert.doesNotMatch(text,/Rp/);
  assert.match(text,new RegExp(','+mc.total+',0,0,'+mc.total+','));
  assert.match(text,/"20\/12\/2026"/);
  assert.match(screen.columns.find(c=>c.label==='Total').value(mc),/^Rp\u00a0[\d.]+$/);
  for(const [name,def] of Object.entries(operationsScreens)) {
    if(!def.columns) continue;
    const rows=def.rows(db,period);
    assert.doesNotMatch(stringifyCSV(csvRows(def.columns,rows)),/"-?Rp/,name);
  }
  assert.equal(stringifyCSV([[-5,'-5','=1+1',115.15]]),`-5,"'-5","'=1+1",115.15`);
});

test('legacy demo units take per-type prices, including in saved workspaces',t=>{
  clock(t);
  const db=o.upgrade(d.seed());
  const legacy=['A-0101','A-0202','B-0704','B-0803'];
  d.saveItem(db,{code:'TIER',description:'Uji tipe',byType:true,rateAP:1000,rateB:2000,rateBA:3000,rateCE:4000,rateDS:5000});
  const price=lot=>d.itemRate(db.items.find(i=>i.code==='TIER'),o.lotOf(db,lot));
  assert.deepEqual(legacy.map(price),[1000,1000,2000,2000]);
  o.addCharge(db,{lot:'B-0704',period,code:'TIER',qty:1,reference:'X'},fin);
  const old=o.upgrade(d.seed());
  for(const code of legacy) delete o.lotOf(old,code).type;
  for(const key of ['creditNotes','utilityRates']) delete old[key];
  o.upgrade(old);
  assert.ok(legacy.every(code=>o.lotOf(old,code).type));
  assert.equal(old.utilityRates.length,1);
  assert.deepEqual(old.creditNotes,[]);
  assert.equal(o.lotTypeRows(old).reduce((n,r)=>n+r.count,0),308);
  assert.ok(o.lotTypeRows(old).every(r=>Number.isFinite(r.area)));
});

test('unit types are archived with a reason and can be registered again',t=>{
  clock(t);
  const db=setup();
  const type={type:'Z9',area:'50',ipl:'1000',sf:'0'};
  o.saveLotType(db,type,master);
  assert.throws(()=>o.archiveLotType(db,'Z9|50','',master),/Alasan/);
  o.archiveLotType(db,'Z9|50','Tidak dipakai',master);
  assert.equal(db.lotTypes[0].archived.reason,'Tidak dipakai');
  assert.ok(!o.lotTypeRows(db).some(r=>r.id==='Z9|50'));
  o.saveLotType(db,type,master);
  assert.ok(o.lotTypeRows(db).some(r=>r.id==='Z9|50'));
});

test('clearing a Rupiah input leaves it empty, so an all-unit rate change keeps the other rate',t=>{
  clock(t);
  assert.deepEqual(d.formatMoneyInput('Rp\u00a0'),{value:'',caret:0});
  assert.deepEqual(d.formatMoneyInput(''),{value:'',caret:0});
  assert.equal(d.formatMoneyInput('0').value,'Rp\u00a00');
  assert.equal(d.formatMoneyInput('1250000').value,'Rp\u00a01.250.000');
  const middle=d.formatMoneyInput('Rp\u00a01.2950.000',8);
  assert.equal(middle.value,'Rp\u00a012.950.000');
  assert.equal(middle.value.slice(middle.caret),'0.000');
  const db=setup();
  o.saveRates(db,{lot:'*',period,ipl:'19000',sf:'1500'},master);
  o.saveRates(db,{lot:'*',period,ipl:'20000',sf:d.formatMoneyInput('Rp\u00a0').value},master);
  assert.deepEqual(o.rateFor(db,'P8A',period),{ipl:20000,sf:1500});
});

test('inactive residents and settled invoices refuse to open their forms',async t=>{
  clock(t);
  const { operationHandler }=await import('../operations-ui.mjs');
  const opened=[], text=()=>'';
  const handle=operationHandler({modal:title=>opened.push(title),input:text,dateField:text,select:text,options:text,textarea:text,lot:text,file:text,
    detail:text,field:text,E:String,today:()=>'22/12/2026',dialog:{},model:o,currency:d.money,printInvoice:text});
  const db=setup(), context={db,period,actor:fin,role:'fin',screen:'renters',finish:text};
  const person=renter(db,'Penyewa A','2026-11-01','2027-10-31');
  o.endPerson(db,person.id,'2026-12-10','QA CS','Pindah');
  for(const action of ['person-end','person-edit','member-add']) assert.throws(()=>handle(action,person,context),/sudah nonaktif sejak 10\/12\/2026/,action);
  const [mc]=issue(db);
  o.pay(db,{invoice:mc.id,reference:'A',amount:String(mc.total),date:'21/12/2026'},fin);
  assert.throws(()=>handle('pay-invoice',mc,context),/sudah lunas/);
  assert.throws(()=>handle('invoice-void',mc,context),/sudah menerima pembayaran/);
  assert.throws(()=>handle('meter-photos',db.meters[0],context),/Belum ada foto/);
  handle('view-invoice',mc,{...context,screen:'debtor'});
  assert.match(opened[0],/^Invoice Demo · /);
});

test('No future fallback for unpriced months',()=>{
  const db=setup();
  o.saveUtilityRate(db,{period:'2027-01',electricity:'3000',water:'8000'},master);
  o.archiveUtilityRate(db,'UTL-2026-01','Salah input',master);
  assert.match(preview(db).status,/Tarif utilitas/);
  assert.throws(()=>issue(db),/siap/);
  assert.equal(db.invoices.length,0);
});
test('Earlier reading requires reconciliation before changing issued baseline',()=>{
  const db=setup(), [inv]=issue(db);
  const save=()=>o.saveMeter(db,{...reading,period:'2026-11',date:'20/11/2026',e0:'900',e1:'1050'},eng);
  const before=structuredClone(db);
  assert.throws(save,/Rekonsiliasi/);
  assert.deepEqual(db,before);
  o.voidInvoice(db,inv.id,'Koreksi meter',fin);
  save();
  assert.match(preview(db).status,/Tinjau SPV/);
});
test('Resolve unit aliases before issuing a batch',()=>{
  const db=setup();
  assert.equal(o.issueMonth(db,period,[lot,'q-7a','Q.7A'],fin).length,1);
});
