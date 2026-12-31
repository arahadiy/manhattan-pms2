import test from 'node:test';
import assert from 'node:assert/strict';
import * as bank from '../bank.mjs';
import {parseDeposits,handleBank,bankPanel} from '../bank-ui.mjs';
import {dateJakarta,addDays} from '../domain.mjs';
import {upgrade,pay,reversePayment} from '../operations.mjs';
import {requestCorrection,decideCorrection} from '../approvals.mjs';
import {closePeriod} from '../periods.mjs';

const fin=['QA Finance','fin'], gm=['QA GM','master'];
const date='2025-03-14';
const make=(id,period='2025-02',lot='Q7A',recipient='QA Pemilik',party='Pemilik')=>({
  id,period,due:period+'-20',total:1000000,paid:0,credited:0,lot,recipient,party
});
const deposit=(reference='Sim-TRX01',amount=2300000)=>({reference,amount,date,description:'Q7A simulasi'});
function setup(){
 const db=upgrade({units:[],items:[],orders:[],requests:[],invoices:[
   make('new'),make('old','2025-01'),make('tenant','2025-01','Q7A','QA Pemilik','Penyewa'),
   make('oldOwner','2025-01','Q7A','QA Mantan'),make('unit','2025-01','Q7B')
 ]});
 const add=(r=deposit())=>bank.recordDeposits(db,[r],...fin)[0];
 const account=bank.debtorKey(db.invoices[0]);
 const preview=(e,args={})=>bank.previewAllocation(db,e.id,{date,account,...args},...fin);
 const post=(e,args={})=>{
   const {signature}=preview(e,args);
   return bank.allocateBank(db,e.id,{date,account,signature,verified:true,...args},...fin);
 };
 return {db,add,account,preview,post};
}

test('Bank CSV handles common delimiters and imports only validated incoming entries atomically',()=>{
 const {db}=setup();
 const rows=parseDeposits('\ufeffID;Tanggal;Jumlah;Keterangan\r\nTRX-07;14/03/2025;Rp 1.000.000;"Nama; unit"\r\n');
 assert.equal(rows[0].description,'Nama; unit');
 assert.throws(()=>parseDeposits('ID,jumlah,keterangan,tanggal,other\n1,2,3,4,5'));
 assert.throws(()=>parseDeposits('id,date,amount,description\na,2025-02-01,3'));
 assert.throws(()=>parseDeposits('id,date,amount,description\na,2025-02-01,3,"x'));
 const duplicate=deposit('TRX 07');
 for(const bad of [duplicate,deposit('',900),deposit('A',-15),deposit('A',0),deposit('A',1.2),
    {...deposit(),date:'2025-02-29'},{...deposit(),date:addDays(dateJakarta(),1)}]){
   assert.throws(()=>bank.recordDeposits(db,[...rows,bad],...fin));
   assert.equal(db.bankEntries?.length||0,0);
 }
 assert.throws(()=>bank.recordDeposits(db,rows,'QA','cs'));
 const [e]=bank.recordDeposits(db,rows,...fin);
 assert.equal(e.amount,1000000);
 assert.equal(e.date,date);
 assert.equal(bank.bankRemaining(db,e),e.amount);
 assert.equal(db.payments.length,0);
 assert.throws(()=>bank.recordDeposits(db,[duplicate],...fin),/digunakan/);
});

test('A single transfer pays the oldest invoices first, preserves excess for the same resident and cannot be repeated',()=>{
 const {db,add,account,post,preview}=setup();
 const e=add(), plan=preview(e);
 assert.deepEqual(plan.lines.map(x=>x.invoice),['old','new']);
 assert.equal(plan.left,300000);
 assert.throws(()=>post(e,{verified:false}),/konfirmasi/);
 assert.throws(()=>bank.allocateBank(db,e.id,{account,date,verified:true,signature:plan.signature},'QA','hk'));
 assert.throws(()=>preview(e,{date:'2025-03-13'}),/sebelum/);
 assert.throws(()=>preview(e,{amount:2400000}),/melebihi/);
 assert.equal(db.payments.length,0);
 post(e);
 assert.equal(bank.bankRemaining(db,e),300000);
 assert.deepEqual(bank.bankPending(db),[e]);
 assert.deepEqual(db.invoices.map(i=>i.paid),[1000000,1000000,0,0,0]);
 assert.equal(new Set(db.payments.map(p=>p.id)).size,2);
 assert.throws(()=>bank.allocateBank(db,e.id,{account,date,verified:true,signature:plan.signature},...fin));
 for(const other of db.invoices.slice(2))assert.throws(()=>post(e,{account:bank.debtorKey(other)}),/sama/);
 assert.throws(()=>bank.cancelDeposit(db,e.id,'Uji saja',...gm),/alokasi/);
 db.invoices.push(make('next','2025-04'));
 assert.throws(()=>post(e),/Tidak ada tagihan/);
 closePeriod(db,'2025-03','Bulan selesai',...fin);
 assert.throws(()=>reversePayment(db,db.payments[0].id,'Alokasi salah',fin[0]),/ditutup/);
 post(e,{date:'2025-04-02'});
 assert.equal(e.date,date);
 assert.equal(db.invoices.at(-1).paid,300000);
 assert.equal(bank.bankPending(db).length,0);
 assert.equal(bank.bankRemaining(db,e),0);
});

test('Reject stale allocation plans, pending GM corrections, duplicate manual payments and inconsistent references',()=>{
 const {db,add,account,preview,post}=setup();
 const e=add();
 const {signature}=preview(e);
 assert.throws(()=>pay(db,{invoice:'unit',date,amount:25,reference:'SIM.TRX01'},fin[0]),/ganda/);
 pay(db,{invoice:'old',date,amount:200000,reference:'TX-XX01'},fin[0]);
 assert.throws(()=>add(deposit('tXxx01')),/digunakan/);
 assert.throws(()=>bank.allocateBank(db,e.id,{date,account,signature,verified:true},...fin),/periksa/i);
 assert.equal(db.payments.length,1);
 const proposal=requestCorrection(db,'credit-note',{invoice:'old',amount:1000,reason:'Revisi contoh'},...fin);
 assert.throws(()=>post(e),/GM/);
 decideCorrection(db,proposal.id,false,'Data sesuai',...gm);
 post(e,{amount:'850000'});
 assert.deepEqual(db.payments.slice(1).map(p=>p.amount),[800000,50000]);
 const p=db.payments.at(-1);
 bank.assertLinkedPayment(db,p);
 assert.throws(()=>bank.assertLinkedPayment(db,{...p,reference:'other'}));
});

test('GM reversal restores only the reversed portion and leaves the original transfer on record',()=>{
 const {db,add,post}=setup();
 const e=add();
 post(e);
 const p=db.payments.at(-1);
 const proposal=requestCorrection(db,'payment-reverse',{id:p.id,reason:'Pembayaran salah'},...fin);
 assert.equal(bank.bankRemaining(db,e),300000);
 decideCorrection(db,proposal.id,true,'Perbaiki alokasi',...gm);
 assert.equal(bank.bankRemaining(db,e),1300000);
 assert.equal(db.invoices[0].paid,0);
 assert.throws(()=>decideCorrection(db,proposal.id,true,'Ulang',...gm));
 post(e);
 assert.equal(bank.bankRemaining(db,e),300000);
 assert.equal(db.invoices[0].paid,1000000);
});

test('Unmatched bank deposits block closing and GM cancellation is audited',()=>{
 const {db,add}=setup();
 const e=add();
 assert.throws(()=>closePeriod(db,'2025-03','Bulan selesai',...fin),/dicocokkan/);
 assert.throws(()=>bank.cancelDeposit(db,e.id,'Mutasi salah',...fin));
 bank.cancelDeposit(db,e.id,'Mutasi salah',...gm);
 assert.equal(bank.bankPending(db).length,0);
 assert.equal(db.audit.at(-1).entity,e.id);
 assert.throws(()=>bank.cancelDeposit(db,e.id,'Mutasi salah',...gm));
 closePeriod(db,'2025-03','Bulan selesai',...fin);
 assert.throws(()=>add(deposit('LATE')),/ditutup/);
});

test('Receipt prints live payment allocations, rejects unauthorized access and cancelled payments',()=>{
 const {db,add,post}=setup();
 const e=add({...deposit(),description:'<test>'});
 const E=s=>String(s).replaceAll('<','&lt;');
 assert.match(bankPanel(db,E,date.slice(0,7)),/&lt;test>/);
 post(e);
 const p=db.payments[0];
 const sheet={};
 const ui={db,role:'fin',E,detail:(name,v)=>name+' '+E(v),dialog:{},showPrint:el=>el.innerHTML};
 globalThis.document={querySelector:()=>sheet};
 try{
   assert.throws(()=>handleBank('receipt',p.id,{...ui,role:'eng'}));
   const html=handleBank('receipt',p.id,ui);
   assert.match(html,/SIMULASI/);
   assert.match(html,/old/);
   assert.match(html,/new/);
   assert.match(html,/300\.000/);
   reversePayment(db,p.id,'Alokasi salah',gm[0]);
   assert.throws(()=>handleBank('receipt',p.id,ui));
   const manual=pay(db,{invoice:'unit',date,amount:3000,reference:'TX-YY01'},fin[0]);
   assert.match(handleBank('receipt',manual.id,ui),/TX-YY01/);
 }finally{delete globalThis.document;}
});

test('Finance can use the manual deposit and allocation dialogs with an explicit confirmation in both steps',async()=>{
 const {db,account}=setup();
 let view;
 const input=()=>'', dialog={querySelector:()=>null};
 const ui={db,dialog,actor:fin[0],role:fin[1],input,select:input,dateField:input,detail:input,E:String,
  finish:m=>m,modal:(title,body,submit)=>{view={title,body,submit};}};
 handleBank('manual','',ui);
 await view.submit(deposit());
 assert.equal(db.bankEntries?.length||0,0);
 assert.match(view.submit(),/transfer tersimpan/);
 handleBank('entry',db.bankEntries[0].id,ui);
 view.submit({date,account});
 assert.match(view.body,/old/);
 assert.match(view.body,/new/);
 assert.throws(()=>view.submit({}),/konfirmasi/);
 assert.equal(db.payments.length,0);
 assert.match(view.submit({verified:'on'}),/2 invoice/);
 assert.equal(db.payments.length,2);
});
