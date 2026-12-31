import test from 'node:test';
import assert from 'node:assert/strict';
import * as o from '../operations.mjs';
import {seed} from '../domain.mjs';
import {configurePenalty,penaltyLines} from '../penalties.mjs';
import {closePeriod,closure,requestReopen,decideReopen,reviewPeriod} from '../periods.mjs';
import {requestCorrection} from '../approvals.mjs';
import {invoicePrint} from '../invoice-print.mjs';
import {bankPending,recordDeposits} from '../bank.mjs';
import {can,canOpen} from '../permissions.mjs';

const lot='Q7A', period='2026-08', next='2026-09', opts={scope:'ipl'},fin='Finance',gm='GM';
const policy={base:'ipl',mode:'difference',start:next,confirm:true,second:2,third:3,reason:'Simulasi denda'};
function fixture(t){
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-15T06:00Z')});
 const db=o.upgrade(seed());
 o.saveUnit(db,{lot,owner:'Simulasi',status:'Standard ready'},'TR');
 const draft=p=>o.generateDraft(db,p,[lot],fin,opts);
 const issue=p=>{draft(p);return o.postDraft(db,p,[lot],fin,opts)[0]};
 const source=issue(period);
 const activate=(options={})=>configurePenalty(db,{...policy,...options},gm,'master');
 return {db,source,draft,issue,activate};
}
test('Penalties require explicit GM policy, use rounded principal, post only once and print a consistent linked bill',t=>{
 const {db,source,activate,issue}=fixture(t);
 assert.deepEqual(penaltyLines(db,next),[]);
 assert.throws(()=>configurePenalty(db,policy,fin,'fin'));
 assert.throws(()=>activate({confirm:false}));
 assert.throws(()=>activate({second:1}));
 activate();
 const fee=Math.round(source.IPL*.05);
 assert.equal(penaltyLines(db,next)[0].amount,fee);
 const bill=issue(next);
 assert.equal(bill.total,bill.IPL+fee);
 assert.equal(bill.penalties[0].sourceId,source.id);
 assert.match(invoicePrint(db,bill),/Denda Tahap I /);
 assert.deepEqual(penaltyLines(db,next),[]);
 assert.throws(()=>o.voidInvoice(db,source.id,'Uji batal',gm),/terkait/);
 const stage2=penaltyLines(db,'2026-10').find(x=>x.sourceId===source.id);
 assert.equal(stage2.amount,Math.round(source.IPL*.07)-fee);
 assert.equal(penaltyLines(db,'2026-10').find(x=>x.sourceId===bill.id).base,bill.IPL);
 assert.equal(penaltyLines(db,'2027-01').length,0);
});
test('Charges never move to a new occupant, duplicate a supplemental bill, or leak into a future period',t=>{
 const {db,source,issue,activate}=fixture(t);
 activate({mode:'each'});
 o.savePerson(db,{lot,kind:'Penyewa',name:'Penghuni baru',start:next+'-01',end:next+'-30'},'TR');
 const bill=issue(next);
 assert.ok(!bill.penalties);
 const fee=penaltyLines(db,next)[0];
 const post=()=>o.postSupplement(db,next,source.id,JSON.stringify(fee),fin,'fin');
 const extra=post();
 assert.equal(extra.recipient,source.recipient);
 assert.equal(extra.total,fee.amount);
 assert.throws(post);
 assert.match(invoicePrint(db,extra),/Denda Tahap I/);
 assert.equal(penaltyLines(db,'2026-10').find(x=>x.sourceId===source.id).amount,Math.round(source.IPL*.07));
});
test('Draft must be rebuilt when payment changes penalty. Disputes, approval holds and unapplied funds pause assessment',t=>{
 const {db,source,draft,activate}=fixture(t);
 activate(); draft(next);
 o.pay(db,{invoice:source.id,reference:'test',amount:1000,date:next+'-01'},fin);
 assert.throws(()=>o.postDraft(db,next,[lot],fin,opts),/berubah/);
 assert.equal(penaltyLines(db,next)[0].base,source.IPL-1000);
 db.requests.push({kind:'dispute',invoiceId:source.id});
 assert.deepEqual(penaltyLines(db,next),[]);
 db.requests.pop();
 db.approvals.push({status:'Menunggu',locks:['invoice:'+source.id]});
 assert.deepEqual(penaltyLines(db,next),[]);
 db.approvals.pop();
 db.bankEntries=[{id:'sim',lot,amount:1000,recipient:source.recipient,party:'Pemilik'}];
 assert.equal(bankPending(db).length,1);
 assert.deepEqual(penaltyLines(db,next),[]);
});
test('PPJU is a percentage on electricity alone. It cannot coexist with a flat PJU. Due date uses the invoice month',t=>{
 const {db}=fixture(t);
 const tariff={period:next,electricity:1700,water:7000,ppju:'10',ppn:0};
 assert.throws(()=>o.saveUtilityRate(db,{...tariff,pju:500},gm),/PJU/);
 o.saveUtilityRate(db,tariff,gm);
 o.saveMeter(db,{period:next,date:next+'-01',lot,e0:100,e1:'100,36',w0:0,w1:1},'Teknik');
 const [i]=o.issueMonth(db,next,[lot],fin);
 assert.equal(i.due,next+'-20');
 assert.equal(i.electricity+i.pju,673);
 assert.equal(i.total,i.IPL+7000+673);
 assert.match(invoicePrint(db,i),/PPJU 10%/);
});
test('Finance can close only past periods. Changes are blocked until GM approves a reasoned reopening',t=>{
 const {db,source}=fixture(t);
 const close=p=>closePeriod(db,p,'Pemeriksaan lengkap',fin,'fin');
 assert.throws(()=>close('2026-12'));
 assert.throws(()=>closePeriod(db,period,'Pemeriksaan lengkap','CS','cs'));
 const before=close(period).snapshot;
 assert.equal(before.billed,source.total);
 assert.throws(()=>close(period));
 assert.throws(()=>o.generateDraft(db,period,[lot],fin,{scope:'we'}),/ditutup/);
 assert.throws(()=>o.addCharge(db,{lot,period,qty:1,code:'BRG-001',reference:'test'},fin),/ditutup/);
 assert.throws(()=>o.saveMeter(db,{lot,period},'Engineering'),/ditutup/);
 assert.throws(()=>o.saveCredit(db,{lot,start:'2026-07',end:next},fin),/ditutup/);
 assert.throws(()=>requestCorrection(db,'invoice-void',{id:source.id,reason:'Uji pembatalan'},fin,'fin'),/ditutup/);
 const payment=date=>o.pay(db,{invoice:source.id,amount:100,date,reference:'TEST-1'},fin);
 assert.throws(()=>payment(period+'-15'),/ditutup/);
 const p=payment(next+'-15');
 assert.equal(before.payments,0);
 close(next);
 assert.throws(()=>o.reversePayment(db,p.id,'salah bayar',gm),/ditutup/);
 const request=()=>requestReopen(db,next,'Perbaiki tanggal',fin,'fin');
 request();
 assert.throws(request);
 const decide=(allow,role)=>decideReopen(db,next,allow,'Setelah diperiksa',gm,role);
 assert.throws(()=>decide(true,'fin'));
 decide(false,'master');
 assert.ok(closure(db,next));
 request();decide(true,'master');
 assert.throws(()=>decide(true,'master'));
 assert.ok(!closure(db,next));
 o.reversePayment(db,p.id,'salah bayar',gm);
 assert.equal(source.paid,0);
 assert.equal(close(next).snapshot.payments,0);
});
test('Period close detects incomplete drafts, unassigned transfers, GM corrections and ledger drift',t=>{
 const {db,draft,source}=fixture(t);
 draft(next);
 assert.throws(()=>closePeriod(db,next,'Uji tutup buku',fin,'fin'),/draf/);
 recordDeposits(db,[{date:period+'-11',reference:'QA',amount:45000}],fin,'fin');
 assert.throws(()=>closePeriod(db,period,'Uji tutup buku',fin,'fin'),/transfer/);
 requestCorrection(db,'credit-note',{invoice:source.id,amount:5000,reason:'Uji pengajuan'},fin,'fin');
 assert.match(reviewPeriod(db,period).checks.join(' '),/GM/);
 source.paid=1;
 assert.match(reviewPeriod(db,period).checks.join(' '),/saldo/);
});
test('New financial screens, printing and single-draft posting are Finance/Master only',()=>{
 for(const role of ['cs','fin','eng','hk','master']){
  for(const key of ['finance','bank','collect','reports','fees','closing'])
   assert.equal(canOpen(role,key),['fin','master'].includes(role));
  for(const key of ['post-print','preview-print','receipt'])assert.equal(can(role,key),['fin','master'].includes(role));
 }
});
