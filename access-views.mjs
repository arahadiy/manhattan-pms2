// Only selected fields reach these grids, search, and detail dialogs.
// The shared demo is a simulation, not a server-enforced data boundary.
import { money } from './domain.mjs';
import { dateLabel,periodLabel,outstanding } from './operations.mjs';
import { accountRows } from './operations-ui.mjs';
const col=(label,value)=>({label,value:typeof value==='string'?r=>r[value]:value});
const cash=(label,key)=>col(label,r=>r[key]==null?'—':money(r[key]));
export function enquiryRows(db) {
 return accountRows(db).map(({id,lot,recipient,party,status,balance,overdue,oldest,invoices})=>({
   id,lot,recipient,party,status,balance,overdue,oldest,
   bills:invoices.filter(i=>outstanding(i)>0).map(i=>({
     id:i.id,period:i.period,due:i.due,balance:outstanding(i),
     type:i.kind==='OT'?'Layanan':i.scope==='ipl'?'IPL/SF':i.scope==='we'?'Air & listrik':'Gabungan'
   }))
 }));
}
export function utilityRows(screens,db,period) {
 // Always request WE alone, including for the utility portion of combined invoices.
 return screens.we.rows(db,period,{scope:'we',months:1}).map(r=>{
   const {lot,reading:m,tariffs:t,electricity,water,fixed,pju,tax,utilityTotal}=r;
   const reading=m&&{e0:m.e0,e1:m.e1,w0:m.w0,w1:m.w1};
   const tariffs=t&&{electricity:t.electricity,water:t.water};
   const status=r.invoices.length?'Terbit':!reading?'Meter belum ada':r.state==='Tinjau SPV'?'Tinjau SPV':
     r.state==='Draf'?'Draf':utilityTotal==null?'Belum siap':'Pratinjau';
   return {id:lot,lot,period,status,reading,tariffs,electricity,water,fixed,pju,tax,utilityTotal,invoices:r.invoices};
 });
}
export function setupReadOnly(screens,periodScreens){
 screens.enquiries={
   columns:[col('No. Unit','lot'),col('Status','status'),col('Nama','recipient'),col('Peran','party'),
     cash('Sisa tagihan','balance'),cash('Lewat jatuh tempo','overdue'),col('Jatuh tempo terawal',r=>dateLabel(r.oldest))],
   toolbar:[['enquiry-detail','Rincian saldo','◉']],rows:enquiryRows
 };
 screens.utilities={
   columns:screens.we.columns.filter(c=>!['Penerima','Akan terbit','No. Draf'].includes(c.label)),
   toolbar:[['utility-detail','Rincian utilitas','◉']],rows:(db,period)=>utilityRows(screens,db,period)
 };
 if(!periodScreens.includes('utilities'))periodScreens.push('utilities');
}
export function readOnlyDetail(screen,r,{modal,detail,E}){
 if(!r)throw Error('Pilih baris terlebih dahulu.');
 const common=detail('Unit',r.lot)+detail('Status',r.status);
 if(screen==='enquiries'){
   const table=r.bills.length?'<div class="wide month-preview"><table class="invoice-lines"><thead><tr><th>Invoice</th><th>Jenis</th><th>Periode</th><th>Jatuh tempo</th><th>Sisa</th><th>Permintaan penghuni</th></tr></thead><tbody>'+
     r.bills.map(i=>'<tr>'+[i.id,i.type,periodLabel(i.period),dateLabel(i.due),money(i.balance)].map(v=>'<td>'+E(v)+'</td>').join('')+
       '<td>'+[['dispute','Keberatan'],['collection','Tindak lanjut']].map(([kind,label])=>
       '<button type="button" data-bill-case="'+E(i.id)+'" data-lot="'+E(r.lot)+'" data-kind="'+kind+'">'+label+'</button>').join(' ')+'</td></tr>').join('')+'</tbody></table></div>':
     '<p class="wide">Tidak ada tagihan terbuka.</p>';
   return modal('Rincian saldo · '+r.lot,common+detail('Nama',r.recipient)+detail('Peran',r.party)+detail('Sisa tagihan',money(r.balance))+
     detail('Lewat jatuh tempo',money(r.overdue))+table+'<p class="wide muted">Verifikasi identitas penanya sebelum menyampaikan saldo. Hubungi Finance untuk pembayaran atau koreksi.</p>');
 }
 if(screen!=='utilities')throw Error('Pilih tampilan yang sesuai.');
 const value=n=>n==null?'—':money(n), m=r.reading;
 const usage=(start,end)=>m?start/100+' → '+end/100+' ('+(end-start)/100+')':'—';
 return modal('Rincian utilitas · '+r.lot,common+detail('Periode',periodLabel(r.period))+detail('No. invoice',r.invoices.join(' · '))+
   detail('Listrik (kWh)',usage(m?.e0,m?.e1))+detail('Tarif/kWh',value(r.tariffs?.electricity))+
   detail('Air (m³)',usage(m?.w0,m?.w1))+detail('Tarif/m³',value(r.tariffs?.water))+
   [['Listrik','electricity'],['Air','water'],['Beban tetap','fixed'],['PJU','pju'],['PPN','tax'],['Total utilitas','utilityTotal']].map(([name,key])=>detail(name,value(r[key]))).join('')+
   '<p class="wide muted">Hanya komponen air dan listrik. Untuk tagihan gabungan, total ini hanya mencakup utilitas unit.</p>');
}
