import {dateJakarta,money} from './domain.mjs';
import {dateLabel,periodLabel,normalizeCode} from './operations.mjs';
import {parseCSV} from './operations-ui.mjs';
import {
  allocateBank,assertLinkedPayment,availableAccounts,bankBalances,bankRemaining,
  cancelDeposit,debtorKey,previewAllocation,previewDeposits,recordDeposits
} from './bank.mjs';

const button=(E,action,id,label,primary=false)=>'<button type="button" class="button'+(primary?' primary':'')+'" data-bank="'+action+'" data-bank-id="'+E(id)+'">'+E(label)+'</button>';
const table=(head,rows)=>'<div class="wide month-preview"><table class="invoice-lines"><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>';
const price=n=>'<td class="amount">'+money(n)+'</td>';
const fmtAccount=row=>[row.lot,row.recipient,row.party||'Pemilik'].join(' · ');
const numberAttrs='data-money inputmode="numeric" placeholder="Rp 0"';
const summary=(ui,e)=>ui.detail('ID transfer',e.reference)+ui.detail('Uang masuk',money(e.amount))+
  ui.detail('Tanggal masuk',dateLabel(e.date))+ui.detail('Keterangan',e.description);
const sum=rows=>rows.reduce((n,r)=>n+r.amount,0);

function entryTable(rows,balances,E){
  return table(['Transfer masuk','Jumlah','Belum dialokasikan','Tindakan'],rows.map(e=>{
    const available=balances.get(e.id);
    const label=e.voided?'Dibatalkan':available?(e.lot?'Pakai saldo':'Cocokkan'):'Rincian';
    return '<tr><td><strong>'+E(e.reference)+'</strong> · '+dateLabel(e.date)+'<br>'+
      E(e.lot?fmtAccount(e):e.description||'Belum dicocokkan')+'</td>'+price(e.amount)+
      (e.voided?'<td>—</td>':price(available))+'<td>'+button(E,'entry',e.id,label,available>0)+'</td></tr>';
  }).join(''));
}

export function bankPanel(db,E,period){
  const balances=bankBalances(db), all=(db.bankEntries||[]);
  const pending=all.filter(e=>balances.get(e.id)>0).sort((a,b)=>Number(!!a.lot)-Number(!!b.lot)||a.date.localeCompare(b.date));
  const open=pending.filter(e=>!e.lot), left=pending.reduce((n,e)=>n+(e.lot?balances.get(e.id):0),0);
  const incoming=all.filter(e=>!e.voided&&e.date.startsWith(period+'-'));
  return '<section class="panel bank-panel"><div class="panel-title"><div><h1>Rekonsiliasi bank</h1>'+
    '<p>Catat transfer masuk, cocokkan dengan pemilik atau penyewa, lalu periksa pembagian ke invoice.</p></div></div>'+
    '<div class="desk"><div class="toolbar">'+button(E,'import','','Impor mutasi CSV',true)+' '+button(E,'manual','','Catat satu transfer')+' '+
    button(E,'history','','Cari mutasi & cetak kuitansi')+'</div>'+
    '<p class="muted">Gunakan mutasi fiktif. Jangan impor ulang pembayaran yang sudah dicatat manual.</p></div>'+
    '<div class="stats-grid"><div class="stat">Masuk · '+E(periodLabel(period))+'<strong>'+money(sum(incoming))+'</strong></div>'+
    '<div class="stat">Belum dicocokkan · '+open.length+'<strong>'+money(sum(open))+'</strong></div>'+
    '<div class="stat">Saldo penghuni tersisa<strong>'+money(left)+'</strong></div></div>'+
    '<div class="desk"><h2>Perlu ditindaklanjuti · semua periode</h2>'+
    (pending.length?entryTable(pending.slice(0,10),balances,E):'<p>Tidak ada transfer atau saldo yang perlu ditindaklanjuti.</p>')+
    (pending.length>10?button(E,'pending','','Lihat semua ('+pending.length+')'):'')+'</div></section>';
}

export function parseDeposits(text){
  const [head,...data]=parseCSV(text);
  const aliases={id:'reference',reference:'reference',referensi:'reference',tanggal:'date',date:'date',
    amount:'amount',jumlah:'amount',nominal:'amount',description:'description',keterangan:'description'};
  const keys=(head||[]).map(c=>aliases[c.trim().toLowerCase()]);
  if(keys.length!==4||!['reference','date','amount','description'].every(k=>keys.includes(k)))throw Error('Gunakan kolom ID, Tanggal, Jumlah dan Keterangan.');
  return data.map((row,n)=>{
    if(row.length!==4)throw Error('Periksa jumlah kolom pada transaksi '+(n+1)+'.');
    return Object.fromEntries(keys.map((k,i)=>[k,row[i]]));
  });
}
function template(){
  const url=URL.createObjectURL(new Blob(['\ufeffID,Tanggal,Jumlah,Keterangan\r\n'],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='mutasi-masuk-manhattan.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function importForm(ui,manual){
  const {db,role,actor,E,modal,field,input,dateField,dialog,finish}=ui;
  const body=manual?input('reference','ID transaksi dari bank','',{required:true})+dateField('date','Tanggal masuk',dateJakarta())+
    input('amount','Jumlah transfer','',{required:true,attrs:numberAttrs})+input('description','Keterangan'):
    '<div class="notice wide"><button type="button" id="bank-template">Unduh format CSV</button>'+
    '<p>ID, Tanggal, Jumlah, Keterangan</p><p>Hanya transfer masuk. Isi tanggal dd/mm/yyyy dan Rupiah bulat tanpa desimal. Maksimal 500 baris dan 500 KB. Gunakan data fiktif.</p></div>'+
    field('csv','Pilih CSV','<input name="csv" type="file" accept=".csv,text/csv" required>',true,true);
  modal(manual?'Catat transfer masuk':'Impor mutasi',body,async(v,form)=>{
    let rows=[v];
    if(!manual){
      const csv=form.get('csv');
      if(!csv?.size||csv.size>500000)throw Error('Pilih CSV maksimal 500 KB.');
      rows=parseDeposits(await csv.text());
    }
    const batch=previewDeposits(db,rows,actor,role);
    const list=table(['ID','Tanggal','Keterangan','Jumlah'],batch.map(e=>'<tr><td>'+E(e.reference)+'</td><td>'+dateLabel(e.date)+'</td><td>'+E(e.description)+'</td>'+price(e.amount)+'</tr>').join(''));
    modal('Periksa '+batch.length+' transfer masuk',ui.detail('Total',money(sum(batch)))+
      '<p class="notice wide">Saldo invoice belum berubah. Cocokkan setiap mutasi setelah disimpan.</p>'+list,()=>{
      recordDeposits(db,batch,actor,role);
      return finish(batch.length+' transfer tersimpan. Pilih Cocokkan untuk mengalokasikan pembayaran.');
    },'Simpan mutasi');
  },'Periksa transfer');
  if(!manual)dialog.querySelector('#bank-template').onclick=template;
}

function history(ui,pendingOnly){
  const {db,dialog,modal,E,input}=ui;
  const balances=bankBalances(db);
  const entries=[...(db.bankEntries||[])].reverse().filter(e=>!pendingOnly||balances.get(e.id)>0);
  modal(pendingOnly?'Dana belum dialokasikan':'Riwayat mutasi bank',
    input('lookup','Cari ID, tanggal, unit, nama atau keterangan','',{type:'search',wide:true})+'<div class="wide" id="bank-results"></div>');
  const target=dialog.querySelector('#bank-results');
  const search=dialog.querySelector('[name=lookup]');
  let page=0;
  function update(){
    const query=normalizeCode(search.value);
    const matches=entries.filter(e=>[e.id,e.reference,e.date,dateLabel(e.date),e.description,e.lot,e.recipient].some(v=>v&&normalizeCode(v).includes(query)));
    const start=page*15;
    target.innerHTML=matches.length?entryTable(matches.slice(start,start+15),balances,E)+'<div class="toolbar">'+
      '<button type="button" id="bank-prev" '+(!page?'disabled':'')+'>Sebelumnya</button> '+
      (start+1)+'–'+Math.min(start+15,matches.length)+' dari '+matches.length+
      ' <button type="button" id="bank-next" '+(start+15>=matches.length?'disabled':'')+'>Berikutnya</button></div>':'Tidak ada mutasi yang cocok.';
    if(!matches.length)return;
    target.querySelector('#bank-prev').onclick=()=>{page--;update();};
    target.querySelector('#bank-next').onclick=()=>{page++;update();};
    for(const b of target.querySelectorAll('[data-bank]'))b.onclick=()=>handleBank('entry',b.dataset.bankId,ui);
  }
  search.oninput=()=>{page=0;update();};
  update();
}

function entryForm(ui,e){
  const {db,E,role,actor,modal,dialog,textarea,finish}=ui;
  const payments=db.payments.filter(p=>p.bankId===e.id);
  const balance=bankRemaining(db,e);
  const prior=payments.length?table(['Pembayaran','Invoice','Tgl. alokasi','Jumlah'],payments.map(p=>'<tr><td>'+E(p.id)+(p.voided?' · dibatalkan':'')+
    '</td><td>'+E(p.invoice)+'</td><td>'+dateLabel(p.date)+'</td>'+price(p.amount)+'</tr>').join('')):'';
  const print=payments.some(p=>!p.voided);
  const cancel=role==='master'&&!e.voided&&!print;
  const actions=(print?'<button id="bank-print" type="button">Cetak kuitansi transfer</button>':'')+
    (cancel?'<button id="bank-cancel" type="button" class="danger">Batalkan mutasi</button>':'');
  const body=summary(ui,e)+(e.lot?ui.detail('Penanggung tagihan',fmtAccount(e)):'')+
    (e.voided?ui.detail('Alasan pembatalan',e.voided.reason):ui.detail('Dana tersedia',money(balance)))+
    prior+'<div class="wide">'+actions+'</div>';
  if(balance>0)allocationForm(ui,e,body);
  else modal('Mutasi '+e.id,body);
  if(print)dialog.querySelector('#bank-print').onclick=()=>printReceipt(ui,e,payments.filter(p=>!p.voided));
  if(cancel)dialog.querySelector('#bank-cancel').onclick=()=>modal('Batalkan mutasi · '+e.id,summary(ui,e)+
    textarea('reason','Alasan GM','',true),v=>{
    cancelDeposit(db,e.id,v.reason,actor,role);
    return finish('Mutasi '+e.reference+' dibatalkan. Riwayat disimpan.');
  },'Batalkan mutasi');
}

function allocationForm(ui,e,body){
  const {db,E,actor,role,dialog,modal,input,select,dateField,finish}=ui;
  const accounts=availableAccounts(db,e);
  const accountName=a=>fmtAccount(a)+' · '+money(a.balance);
  const choices=accounts.map(a=>[a.id,accountName(a)]);
  const text=normalizeCode(e.description);
  // Suggest exact reference, unit, name or VA matches, never auto-post by amount.
  const suggestions=new Set();
  if(text){
    for(const va of db.accountVAs||[])if(va.banks.some(b=>b.number&&text.includes(normalizeCode(b.number))))suggestions.add(va.id);
    for(const a of accounts)if((normalizeCode(a.recipient).length>=5&&text.includes(normalizeCode(a.recipient)))||
      e.description.toUpperCase().split(/[^A-Z0-9'-]+/).includes(a.lot.toUpperCase()))suggestions.add(a.id);
    for(const i of db.invoices)if(!i.voided&&text.includes(normalizeCode(i.id)))suggestions.add(debtorKey(i));
  }
  const ranked=choices.filter(([id])=>suggestions.has(id)).concat(choices.filter(([id])=>!suggestions.has(id)));
  const suggestion=!e.lot&&suggestions.size===1?choices.find(([id])=>suggestions.has(id)):null;
  if(!accounts.length)return modal('Saldo transfer · '+e.id,body+'<p class="wide notice">Belum ada invoice terbuka yang sesuai sampai hari ini. Dana tetap tersimpan.</p>');
  const hint=suggestion?'<p class="wide notice">Kemungkinan cocok dengan <b>'+E(suggestion[1])+'</b>. Periksa kembali identitas dan jumlah.</p>':'';
  const defaultDate=e.lot?dateJakarta():dateLabel(e.date);
  modal('Cocokkan transfer · '+e.id,body+hint+
    (e.lot?'':input('search','Cari unit atau nama','',{type:'search',wide:true}))+
    '<div class="wide">'+select('account','Unit dan penanggung tagihan',[['','Pilih…'],...ranked],e.lot?accounts[0].id:'')+'</div>'+
    dateField('date','Tanggal alokasi',defaultDate)+
    input('amount','Batas alokasi (opsional)','',{attrs:'data-money inputmode="numeric" placeholder="Seluruh dana tersedia"'})+
    '<p class="notice wide">Invoice tertua dibayar dulu. Kelebihan menjadi saldo untuk pihak yang sama. Jika pembayaran mendahului periode tagihan, pilih tanggal alokasi sesudahnya.</p>',v=>{
      const plan=previewAllocation(db,e.id,v,actor,role);
      const rows=table(['Invoice','Jatuh tempo','Sisa awal','Alokasi','Sisa akhir'],plan.lines.map(l=>
        '<tr><td>'+E(l.invoice)+'</td><td>'+dateLabel(l.due)+'</td>'+price(l.balance)+price(l.amount)+price(l.balance-l.amount)+'</tr>').join(''));
      modal('Periksa pembagian pembayaran',summary(ui,e)+ui.detail('Penanggung tagihan',fmtAccount(plan))+
        ui.detail('Tanggal alokasi',dateLabel(plan.date))+rows+ui.detail('Total dialokasikan',money(plan.total))+
        ui.detail('Saldo transfer tersisa',money(plan.left))+
        '<label class="wide check-option"><input name="verified" type="checkbox" required> Saya sudah memeriksa transfer, unit, nama dan pembagian pembayaran.</label>',confirm=>{
        const result=allocateBank(db,e.id,{...v,signature:plan.signature,verified:confirm.verified==='on'},actor,role);
        return finish('Pembayaran '+money(result.total)+' untuk '+result.lines.length+' invoice tersimpan. Sisa dana '+money(result.left)+'.');
      },'Simpan pembayaran');
    },'Periksa pembagian');
  const search=dialog.querySelector('[name=search]');
  if(search)search.oninput=()=>{
    const account=dialog.querySelector('[name=account]');
    const hits=ranked.filter(([,label])=>normalizeCode(label).includes(normalizeCode(search.value)));
    account.innerHTML='<option value="">'+(hits.length?'Pilih…':'Tidak ada kecocokan')+'</option>'+
      hits.map(([id,label])=>'<option value="'+E(id)+'">'+E(label)+'</option>').join('');
  };
}

function printReceipt(ui,entry,payments){
  const {db,E,detail,dialog,showPrint}=ui;
  if(!payments.length||payments.some(p=>p.voided))throw Error('Pilih pembayaran aktif.');
  for(const p of payments)assertLinkedPayment(db,p);
  const first=payments[0], sheet=document.querySelector('#print-sheet');
  const lines=table(['Pembayaran','Invoice','Tanggal','Jumlah'],payments.map(p=>'<tr><td>'+E(p.id)+'</td><td>'+E(p.invoice)+'</td><td>'+dateLabel(p.date)+'</td>'+price(p.amount)+'</tr>').join(''));
  sheet.innerHTML='<header><h1>Manhattan Condominium Medan</h1><p>KUITANSI PEMBAYARAN · SIMULASI</p></header><h2>'+
    E(entry?.id||first.id)+'</h2><div class="form-grid">'+detail('Unit',first.lot)+detail('Penanggung tagihan',first.recipient)+
    detail('Referensi',first.reference)+detail('Tanggal masuk',dateLabel(entry?.date||first.date))+
    (entry?detail('Transfer masuk',money(entry.amount))+detail('Sisa dana',money(bankRemaining(db,entry))):'')+
    lines+detail('Total pembayaran aktif',money(sum(payments)))+detail('Dicetak',dateJakarta())+'</div>'+
    '<p>Dokumen demo. Tidak berlaku sebagai bukti transaksi asli.</p>';
  if(dialog.open)dialog.close();
  return showPrint(sheet);
}

export function handleBank(action,id,ui){
  const {db,role}=ui;
  if(!['fin','master'].includes(role))throw Error('Hanya Finance atau Master dapat mengakses mutasi.');
  if(action==='manual'||action==='import')return importForm(ui,action==='manual');
  if(action==='history'||action==='pending')return history(ui,action==='pending');
  if(action==='entry'){
    const e=(db.bankEntries||[]).find(x=>x.id===id);
    if(!e)throw Error('Pilih transfer.');
    return entryForm(ui,e);
  }
  if(action==='receipt'){
    const p=db.payments.find(x=>x.id===id&&!x.voided);
    if(!p)throw Error('Pilih pembayaran aktif.');
    if(p.bankId){
      const e=(db.bankEntries||[]).find(x=>x.id===p.bankId);
      if(!e||e.voided)throw Error('Mutasi terkait tidak aktif.');
      return printReceipt(ui,e,db.payments.filter(x=>x.bankId===p.bankId&&!x.voided));
    }
    return printReceipt(ui,null,[p]);
  }
  throw Error('Tindakan mutasi tidak tersedia.');
}
