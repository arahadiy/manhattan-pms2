import {can} from './permissions.mjs';
import {isBonItem,isParking,invoicePeriod} from './cycle.mjs';
import {invoiceNumber} from './invoice-print.mjs';
import {requestCorrection,decideCorrection} from './approvals.mjs';
import {billLabel,scopeLabel,draftRows,monthDetails,reviewHandover} from './batch-ui.mjs';
import * as d from './domain.mjs';
import * as o from './operations.mjs';
import {handoverDialog,documentFields,accessFields} from './handover.mjs';
import { leaseMonths, saveResident, endResident, saveLot, saveUnitEdit, profileLabels } from './tenancy.mjs';

const value = key => row=>row[key];
const col = (label,key) => ({label,value:typeof key==='function'?key:value(key)});
const monthCol = (label,key) => {
  const raw=typeof key==='function'?key:value(key);
  return {label,value:row=>o.periodLabel(raw(row)),csv:row=>raw(row)??''};
};
const money=value=>value==null?'':d.money(value);
// Rupiah on screen, plain number in the CSV.
const cash=(label,key)=>{
  const number=typeof key==='function'?key:value(key);
  return {label,value:row=>money(number(row)),csv:row=>number(row)??''};
};
const reversal=[col('Alasan',r=>r.voided?.reason),col('Dibatalkan Oleh',r=>r.voided?.actor),col('Waktu Batal',r=>d.dateTimeLabel(r.voided?.at))];
const recordStatus=r=>r.voided?'Dibatalkan':'Tercatat';
const photoCount=r=>(r.photos||[]).filter(Boolean).length;
const unitStatus=u=>u.str?'Sudah STR':u.name?'Terjual · belum STR':u.status||'Belum siap';
const familyNames=p=>[...(p.household||[]),...(p.members||[]).map(m=>m.name)].join(', ');
const personCols=[col('ID','id'),col('No. Unit','lot'),col('Nama','name'),col('Peran','kind'),col('HP','phone'),
  col('Email','email'),col('Mulai',r=>o.dateLabel(r.start)),col('Masa sewa (bulan)',leaseMonths),
  col('Akhir kontrak',r=>o.dateLabel(r.end)),col('Tanggal keluar',r=>o.dateLabel(r.endedAt)),
  col('Keluarga',familyNames)];
const documentCols=['ppjb','ajb'].flatMap(key=>[col(key.toUpperCase(),r=>o.statusLabel(r[key+'Checked'])),
  col('Tanggal '+key.toUpperCase(),r=>o.dateLabel(r[key+'Date']))]);
const profileCols=[col('Tanggal lahir',r=>o.dateLabel(r.dob)),col('Jenis kelamin','sex'),col('Agama','religion'),
  col('Alamat','address'),col('KTP (fiktif)','citizenId'),col('NPWP (fiktif)','taxId'),
  col('ID Provider','providerId'),col('Sidik jari',r=>o.statusLabel(r.fingerprint)),col('Wajah',r=>o.statusLabel(r.face))];
const ownershipActions=[['person-edit','Ubah Profil','✎'],['member-add','Tambah Anggota','＋'],['person-details','Lihat Profil / Keluarga','◉'],['person-end','Terminate Lot','✓']];
// Keep the original recipient on historical invoices, even after a sale or tenant change.
export function accountRows(db,asOf=db.practice?.normal?.day||db.practice?.building?.day||d.dateKey(d.dateJakarta())) {
  const map=new Map(), banks=new Map((db.accountVAs||[]).map(v=>[v.id,v.banks]));
  function account(lot,recipient,party='Pemilik'){
    const id=JSON.stringify([lot,recipient,party]);
    if(!map.has(id)) map.set(id,{id,lot,recipient,party,invoices:[],balance:0,total:0,paid:0,credited:0,overdue:0,
      vas:banks.get(id)||[]});
    return map.get(id);
  }
  for(const u of db.units) if(u.name) account(u.lot,u.name);
  for(const p of db.people) if(p.kind==='Penyewa'&&o.activePerson(p,asOf)) account(p.lot,p.name,p.kind);
  for(const i of db.invoices) {
    if(i.voided) continue;
    const a=account(i.lot,i.recipient,i.party||'Pemilik'), due=o.outstanding(i);
    a.invoices.push(i);
    a.total+=i.total; a.paid+=i.paid||0; a.credited+=i.credited||0; a.balance+=due;
    if(due>0&&i.due<asOf) a.overdue+=due;
    if(due>0&&(!a.oldest||i.due<a.oldest)) a.oldest=i.due;
  }
  for(const a of map.values()){
    a.status=a.overdue>0?'Menunggak':a.balance>0?'Belum lunas':a.invoices.length?'Lunas':'Belum ditagih';
    a.invoices.sort((x,y)=>x.period.localeCompare(y.period)||x.id.localeCompare(y.id));
  }
  return [...map.values()].sort((a,b)=>b.overdue-a.overdue||b.balance-a.balance||a.lot.localeCompare(b.lot,'en',{numeric:true}));
}
const batchActions=[['view-month','View','◉'],['issue-month','Generate','＋'],['undo-month','Undo Generate','↶'],['post-month','Post','✓'],['post-print','Terbitkan & cetak','▧'],['verify-str','Rekonsiliasi STR','✓']];
const meterCol=(title,key,prev)=>col(title,r=>r.reading?(r.reading[key]-(prev?r.reading[prev]:0))/100:'');
function billingRows(db,period,batch={scope:'all',months:1}){
  const byLot=o.billingByLot(db);
  const activeLots=new Set(o.chargeRows(db,period).map(x=>x.lot));
  for(const rows of [db.meters,db.invoices,db.drafts||[]])for(const x of rows){
    if(x.period===period&&(rows!==db.drafts||!x.postedAt&&!x.voided))activeLots.add(x.lot);
  }
  return db.units.filter(u=>u.name||activeLots.has(u.lot)).map(u=>{
    const ledger=byLot.get(u.lot);
    const preview=o.billingPreview(ledger,u.lot,period,batch);
    const active=o.activeInvoices(ledger,u.lot,period);
    const issued=active.find(i=>o.coversComponent(i,'ipl'));
    const we=active.find(i=>o.coversComponent(i,'we'));
    const m=ledger.meters.find(r=>r.period===period);
    const rate=issued?(issued.rates||{}):o.rateFor(ledger,u.lot,period);
    // An issued utility invoice keeps the original tariffs, even when the catalogue later changes.
    const reading=we?we.reading:preview.reading||m;
    const tariffs=we?we.tariffs:preview.tariffs||o.utilityRateFor(db,period);
    return {...preview,id:u.lot,months:batch.months??1,type:u.type,area:issued?.area??u.area,rate,reading,tariffs,
      utilityTotal:preview.electricity==null?null:preview.electricity+preview.water+preview.tax+(preview.fixed||0)+(preview.pju||0)};
  });
}
export const operationsScreens = {
  approvals:{
    columns:[col('Status','status'),col('No. Pengajuan','id'),col('No. Unit','lot'),col('Tindakan','label'),cash('Nilai','amount'),
      col('Dokumen','target'),col('Alasan Finance','reason'),col('Pengaju','actor'),col('Waktu pengajuan',r=>d.dateTimeLabel(r.at)),
      col('Rincian','detail'),col('Diperiksa oleh','decidedBy'),col('Waktu keputusan',r=>d.dateTimeLabel(r.decidedAt)),col('Catatan GM','comment')],
    toolbar:[['approval-view','Lihat Pengajuan','◉'],['approval-approve','Setujui','✓'],['approval-reject','Tolak','×']],
    rows:db=>[...(db.approvals||[])].reverse().sort((a,b)=>Number(b.status==='Menunggu')-Number(a.status==='Menunggu'))
  },
  'lot-type': {columns:[col('Tipe','type'),col('Luas net (m²)','area'),col('Luas gross (m²)','gross'),
    cash('IPL/m²',r=>r.ipl),cash('SF/m²',r=>r.sf),col('Unit','count')],
    toolbar:[['type-add','Tambah Tipe','＋'],['type-edit','Ubah Tipe','✎'],['type-archive','Arsipkan Tipe','×']],rows:o.lotTypeRows},
  'lot-master': {columns:[col('No. Unit','lot'),col('Tower','tower'),col('Lantai','floor'),col('Tipe','type'),
    col('Luas net (m²)','area'),col('Luas gross (m²)','gross'),cash('IPL/m²',r=>r.rate.ipl),cash('SF/m²',r=>r.rate.sf),
    col('NOP','nop'),col('Pemilik','name'),col('Status',unitStatus),...documentCols,col('Sertifikat',u=>o.statusLabel(u.certificate))],
    toolbar:[['unit-edit','Ubah Unit','✎'],['owner-add','Input Owner','＋'],['owner-handover','Buka STR','✓'],['import-csv','Impor CSV','↑'],['template-csv','Template CSV','↓']],
    rows:(db,period)=>db.units.map(u=>({...u,rate:o.rateFor(db,u.lot,period)}))},
  active:{columns:[...personCols,...profileCols],toolbar:[['owner-add','Input Owner','＋'],['person-add','Tambah Penghuni','＋'],...ownershipActions,
    ['owner-handover','Buka STR','✓'],['import-csv','Impor CSV','↑'],['template-csv','Template CSV','↓']],
    rows:db=>db.people.filter(p=>o.activePerson(p))},
  inactive:{columns:[...personCols,col('Alasan','endReason'),col('Petugas','endedBy'),...profileCols],toolbar:[['person-details','Lihat Profil / Keluarga','◉']],rows:db=>db.people.filter(p=>p.inactive||p.end&&p.end<d.dateKey(d.dateJakarta()))},
  owners:{columns:[col('ID','id'),col('No. Unit','lot'),col('Nama Pemilik Lama','name'),col('Nama Pemilik Baru','nextOwner'),col('Tanggal Ganti',r=>o.dateLabel(r.end)),col('Alasan','reason'),col('Petugas','actor')],toolbar:[],rows:db=>db.ownership},
  renters:{columns:[...personCols,col('Status',r=>o.activePerson(r)?'Aktif':r.inactive?'Berakhir':r.end<d.dateKey(d.dateJakarta())?'Kedaluwarsa':'Terjadwal'),...profileCols],
    toolbar:[['renter-add','Input Penyewa','＋'],...ownershipActions],rows:db=>db.people.filter(p=>p.kind==='Penyewa')},
  'unit-rates':{columns:[col('No. Unit','lot'),col('Tower','tower'),col('Tipe','type'),col('Luas net (m²)','area'),
    cash('Tarif IPL/m²',r=>r.rate.ipl),cash('Tarif SF/m²',r=>r.rate.sf),
    cash('IPL normal/bulan',r=>Math.round(Math.round(r.area*100)*r.rate.ipl/100))],
    toolbar:[['rate-save','Ubah Tarif Unit','✎'],['rates-all','Atur Tarif Semua Unit','＋']],
    rows:(db,period)=>db.units.filter(u=>u.tower).map(u=>({...u,rate:o.rateFor(db,u.lot,period)}))},
  'hk-contracts':{columns:[col('Kontrak','id'),col('No. Unit','lot'),col('Paket','packageName'),col('Periode Paket','group'),
    col('Kuota',r=>r.quota+' kali'),cash('Tarif Paket',r=>r.rate),col('Mulai',r=>o.dateLabel(r.start)),
    col('Akhir',r=>o.dateLabel(r.end)),
    col('Status',r=>r.voided?'Dibatalkan':r.end<d.dateKey(d.dateJakarta())?'Berakhir':'Aktif'),col('Petugas','actor'),col('Alasan perubahan',r=>r.voided?.reason||r.reason),
    col('Akhir semula',r=>o.dateLabel(r.originalEnd)),col('Diubah oleh',r=>r.voided?.actor||r.endedBy),col('Waktu perubahan',r=>d.dateTimeLabel(r.voided?.at||r.endedAt))],
    toolbar:[['contract-add','Tambah Kontrak','＋'],['contract-end','Akhiri Lebih Awal','✓'],['contract-void','Batalkan Kontrak','×']],rows:db=>db.contracts},
  'utility-rates':{columns:[monthCol('Berlaku Mulai','period'),cash('Listrik / kWh','electricity'),cash('Air / m³','water'),
    cash('Beban tetap','fixed'),cash('PJU','pju'),col('PPJU (%)',r=>r.ppju||0),col('PPN listrik & air (%)',r=>String(r.ppn||0).replace('.',',')),col('Status','state'),col('Petugas','actor'),col('Alasan arsip',r=>r.voided?.reason)],
    toolbar:[['utility-save','Atur Tarif Utilitas','＋'],['utility-archive','Arsipkan','×']],
    rows:db=>{
      const now=o.currentPeriod(), active=o.utilityRateFor(db,now);
      return [...db.utilityRates].sort((a,b)=>b.period.localeCompare(a.period))
        .map(r=>({...r,state:r.voided?'Diarsipkan':r.id===active?.id?'Berlaku sekarang':r.period>now?'Terjadwal':'Riwayat'}));
    }},
  invite:{toolbar:[['add-invite','Catat Undangan','＋'],['edit-invite','Ubah Undangan','✎']]},
  str:{toolbar:[['add-handover','Buka STR per unit','◉'],['check-handover','Isi Checklist','✓']]},
  invite3:{toolbar:[['edit-invite','Ubah Undangan','✎']],three:true},
  checklist:{toolbar:[['check-handover','Isi Checklist','✓']]},
  'handover-report':{toolbar:[]},
  'handover-list':{toolbar:[]},
  meters:{columns:[col('No. Unit','lot'),monthCol('Periode','period'),col('Tgl Baca',x=>o.dateLabel(x.date)),col('Listrik Awal',r=>r.e0/100),col('Listrik Akhir',r=>r.e1/100),col('Air Awal',r=>r.w0/100),col('Air Akhir',r=>r.w1/100),col('Status',r=>r.flags.length&&!r.confirmed?'Tinjau SPV':'Siap'),col('Catatan',r=>r.flags.join(' · ')),
    col('Foto',r=>photoCount(r)?photoCount(r)+' foto':''),col('Dicatat Oleh','actor'),col('Ditinjau Oleh','confirmedBy')],
    toolbar:[['meter-add','Tambah Meter','＋'],['meter-edit','Koreksi','✎'],['meter-confirm','Konfirmasi Flag','✓'],['meter-photos','Lihat Foto','◉'],['import-csv','Impor CSV','↑'],['template-csv','Template CSV','↓']],
    rows:(db,period)=>db.meters.filter(r=>r.period===period)},
  drafts:{columns:[col('No. Unit','lot'),col('Status','status'),col('No. Draf awal','id'),col('Jenis','label'),
    monthCol('Mulai','period'),col('Jumlah bulan','months'),cash('Nilai saat Generate','amount'),col('Dibuat','created'),col('Petugas','actor')],
    toolbar:[['open-draft','Buka Draf','◉']],rows:draftRows},
  ipl:{columns:[col('No. Unit','lot'),col('Status','status'),col('Penerima','recipient'),cash('Akan terbit','issueTotal'),monthCol('Mulai','period'),col('Jumlah bulan','months'),col('No. Draf','draftId'),
    cash('IPL','IPL'),cash('SF','SF'),cash('Kredit IPL','credit'),cash('Kredit SF',r=>r.sfCredit||0),cash('Listrik','electricity'),cash('Air','water'),cash('Beban tetap','fixed'),
    cash('PJU','pju'),cash('PPN','tax'),cash('Denda',r=>r.penalty||0),cash('Layanan (OT)','services'),cash('Total','total'),cash('Sudah Terbit','issuedTotal'),
    col('No. Invoice',r=>r.invoices.join(' · ')),col('Catatan','note'),col('Tipe','type'),col('Luas m²','area'),
    cash('Tarif IPL/m²',r=>r.rate.ipl),cash('Tarif SF/m²',r=>r.rate.sf)],
    toolbar:[...batchActions,['service-add','Catat Layanan','＋'],['break-save','IPL Break','✎'],['credit-save','Prabayar IPL/SF','＋']],
    rows:billingRows},
  charges:{columns:[col('No. Unit','lot'),col('Status','status'),col('Sumber','source'),col('Referensi','reference'),col('Layanan','label'),
    col('Jumlah',r=>r.qty+' '+(r.quantityUnit||'kali')),cash('Harga','rate'),cash('Total','total'),col('No. Invoice','invoice'),...reversal],
    toolbar:[['service-add','Catat Layanan','＋'],['charge-void','Batalkan Layanan','×']],rows:(db,period)=>o.chargeRows(db,period)},
  credits:{columns:[col('No. Unit','lot'),col('Status',recordStatus),col('Komponen',r=>(r.component||'ipl').toUpperCase()),col('No. Prabayar','id'),col('Referensi','reference'),monthCol('Periode Awal','start'),monthCol('Periode Akhir','end'),
    cash('Jumlah','amount'),cash('Sisa Kredit',r=>r.voided?0:r.balance),...reversal],
    toolbar:[['credit-save','Prabayar IPL/SF','＋'],['credit-void','Batalkan Prabayar','×']],rows:db=>db.credits},
  payments:{columns:[col('No. Unit',(r)=>r.lot),col('Status',recordStatus),col('No. Pembayaran','id'),col('No. Invoice','invoice'),col('Penerima','recipient'),col('Tgl Bayar',r=>o.dateLabel(r.date)),
    cash('Jumlah','amount'),col('Referensi','reference'),col('Petugas','actor'),...reversal],
    toolbar:[['receipt','Cetak kuitansi','▧'],['payment-reverse','Batalkan Pembayaran','×']],
    rows:db=>{
      const byId=new Map(db.invoices.map(i=>[i.id,i]));
      return db.payments.map(p=>{const inv=byId.get(p.invoice);return {...p,lot:inv?.lot,recipient:inv?.recipient};}).reverse();
    }},
  'credit-notes':{columns:[col('No. Unit','lot'),col('Status',recordStatus),col('No. Nota Kredit','id'),col('No. Invoice','invoice'),col('Penerima','recipient'),col('Tanggal',r=>o.dateLabel(r.date)),
    cash('Jumlah','amount'),col('Alasan Koreksi','reason'),col('Petugas','actor'),col('Alasan Batal',r=>r.voided?.reason),col('Dibatalkan Oleh',r=>r.voided?.actor)],
    toolbar:[['credit-note-void','Batalkan Nota Kredit','×']],rows:db=>[...db.creditNotes].reverse()},
  we:{columns:[col('No. Unit','lot'),col('Status','status'),col('Penerima','recipient'),cash('Total utilitas','utilityTotal'),cash('Akan terbit','issueTotal'),col('No. Draf','draftId'),
    meterCol('Listrik awal','e0'),meterCol('Listrik akhir','e1'),meterCol('Pakai kWh','e1','e0'),cash('Tarif/kWh',r=>r.tariffs?.electricity),cash('Listrik','electricity'),
    meterCol('Air awal','w0'),meterCol('Air akhir','w1'),meterCol('Pakai m³','w1','w0'),cash('Tarif/m³',r=>r.tariffs?.water),cash('Air','water'),
    cash('Beban tetap','fixed'),cash('PJU','pju'),cash('PPN','tax'),col('No. Invoice',r=>r.invoices.join(' · '))],
    toolbar:batchActions,rows:billingRows},
  accounts:{columns:[col('No. Unit','lot'),col('Status','status'),col('Debitur','recipient'),col('Peran','party'),
    cash('Saldo','balance'),cash('Lewat jatuh tempo','overdue'),col('Jatuh tempo terawal',r=>o.dateLabel(r.oldest)),
    col('Invoice',r=>r.invoices.length),cash('Tagihan','total'),cash('Nota kredit','credited'),cash('Pembayaran','paid'),
    col('Virtual Account (demo)',r=>r.vas.map(v=>v.bank+' · '+v.number).join(' / '))],
    toolbar:[['view-statement','Statement of Account','◉'],['print-statement','Cetak Mutasi','▧'],['account-va','Virtual Account','✎']],
    rows:db=>accountRows(db)},
  debtor:{columns:[col('Status',o.invoiceStatus),col('Pengiriman',i=>i.voided?'Dibatalkan':i.delivery?'Dicatat terkirim · '+i.delivery.channel+' · '+d.dateTimeLabel(i.delivery.at):'Belum ada catatan kirim'),col('No. Invoice','id'),col('Nomor cetak',invoiceNumber),col('Jenis',billLabel),col('No. Unit','lot'),col('Penerima','recipient'),monthCol('Periode','period'),col('Jatuh Tempo',r=>o.dateLabel(r.due)),cash('Total',r=>r.total),cash('Nota Kredit',r=>r.credited||0),cash('Dibayar',r=>r.paid),cash('Sisa Tagihan',o.outstanding),col('Alasan Batal',r=>r.voided?.reason)],
    toolbar:[['view-invoice','Lihat Invoice','◉'],['pay-invoice','Catat Pembayaran','＋'],['print-invoice','Cetak Invoice','▧'],['delivery','Catat pengiriman',''],['preview-print','Pratinjau','◉'],['credit-note','Nota Kredit','−'],['invoice-void','Batalkan Invoice','×']],
    rows:(db,period)=>db.invoices.filter(r=>r.period===period)}
};

for (const key of ['invite','str','invite3','checklist','handover-report','handover-list']) {
  const section=operationsScreens[key];
  section.columns=[col('No. Unit','lot'),col('Pemilik','name'),col('Status',r=>r.str?'Sudah STR':'Menunggu'),
    col('Tgl STR',r=>o.dateLabel(r.strDate)),col('Undangan',r=>r.invitations.map(o.dateLabel).join(' · ')),
    col('Checklist',r=>r.checks.length+' / '+o.handoverChecks.length),col('Petugas STR','officer')];
  if (key==='checklist') section.columns.push(...documentCols);
  if (key==='str'||key==='handover-report'||key==='handover-list'){
    section.columns.splice(4,0,col('Tgl CMG',r=>o.dateLabel(r.details.cmgDate)),col('PIC',r=>r.details.pic),
      ...documentCols,
      col('BAST',r=>r.details.bast||(r.checks.includes('BAST')?'Lengkap':'Belum')));
  }
  if (key==='invite'||key==='invite3') section.columns.push(...[0,1,2].map(i=>col('Undangan ke-'+(i+1),r=>o.dateLabel(r.invitations[i]))));
  section.toolbar.push(['handover-history','Riwayat Perubahan','◉']);
  section.rows=db=>db.units.map(u=>{
    const h=db.handover.find(x=>x.lot===u.lot);
    return {...u,invitations:h?.invitations||[],checks:o.handoverChecks.filter(k=>h?.checks?.includes(k)),officer:h?.details?.officer,details:h?.details||{}};
  }).filter(r=>!section.three||r.invitations.length===3);
}

export const periodScreens=['meters','ipl','we','debtor','charges','unit-rates','lot-master'];
export const screenHints={
  approvals:'Pilih satu pengajuan untuk melihat rincian. Hanya GM yang dapat menyetujui atau menolak. Perubahan berlaku setelah GM menyetujui.',
  'lot-type':'Katalog tipe, luasan dan tarif dasar.',
  'unit-rates':'Tarif per m² untuk 308 unit Queen dan Prince. Pilih periode untuk melihat tarif yang berlaku.',
  'hk-contracts':'Pilih paket mingguan atau bulanan dari Master Data.', 'lot-master':'Cari tower, lantai, tipe atau nama pemilik.',
  active:'Penghuni aktif dan anggota keluarga.',inactive:'Riwayat penghuni yang sudah keluar atau selesai masa tinggal.',
  owners:'Riwayat pergantian pemilik per unit.',renters:'Buka profil untuk melihat riwayat perubahan sewa. Gunakan identitas fiktif.',
  invite:'Catat tanggal undangan serah terima, hingga tiga kali.',invite3:'Unit dengan tiga undangan tercatat.',
  str:'Cari unit atau pemilik. Gunakan tombol pada baris unit untuk mengelola data dan serah terima.',checklist:'Lengkapi checklist sebelum menyelesaikan STR.',
  'handover-report':'Ringkasan status serah terima per unit.', 'handover-list':'Daftar serah terima unit.',
  meters:'Catat meter awal dan akhir. Tinjau pemakaian yang ditahan sebelum tagihan terbit.',
  drafts:'Satu baris per unit dan rentang tagihan aktif. Buka draf untuk meninjau, menarik, atau menerbitkannya.',
  ipl:'Pilih periode awal dan jumlah bulan. Pilih baris untuk View atau centang unit untuk Generate. Post menerbitkan invoice per bulan.',
  charges:'Layanan bulan ini dari Finance, item WO yang sudah ditutup, dan kontrak Housekeeping.',
  credits:'Pencatatan dan pembatalan prabayar memerlukan persetujuan GM. Saldo IPL dan SF terpisah per unit.',
  payments:'Semua pembayaran yang dicatat. Pembatalan memerlukan persetujuan GM.',
  'credit-notes':'Penerbitan dan pembatalan nota kredit memerlukan persetujuan GM.',
  'utility-rates':'Tarif listrik, air dan PPN menurut bulan mulai berlaku. Invoice yang sudah terbit tidak berubah.',
  we:'Cocokkan meter, pemakaian dan tarif. Pilih WE untuk menagih air dan listrik saja.',
  accounts:'Seluruh periode per unit dan debitur. Pilih Statement of Account untuk menelusuri invoice, pembayaran, dan sisa tagihan.',
  debtor:'Pilih bulan invoice untuk mencatat pembayaran. Buka Debtor Account untuk saldo lintas periode.'
};

export function caseSearch(row,columns,db,query) {
  const text=String(query).trim();
  if(!text) return true;
  const unit=row.lot&&db.units.find(u=>u.lot===row.lot);
  if(unit?.tower&&/^(?:q|p|queen|prince)(?:[ -]*\d{1,2}(?:[ -]*[a-z][a-z0-9'′’]*)?)?$|^\d{1,2}$/i.test(text)) return o.unitSearch(unit,text);
  const fields=[row.id,row.code,row.lot,row.requestId,row.woId,...columns.map(c=>c.value(row))];
  const q=text.toLowerCase();
  if(fields.some(v=>String(v??'').toLowerCase().includes(q))) return true;
  if (/^(tr|in|ex)[\s-]*\d*$/i.test(text)) {
    return [row.id,row.requestId,row.woId].some(v=>o.normalizeCode(v).startsWith(o.normalizeCode(text)));
  }
  return Boolean(unit&&o.unitSearch(unit,text));
}

const importShapes={
  'lot-master':{columns:['lot','owner','status','ppjbChecked','ppjbDate','ajbChecked','ajbDate','certificate','guaranteeStart','guaranteeEnd'],apply:saveLot},
  active:{columns:['lot','kind','name','start','end','household','months','dob','sex','religion','address','phone','email','citizenId','taxId','providerId','fingerprint','face'],apply:saveResident},
  meters:{columns:['lot','period','date','e0','e1','w0','w1'],apply:o.saveMeter},
  items:{columns:['code','description','price'],apply:(db,row)=>d.saveItem(db,row)}
};
export function csvTemplate(screen) {
  return importShapes[screen].columns.join(',')+'\r\n';
}
export function parseCSV(text) {
  const raw=text.replace(/^\uFEFF/,'');
  const delim=raw.split(/\r?\n/,1)[0].includes(';')?';':',';
  const rows=[];
  let current=[],cell='',quoted=false,closed=false;
  for(let i=0;i<raw.length;i++){
    const ch=raw[i];
    if(quoted){
      if(ch==='"'&&raw[i+1]==='"'){cell+='"';i++;}
      else if(ch==='"'){quoted=false;closed=true;}
      else cell+=ch;
    } else if (ch===delim||ch==='\n'||ch==='\r') {
      current.push(cell);cell='';closed=false;
      if(ch!==delim){if(current.some(x=>x.trim())) rows.push(current);current=[];if(ch==='\r'&&raw[i+1]==='\n')i++;}
    } else if (ch==='"'&&!cell&&!closed) quoted=true;
    else if (ch==='"'||closed) throw Error('Format kutip CSV tidak valid.');
    else cell+=ch;
  }
  if(quoted) throw Error('Tanda kutip CSV belum tertutup.');
  current.push(cell);
  if(current.some(x=>x.trim())) rows.push(current);
  return rows;
}
export function previewCSV(db,screen,text,actor,role) {
  const shape=importShapes[screen], [header,...rows]=parseCSV(text);
  if(!header||!rows.length||rows.length>500) throw Error('Impor membutuhkan 1–500 baris data.');
  const aliases=Object.fromEntries(shape.columns.map(k=>[k.toLowerCase(),k]));
  if(screen==='lot-master') aliases.legal='legal';
  if(screen==='active') aliases.telkom='providerId';
  const keys=header.map(x=>aliases[x.trim().toLowerCase()]);
  const required=({ 'lot-master':['lot','owner'],active:['lot','kind','name','start'],meters:shape.columns,items:shape.columns })[screen];
  if(keys.some(k=>!k)||new Set(keys).size!==keys.length||required.some(k=>!keys.includes(k))) throw Error('Kolom CSV berbeda dari template.');
  // Keep the full invoice and draft history out of the import scratch copy. Only
  // the collections that can be written by each importer need a detached copy.
  const draft={...db,audit:db.audit.slice()}, seen=new Set(), readings=[];
  const targets={active:['people','units','ownership'],'lot-master':['people','units','ownership'],items:['items'],meters:[]};
  for(const key of targets[screen])draft[key]=structuredClone(db[key]);
  const errors=[];
  for(const [i,cells] of rows.entries()) {
    try {
      if(cells.length!==keys.length) throw Error('Jumlah kolom berbeda dari header.');
      const data=Object.fromEntries(keys.map((key,j)=>[key,cells[j].trim()]));
      const current=screen==='lot-master'?o.lotOf(draft,data.lot):null;
      if(current) for(const key of ['ppjbChecked','ppjbDate','ajbChecked','ajbDate','certificate']){
        if(data[key]==='') delete data[key];
      }
      if(current) Object.assign(data,{status:data.status||current.status,guaranteeStart:data.guaranteeStart??current.guaranteeStart,guaranteeEnd:data.guaranteeEnd??current.guaranteeEnd});
      const key=[data.lot||data.code,data.period,data.name,data.start].map(o.normalizeCode).join('|');
      if(seen.has(key)) throw Error('Baris ganda.');
      seen.add(key);
      if(screen==='meters')readings.push(data);
      else shape.apply(draft,data,actor,role);
    } catch (e) {
      errors.push('Baris '+(i+2)+': '+e.message);
    }
  }
  if(errors.length) throw Error(errors.slice(0,5).join(' · '));
  if(readings.length)o.saveMeterBatch(draft,readings,actor,role);
  return {draft,count:rows.length};
}
export function stringifyCSV(rows) {
  return rows.map(row=>row.map(value=>typeof value==='number'?String(value):'"'+String(value??'').replace(/^[=+\-@\t\r\n]/,c=>"'"+c).replaceAll('"','""')+'"').join(',')).join('\r\n');
}
export const csvRows=(columns,rows)=>[columns.map(c=>c.label),...rows.map(row=>columns.map(c=>(c.csv||c.value)(row)))];

export function invoiceLines(i) {
  const usage=(from,to,unit)=>i.reading?((i.reading[to]-i.reading[from])/100).toLocaleString('id-ID')+' '+unit:'';
  const tariff=(kind,unit)=>i.tariffs?' × '+d.money(i.tariffs[kind])+(i.days&&i.split?' · bagian '+i.days+' hari':''):'';
  const main=i.kind==='OT'?[]:[['IPL',i.IPL],['SF',i.SF],
    ['Listrik'+(i.reading?' · '+usage('e0','e1','kWh')+tariff('electricity'):''),i.electricity],
    ['Air'+(i.reading?' · '+usage('w0','w1','m³')+tariff('water'):''),i.water],
    ...(i.fixed?[['Beban tetap',i.fixed]]:[]),...(i.pju?[[i.tariffs?.ppju?'PPJU '+i.tariffs.ppju+'%':'PJU',i.pju]]:[]),
    ...(i.tax?[['PPN listrik & air'+(i.tariffs?' '+String(i.tariffs.ppn).replace('.',',')+'%':''),i.tax]]:[]),
    ['Kredit IPL',i.credit?-i.credit:0],...(i.sfCredit?[['Kredit SF',-i.sfCredit]]:[])];
  return [...main,...(i.penalties||[]).map(p=>['Denda tahap '+p.stage+' · '+p.rate+'% · '+(p.sourceNumber||invoiceNumber({id:p.sourceId})),p.amount]),...(i.charges||[]).map(c=>[c.label+' × '+String(c.qty).replace('.',',')+' '+(c.quantityUnit||'')+(c.bonId?' × '+d.money(c.rate)+' · Bon '+c.bonNumber+' · '+o.dateLabel(c.serviceDate)+' · '+(c.bonRole==='hk'?'HK':'TR'):c.source==='Work Order'?' · '+c.reference:c.serviceDate?' · '+o.dateLabel(c.serviceDate):''),c.total??c.qty*c.rate])];
}
export const invoiceTotals=i=>[['Total',i.total],...(i.credited?[['Nota kredit',-i.credited]]:[]),['Dibayar',i.paid],['Sisa',o.outstanding(i)]];

export function operationHandler(ui){
 const {modal,input,dateField,select,options,textarea,lot,file,detail,field,E,today}=ui;
 const readOnly={attrs:'readonly'};
 const required={required:true};
 const number={required:true,attrs:'inputmode="decimal"'};
 const month=(name,label,value)=>input(name,label,value,{type:'month',required:true});
 const name=(label,defaultValue)=>input('officer',label,defaultValue,readOnly);
 const selectedLot=(row)=>row?.lot||'';
 function displayPrice(form,item,db){
   const unit=db.units.find(u=>o.normalizeCode(u.lot)===o.normalizeCode(form.elements.lot.value));
   const rate=d.itemRate(item,unit);
   form.querySelector('[data-price]').textContent=item
     ? (rate==null?'Pilih unit untuk tarif tipe.':d.money(rate)+' / '+item.quantityUnit)+(item.quota?' · '+item.quota+' kali per periode paket':'')
     : '';
 }
 function needRow(row){if(!row) throw Error('Pilih baris terlebih dahulu.');return row;}
 const prices=(name,value,mandatory=true)=>input(name,'Tarif '+name.toUpperCase()+' / m²',value,{required:mandatory,attrs:'data-money inputmode="numeric"'});
 const rupiah=(name,label,value='')=>input(name,label,value,{required:true,attrs:'data-money inputmode="numeric" placeholder="Rp 0"'});
 const reason=(label='Alasan pembatalan')=>textarea('reason',label,'',true);
 function activeRow(row){if(needRow(row).voided) throw Error('Data ini sudah dibatalkan.');return row;}
 function activeResident(row){
   if(needRow(row).inactive) throw Error(row.name+' sudah nonaktif sejak '+o.dateLabel(row.endedAt)+'. Datanya hanya dapat dilihat.');
   return row;
 }
 const profile=p=>input('phone','No. HP',p.phone||'',{type:'tel'})+input('email','Email',p.email||'',{type:'email'})+
   dateField('dob','Tanggal lahir',o.dateLabel(p.dob),false)+select('sex','Jenis kelamin',options(['Perempuan','Laki-laki']),p.sex||'',false)+
   input('religion','Agama',p.religion||'')+input('citizenId','KTP (fiktif)',p.citizenId||'')+input('providerId','ID Provider',p.providerId||'')+accessFields(p);
 const form=()=>ui.dialog.querySelector('form');
 return (action,row,{db,period,actor,role,screen,finish,visibleRows,practiceLot='',batch={scope:'all',months:1},checkedLots=new Set()})=>{
  const contractNotice='<p class="notice wide">Hanya GM dapat membatalkan siklus yang sudah dimulai. Perubahan tidak boleh mengurangi siklus yang sudah ditagih.</p>';
  const expect=(f,msg)=>async (v,form)=>{f(v,form);return finish(msg);};
  // Keep the request, decision and ledger changes in the same versioned workspace.
  const propose=(title,body,values)=>{
    if(role!=='fin')throw Error('Hanya Finance yang dapat mengajukan koreksi.');
    return modal('Ajukan · '+title,body+
      '<p class="notice wide">Data belum berubah saat diajukan. Periksa hasilnya di Persetujuan GM.</p>',
      async v=>{
        const request=requestCorrection(db,action,values(v),actor,role);
        return finish('Pengajuan '+request.id+' menunggu persetujuan GM. Data belum berubah.');
      },'Ajukan ke GM');
  };
  switch(action){
   case 'approval-view':
   case 'approval-approve':
   case 'approval-reject':{
    const view=action==='approval-view', approve=action==='approval-approve';
    if(screen!=='approvals'||!(role==='master'||view&&role==='fin'))throw Error('Akses persetujuan tidak tersedia.');
    const id=needRow(row).id;
    const r=db.approvals?.find(x=>x.id===id);
    if(!r)throw Error('Pengajuan tidak ditemukan. Muat ulang daftar.');
    const pending=r.status==='Menunggu';
    const body=detail('Tindakan',r.label)+detail('Status',r.status)+detail('No. Unit',r.lot)+
      detail('Dokumen',r.target)+detail('Nilai',money(r.amount))+detail('Waktu pengajuan',d.dateTimeLabel(r.at))+
      detail('Diajukan oleh',r.actor)+detail('Alasan Finance',r.reason)+
      '<p class="notice wide">'+E(r.detail)+'</p>';
    if(view)return modal('Pengajuan · '+r.id,body+(pending?
      '<p class="wide muted">Pengajuan menunggu keputusan GM. Data belum berubah.</p>':
      detail('Diperiksa oleh',r.decidedBy)+detail('Waktu keputusan',d.dateTimeLabel(r.decidedAt))+detail('Catatan GM',r.comment)));
    if(!pending)throw Error('Pengajuan sudah diputuskan. Pilih Lihat Pengajuan untuk memeriksa riwayat.');
    return modal((approve?'Setujui':'Tolak')+' · '+r.id,body+
      textarea('comment',approve?'Catatan GM (opsional)':'Alasan penolakan (min. 5 karakter)','',!approve)+
      '<p class="wide muted">'+(approve?'Persetujuan langsung menerapkan tindakan di atas. Pastikan unit, dokumen dan nilai sudah benar.':'Pengajuan ditutup tanpa mengubah transaksi.')+'</p>',
      async v=>{
        decideCorrection(db,r.id,approve,v.comment||'',actor,role);
        return finish('Pengajuan '+r.id+(approve?' disetujui. Perubahan sudah diterapkan.':' ditolak. Transaksi tetap seperti semula.'));
      },approve?'Setujui dan Terapkan':'Tolak Pengajuan');
   }
   case 'type-add':
   case 'type-edit':{
    const r=action==='type-edit'?needRow(row):{};
    return modal(r.id?'Ubah Lot Type':'Tambah Lot Type',
      input('type','Tipe',r.type||'',{required:true,attrs:r.count?'readonly':''})+
      input('area','Luas net (m²)',r.area??'',{required:true,attrs:r.count?'readonly':'inputmode="decimal"'})+
      input('gross','Luas gross (m²)',r.gross??'',{attrs:'inputmode="decimal"'})+
      prices('ipl',d.money(r.ipl??17500))+prices('sf',d.money(r.sf??0)),
      expect(v=>o.saveLotType(db,{...v,id:r.id},actor),'Tipe unit disimpan.'));
   }
   case 'type-archive':{
    const r=needRow(row);
    if(r.count) throw Error('Tipe ini masih dipakai oleh unit.');
    return modal('Arsipkan Lot Type',detail('Tipe',r.type)+reason('Alasan'),expect(v=>o.archiveLotType(db,r.id,v.reason,actor),'Tipe unit diarsipkan.'),'Arsipkan');
   }
   case 'unit-edit':{
    if(!can(role,'unit-edit'))throw Error('Hanya TR dan GM yang dapat mengubah unit.');
    const u=o.lotOf(db,needRow(row).lot);
    const sizes=role==='master'?{attrs:'inputmode="decimal"'}:readOnly;
    const location=[u.tower,u.floor&&'Lantai '+u.floor,u.type&&'Tipe '+u.type].filter(Boolean).join(' · ');
    const ownerChange=!u.name?'':'<fieldset class="wide" data-owner-change hidden disabled><legend>Perubahan pemilik</legend>'+
      '<p>Nama terdaftar · '+E(u.name)+'</p>'+
      select('ownerAction','Jenis perubahan',[['','Pilih jenis perubahan'],['spelling','Koreksi nama, pemilik tetap'],['transfer','Pergantian pemilik']])+
      '<p class="muted">Koreksi nama mempertahankan profil. Pergantian pemilik mengarsipkan profil lama.</p>'+
      textarea('reason','Alasan perubahan (min. 5 karakter)','',true)+'</fieldset>';
    const result=modal('Ubah Unit · '+u.lot,detail('No. Unit',u.lot)+detail('Lokasi dan tipe',location||'—')+
     input('owner','Nama pemilik (demo)',u.name,{required:!!u.name,attrs:'maxlength="120" autocomplete="off"'})+
     input('nop','NOP (demo)',u.nop||'')+ownerChange+
     input('area','Luas net (m²)',u.area??'',sizes)+input('gross','Luas gross (m²)',u.gross??'',sizes)+
     select('status','Kesiapan fisik',o.unitStates,u.status||o.unitStates[0])+
     '<div class="form-grid wide" data-guarantee '+(u.status==='Jaminan sewa'?'':'hidden')+'>'+
     dateField('guaranteeStart','Jaminan mulai',o.dateLabel(u.guaranteeStart),false)+
     dateField('guaranteeEnd','Jaminan akhir',o.dateLabel(u.guaranteeEnd),false)+'</div>'+
     documentFields(u,dateField,true),
     v=>{
       saveUnitEdit(db,{...v,lot:u.lot},actor,role);
       ui.focusHandover?.(u.lot);
       return finish('Unit '+u.lot+' disimpan.');
     },'Simpan unit');
    const f=ui.dialog?.querySelector('form');
    if(f){
      const owner=f.elements.namedItem('owner'),status=f.elements.namedItem('status');
      const change=f.querySelector('[data-owner-change]'),dates=f.querySelector('[data-guarantee]');
      if(change)owner.addEventListener('input',()=>{change.hidden=change.disabled=owner.value.trim()===u.name;});
      status.addEventListener('change',()=>{dates.hidden=status.value!=='Jaminan sewa';});
    }
    return result;
   }
   case 'owner-add':
   case 'person-add':
   case 'renter-add':
   case 'person-edit':{
    const p=action==='person-edit'?activeResident(row):{};
    const kind=p.kind||(action==='renter-add'?'Penyewa':action==='owner-add'?'Pemilik':'Penghuni');
    const defaultLot=p.lot||selectedLot(row)||practiceLot;
    const ownerName=db.units.find(u=>u.lot===defaultLot)?.name;
    const lockedLot=p.id||screen==='unit';
    const lockedOwner=kind==='Pemilik'&&lockedLot&&ownerName;
    const tenure=kind==='Penyewa';
    const result=modal(p.id?'Ubah Profil · '+p.lot:action==='owner-add'?'Profil pemilik':tenure?'Input Penyewa':'Tambah Penghuni',
     (lockedLot?detail('No. Unit',defaultLot):lot(defaultLot))+detail('Peran',kind)+
     (lockedOwner?detail('Nama pemilik',ownerName)+'<small class="wide">Untuk koreksi nama atau pergantian pemilik, pilih Ubah unit.</small>':
       input('name','Nama (demo)',p.name||(kind==='Pemilik'?ownerName:'')||'',required))+
     profile(p)+input('taxId','NPWP (fiktif)',p.taxId||'')+textarea('address','Alamat',p.address||'')+textarea('mailingAddress','Alamat surat',p.mailingAddress||'')+
     input('intercom','Interkom',p.intercom||'')+
     dateField('start','Tanggal mulai',ui.model.dateLabel(p.start)||today())+
     (tenure?input('months','Masa sewa (bulan)',leaseMonths(p),{type:'number',attrs:'min="1" max="120" step="1"'}):'')+
     dateField('end','Tanggal akhir',ui.model.dateLabel(p.end),tenure)+
     (tenure?'<small class="wide">Isi masa sewa untuk menghitung tanggal akhir, atau ketik tanggal akhir langsung. Hari terakhir tetap ditagihkan kepada penyewa.</small>':''),
     expect(v=>{
       const target=lockedLot?defaultLot:v.lot;
       const name=lockedOwner||v.name;
       if(kind==='Pemilik'){
         const unit=o.lotOf(db,target);
         if(unit.name&&unit.name!==String(name??'').trim())throw Error('Gunakan Ubah unit untuk koreksi nama atau pergantian pemilik.');
       }
       saveResident(db,{...v,name,lot:target,id:p.id,kind},actor);
     },'Profil disimpan.'));
    if(tenure){
     const f=form(), fields=f.elements;
     const calculate=()=>{
      const length=fields.months.value;
      if(!length) return;
      try {fields.end.value=o.dateLabel(o.leaseEnd(fields.start.value,length));} catch { /* Leave the manual end date available. */ }
     };
     fields.months.addEventListener('input',calculate);
     fields.start.addEventListener('change',calculate);
     fields.end.addEventListener('input',()=>{fields.months.value='';});
    }
    return result;
   }
   case 'member-add':{
    const p=activeResident(row);
    return modal('Tambah Anggota · '+p.name,
      detail('No. Unit',p.lot)+select('relation','Hubungan',options(['Pasangan','Anak','Orang tua','Saudara','Lainnya']))+
      input('name','Nama (demo)','',required)+profile({}),
      expect(v=>o.addMember(db,p.id,v,actor),'Anggota keluarga disimpan.'));
   }
   case 'person-details':{
    const p=needRow(row);
    const card=m=>'<section class="profile-card wide">'+detail('Nama',m.name)+detail('Hubungan / peran',m.relation||m.kind)+
      detail('Tanggal lahir',o.dateLabel(m.dob))+detail('No. HP',m.phone)+detail('Email',m.email)+
      detail('Jenis kelamin',m.sex)+detail('Agama',m.religion)+detail('KTP (fiktif)',m.citizenId)+(m.kind?detail('NPWP (fiktif)',m.taxId)+detail('Alamat',m.address)+detail('Alamat surat',m.mailingAddress)+
      detail('Mulai',o.dateLabel(m.start))+(m.kind==='Penyewa'?detail('Masa sewa (bulan)',leaseMonths(m)||'Tanggal manual'):'')+
      detail('Akhir kontrak',o.dateLabel(m.end))+detail('Tanggal keluar',o.dateLabel(m.endedAt))+detail('Alasan keluar',m.endReason):'')+detail('ID Provider',m.providerId)+
      detail('Sidik jari',o.statusLabel(m.fingerprint))+detail('Wajah',o.statusLabel(m.face))+'</section>';
    const members=[...(p.members||[]),...(p.household||[]).map(name=>({name,relation:'Keluarga'}))];
    const show=(key,v)=>['start','end','dob'].includes(key)?o.dateLabel(v):['fingerprint','face'].includes(key)?o.statusLabel(v):v;
    const entries=[...(p.profileHistory||[])].reverse().map(entry=>({...entry,changes:entry.changes
      .map(c=>c.key==='telkom'?{...c,key:'providerId'}:c).filter(c=>Object.hasOwn(profileLabels,c.key))})).filter(e=>e.changes.length);
    const changes=entries.map(entry=>
      '<section class="profile-card wide">'+detail('Diubah oleh',entry.actor)+detail('Waktu',d.dateTimeLabel(entry.at))+
      entry.changes.map(c=>detail(profileLabels[c.key],(show(c.key,c.from)||'—')+' → '+(show(c.key,c.to)||'—'))).join('')+'</section>').join('');
    const history=changes?'<details class="wide"><summary>Riwayat perubahan profil ('+entries.length+')</summary>'+changes+'</details>':'';
    return modal('Profil & Keluarga · '+p.lot,card(p)+history+members.map(card).join(''));
   }
   case 'person-end':{
    const p=activeResident(row);
    if(p.kind==='Pemilik')throw Error('Gunakan Ubah unit untuk mencatat pergantian pemilik dan alasannya.');
    return modal('Catat keluar · '+p.lot,detail('Penghuni',p.name)+dateField('day','Tanggal keluar',today())+
      textarea('reason','Alasan keluar','',true)+name('Dicatat oleh',actor),
      expect(v=>endResident(db,p.id,v.day,actor,v.reason),'Penghuni dipindah ke riwayat.'));
   }
   case 'add-invite':
   case 'edit-invite':
   case 'add-handover':
   case 'edit-handover':
   case 'handover-history':
   case 'owner-handover':
   case 'check-handover':
   case 'finish-handover':
    if(role&&!can(role,action))throw Error('Tindakan serah terima tidak tersedia untuk peran ini.');
    return handoverDialog(ui,db,action,row,actor,finish,practiceLot,screen==='unit');
   case 'meter-add':
   case 'meter-edit':{
    const r=action==='meter-edit'?needRow(row):{};
    return modal(r.id?'Koreksi Meter':'Tambah Meter',lot(r.lot||practiceLot)+month('period','Periode',period)+dateField('date','Tanggal baca',ui.model.dateLabel(r.date)||(period===ui.model.currentPeriod()?today():ui.model.dateLabel(period+'-01')))+
      input('e0','Listrik awal',r.e0==null?'':String(r.e0/100),number)+input('e1','Listrik akhir',r.e1==null?'':String(r.e1/100),number)+
      input('w0','Air awal',r.w0==null?'':String(r.w0/100),number)+input('w1','Air akhir',r.w1==null?'':String(r.w1/100),number)+
      file('ePhoto','Foto listrik','image/*')+file('wPhoto','Foto air','image/*')+name('Petugas',actor),
     async v=>{
       const saved=o.saveMeter(db,{...v,edit:r.id,ePhoto:v.ePhoto||r.photos?.[0],wPhoto:v.wPhoto||r.photos?.[1]},actor,role);
       const next=db.meters.filter(m=>m.lot===saved.lot&&m.period>saved.period&&m.flags.length&&!m.confirmed).map(m=>m.period).sort();
       return finish('Pembacaan disimpan.'+(next.length?' Periode '+next.join(', ')+' perlu ditinjau ulang.':''));
     });
   }
   case 'meter-photos':{
    const r=needRow(row);
    if(!photoCount(r)) throw Error('Belum ada foto untuk pembacaan '+r.lot+' periode '+r.period+'.');
    const figure=(label,f,reading)=>'<figure class="meter-photo"><figcaption>'+E(label)+' · '+E(reading)+'</figcaption>'+
      (o.meterPhoto(f)?'<a href="'+E(f.data)+'" download="'+E(f.name)+'"><img src="'+E(f.data)+'" alt="'+E('Foto '+label.toLowerCase()+' '+r.lot)+'"></a>':'<p class="muted">'+(f?'Berkas lama bukan gambar.':'Tidak ada foto.')+'</p>')+'</figure>';
    return modal('Foto Meter · '+r.lot,detail('Periode',o.periodLabel(r.period))+detail('Tanggal baca',o.dateLabel(r.date))+
      '<div class="meter-photos wide">'+figure('Listrik',r.photos?.[0],(r.e1/100)+' kWh')+figure('Air',r.photos?.[1],(r.w1/100)+' m³')+'</div>');
   }
   case 'meter-confirm':{
    const r=needRow(row), blocked=o.meterReviewBlock(r,actor,role);
    if(blocked) throw Error(blocked);
    return modal('Tinjau Meter · '+r.lot,detail('Penanda',r.flags.join(' · '))+detail('Dicatat oleh',r.actor)+
     detail('Listrik',(r.e0/100)+' → '+(r.e1/100)+' kWh')+detail('Air',(r.w0/100)+' → '+(r.w1/100)+' m³')+
     textarea('reason','Hasil pemeriksaan (minimal 10 karakter)', '',true)+name('Ditinjau oleh',actor),
     expect(v=>ui.model.confirmMeter(db,r.id,v.reason,actor,role),'Meter dikonfirmasi.'));
   }
   case 'open-draft':return ui.openDraft(needRow(row));
   case 'verify-str':return reviewHandover(ui,db,needRow(row),actor,propose);
   case 'view-month':{
    const r=needRow(row), draft=o.activeDraft(db,r.lot,period,batch);
    const line=(label,value)=>'<tr><td>'+E(label)+'</td><td class="amount">'+E(money(value)||'—')+'</td></tr>';
    const use=(a,b,unit,rate)=>r.reading?(r.reading[a]/100)+' → '+(r.reading[b]/100)+' · '+((r.reading[b]-r.reading[a])/100)+' '+unit+(rate!=null?' × '+money(rate):''):'Belum ada';
    const stage=r.stale?'Draf berubah. Gunakan Undo Generate, lalu periksa dan Generate ulang.':r.strHold?'Finance perlu mengajukan rekonsiliasi STR untuk persetujuan GM.':draft?'Pilih Post untuk menerbitkan draf ini, atau Undo Generate untuk menariknya.':r.state==='Siap'?'Pilih Generate untuk menyimpan draf.':'';
    const ipl=['all','ipl'].includes(batch.scope),we=['all','we'].includes(batch.scope),ot=['all','ot'].includes(batch.scope);
    const lines=[...(ipl?[['IPL',r.IPL],['SF',r.SF],['Kredit IPL',r.credit?-r.credit:r.credit],['Kredit SF',r.sfCredit?-r.sfCredit:0],['Denda',r.penalty||0]]:[]),
      ...(we?[['Listrik',r.electricity],['Air',r.water],['PPN',r.tax],['Beban tetap',r.fixed],['PJU',r.pju]]:[]),...(ot?[['Layanan (OT)',r.services]]:[])];
    const services=ot?o.chargeRows(db,period,r.lot).filter(c=>!c.voided):[];
    return modal('View · '+r.lot+' · '+o.periodLabel(period),
      detail('Jenis tagihan',scopeLabel(batch.scope))+detail('Jumlah bulan',batch.months)+detail('Status',r.status)+detail('Penerima',r.recipient)+detail('Tipe / luas',r.type+(r.area?' · '+r.area+' m²':''))+detail(batch.months>1?'Jatuh tempo pertama':'Jatuh tempo',o.dateLabel(r.due))+monthDetails(r,E)+
      (stage?'<p class="notice wide">'+E(stage)+'</p>':'')+
      (draft?detail(draft.id+' · '+draft.actor,d.dateTimeLabel(draft.at))+detail('Jumlah saat Generate',money(draft.preview.issueTotal)):'')+
      (ipl&&batch.months===1?detail('Tarif IPL/m²',money(r.rate.ipl))+detail('Tarif SF/m²',money(r.rate.sf)):'')+
      (we?detail('Listrik (kWh)',use('e0','e1','kWh',r.tariffs?.electricity))+detail('Air (m³)',use('w0','w1','m³',r.tariffs?.water)):'')+
      '<table class="invoice-lines wide"><tbody>'+lines.map(l=>line(...l)).join('')+'</tbody><tfoot>'+line('Sudah terbit',r.issuedTotal||0)+line('Akan terbit',r.issueTotal)+'</tfoot></table>'+
      (r.invoices.length?'<p class="wide">Sudah terbit · '+E(r.invoices.join(' · '))+'</p>':'')+
      (r.parts.length?'<div class="wide"><h3>Tagihan bulanan per penerima</h3><ul class="history">'+r.parts.map(p=>'<li>'+E(p.name+' · '+o.dateLabel(p.from)+' – '+o.dateLabel(p.to)+' · '+money(p.total))+'</li>').join('')+'</ul></div>':'')+
      (services.length?'<div class="wide"><h3>Layanan · '+E(r.owner)+'</h3><ul class="history">'+services.map(s=>'<li>'+E(s.reference+' · '+s.label+' · '+money(s.total)+' · '+(s.invoice||s.status))+'</li>').join('')+'</ul></div>':''));
   }
   case 'issue-month':
   case 'undo-month':
   case 'post-month':{
    const undo=action==='undo-month', post=action==='post-month';
    const stage=undo?'Undo Generate':post?'Post':'Generate';
    const candidates=visibleRows??operationsScreens.ipl.rows(db,period,batch);
    const ls=candidates.filter(r=>undo?r.draftId:post?r.state==='Draf':r.state==='Siap');
    if(checkedLots.size&&[...checkedLots].some(l=>!ls.some(r=>r.lot===l)))throw Error('Pilih hanya unit yang sesuai untuk '+stage+'. Periksa status dan jenis tagihan.');
    if(!checkedLots.size&&row&&!ls.some(r=>r.lot===row.lot)) throw Error(row.lot+' · '+row.status+'. '+(row.stale?'Gunakan Undo Generate sebelum membuat draf baru.':row.strHold?'Periksa pembayaran STR.':row.draftId?'Pilih Post atau Undo Generate.':'Pilih unit yang sesuai untuk '+stage+'.'));
    if(!ls.length) throw Error(undo?'Tidak ada draf aktif dalam hasil filter.':post?'Tidak ada draf siap dalam hasil filter. Lakukan Generate atau tarik draf yang berubah.':'Tidak ada unit siap dalam hasil filter. Periksa status dan periode.');
    const open=undo?o.billingByLot(db,['drafts']):null;
    const totals=[];
    const choices=ls.map(r=>{
      const src=undo?o.activeDraft(open.get(r.lot),r.lot,period,batch).preview:r;
      totals.push(src.issueTotal);
      const sub=[...src.parts.map(p=>'MC '+p.name+' · '+(batch.months>1?o.periodLabel(p.from.slice(0,7))+' · ':'')+money(p.total)),...src.charges.map(c=>'OT '+src.owner+' · '+c.reference+' · '+c.label+' · '+money(c.total))];
      return '<label class="check-option"><input name="units" type="checkbox" value="'+E(r.lot)+'" '+((checkedLots.size?checkedLots.has(r.lot):row?.lot===r.lot)?'checked':'')+'> '+
        E([r.lot,r.draftId,money(src.issueTotal)].filter(Boolean).join(' · '))+'<small>'+E(sub.join(' / '))+'</small>'+
        (src.note?'<small class="warn">'+E(src.note)+'</small>':'')+'</label>';
    }).join('');
    const help=undo?'Draf akan ditarik. Invoice yang sudah terbit tidak berubah.':
      post?'Invoice terbit per periode dan penerima, lalu masuk ke Debtor Account.':'Saldo belum berubah sampai Post. Periksa kembali nilai dan penerima.';
    modal(stage+' · '+o.periodLabel(period),'<p class="notice wide"><strong>'+E(scopeLabel(batch.scope))+' · '+batch.months+' bulan</strong><br>'+help+'</p><fieldset class="wide" style="min-width:0"><legend>Unit dalam hasil filter</legend>'+
      '<label class="check-option"><input type="checkbox" data-toggle-batch> Pilih semua ('+ls.length+')</label>'+
      '<div class="batch-choices">'+choices+'</div></fieldset><strong class="wide" role="status" data-total></strong>'+
      (undo?reason('Alasan penarikan (min. 5 karakter)'):'')+name('Petugas',actor),
      async(v,f)=>{
        const lots=f.getAll('units');
        if(!lots.length) throw Error('Pilih unit terlebih dahulu.');
        if(undo){
          const pulled=o.undoDraft(db,period,lots,v.reason,actor,batch);
          return finish(pulled.length+' draf ditarik. Tinjau ulang sebelum Generate.');
        }
        if(post){
          const issued=o.postDraft(db,period,lots,actor,batch);
          return finish(issued.length+' invoice terbit. Lihat Daftar Invoice atau Debtor Account untuk saldo.');
        }
        const drafts=o.generateDraft(db,period,lots,actor,batch);
        return finish(drafts.length+' draf dibuat. Periksa dengan View, lalu pilih Post atau Undo Generate.');
      },stage);
    const f=form(), toggle=f.querySelector('[data-toggle-batch]'), boxes=[...f.querySelectorAll('[name="units"]')];
    const update=()=>{
      const n=boxes.filter(b=>b.checked).length;
      toggle.checked=n===boxes.length;toggle.indeterminate=n>0&&!toggle.checked;
      const sum=boxes.reduce((s,b,i)=>s+(b.checked?totals[i]:0),0);
      f.querySelector('[data-total]').textContent=n+' unit dipilih · '+money(sum);
    };
    toggle.addEventListener('change',()=>{for(const b of boxes)b.checked=toggle.checked;});
    f.addEventListener('change',update);update();
    return;
   }
   case 'service-add':{
    const items=db.items.filter(x=>x.active!==false&&!d.isPackage(x)&&!isBonItem(x));
    modal('Catat Layanan Tambahan',lot(selectedLot(row))+dateField('serviceDate','Tanggal layanan',today())+
      select('code','Barang / jasa',options(items.map(x=>[x.code,x.description])))+
      input('qty','Jumlah','1',{required:true,attrs:'inputmode="decimal"'})+
      input('reference','Referensi layanan','',required)+'<p class="wide muted" data-price aria-live="polite"></p><p class="wide muted">Aqua, gas dan laundry dicatat oleh HK atau TR di Bon layanan. Biaya WO masuk otomatis setelah dikonfirmasi.</p>',
      v=>{
        ui.model.addCharge(db,v,actor);
        return finish('Layanan disimpan untuk invoice '+o.periodLabel(db.charges.at(-1).period)+'.');
      });
    const f=form();
    const show=()=>{
      const item=items.find(i=>i.code===f.elements.code.value);
      displayPrice(f,item,db);
      const date=f.elements.serviceDate.value;
      if(item&&d.dateKey(date)){
        const p=invoicePeriod(date,isParking(item)?'parking':'service');
        f.querySelector('[data-price]').textContent+=' · Invoice '+o.periodLabel(p)+(isParking(item)?' · Batas parkir tanggal 1':' · Batas layanan tanggal 20');
      }
    };
    f.addEventListener('input',show);show();
    return;
   }
   case 'contract-add':{
    const packages=o.contractPackages(db);
    if(!packages.length) throw Error('Belum ada paket aktif. Tambahkan paket mingguan atau bulanan di Master Data.');
    modal('Kontrak Housekeeping',lot(selectedLot(row)||practiceLot)+select('code','Paket dari Master Data',options(packages.map(x=>[x.code,x.description+' · '+x.quota+' kali'])))+
      dateField('start','Mulai kontrak',today())+dateField('end','Akhir kontrak','')+
      '<p class="wide muted" data-price aria-live="polite"></p>',
      expect(v=>o.saveContract(db,v,actor),'Kontrak disimpan.'));
    const f=form();
    const show=()=>displayPrice(f,packages.find(i=>i.code===f.elements.code.value),db);
    f.addEventListener('input',show);show();
    return;
   }
   case 'contract-end':{
    const r=activeRow(row);
    if(r.endedBy)throw Error('Kontrak ini sudah diakhiri.');
    return modal('Akhiri Kontrak · '+r.lot,detail('Paket',r.packageName)+detail('Periode saat ini',o.dateLabel(r.start)+' – '+o.dateLabel(r.end))+
      contractNotice+dateField('end','Tanggal akhir baru','')+reason('Alasan (min. 5 karakter)'),
      expect(v=>o.endContract(db,r.id,v,actor,role),'Kontrak diakhiri.'));
   }
   case 'rate-save':
   case 'rates-all':{
    const all=action==='rates-all';
    const code=all?'*':needRow(row).lot, rate=o.rateFor(db,code,period);
    return modal(all?'Tarif IPL dan SF · Semua Unit':'Tarif IPL dan SF · '+code,
      month('period','Berlaku mulai',period)+detail('Unit terdampak',all?'308 unit Queen dan Prince':code)+
      prices('ipl',all?'':d.money(rate.ipl),false)+prices('sf',all?'':d.money(rate.sf),false)+
      '<p class="wide muted">Kosongkan tarif yang tidak diubah.'+(all?' Unit yang punya tarif khusus pada periode yang sama tetap memakai tarifnya sendiri.':'')+'</p>',
      expect(v=>o.saveRates(db,{...v,lot:code},actor),'Tarif disimpan.'));
   }
   case 'break-save':{
    const u=ui.model.lotOf(db,needRow(row).lot);
    return propose('IPL Break · '+u.lot,dateField('from','Mulai',ui.model.dateLabel(u.iplBreak?.from),false)+
      dateField('until','Akhir',ui.model.dateLabel(u.iplBreak?.until),false)+
      (u.iplBreak?'<p class="wide muted">Kosongkan kedua tanggal untuk mengakhiri pengecualian IPL.</p>':'')+
      reason('Alasan perubahan IPL Break'),v=>({lot:u.lot,from:v.from,until:v.until,reason:v.reason}));
   }
   case 'credit-save':
    return propose('Prabayar IPL/SF',lot(selectedLot(row))+select('component','Komponen',[['ipl','IPL'],['sf','SF']],'ipl')+month('start','Periode awal',period)+month('end','Periode akhir',period)+
      rupiah('amount','Jumlah prabayar')+input('reference','Referensi pembayaran','',required)+reason('Alasan pencatatan prabayar'),
      v=>({lot:v.lot,component:v.component,start:v.start,end:v.end,amount:v.amount,reference:v.reference,reason:v.reason}));
   case 'view-statement':
   case 'print-statement':{
    const a=needRow(row), print=action==='print-statement';
    const amountCell=n=>'<td class="amount">'+E(d.money(n))+'</td>';
    const byInvoice=new Map(a.invoices.map(i=>[i.id,[]]));
    for(const p of db.payments)if(!p.voided)byInvoice.get(p.invoice)?.push({...p,label:'Pembayaran '+p.reference});
    for(const n of db.creditNotes)if(!n.voided)byInvoice.get(n.invoice)?.push({...n,label:'Nota kredit '+n.id});
    const records=a.invoices.map((i,index)=>{
      const moves=byInvoice.get(i.id).sort((x,y)=>x.date.localeCompare(y.date));
      const link=print||!ui.openInvoice?E(i.id):'<button type="button" class="button" data-invoice-index="'+index+'">'+E(i.id)+'</button>';
      return '<tr><td>'+link+'<br><small>'+E(o.periodLabel(i.period)+' · jatuh tempo '+o.dateLabel(i.due))+'</small></td>'+
        amountCell(i.total)+amountCell(o.outstanding(i))+'</tr>'+
        moves.map(x=>'<tr><td colspan="3"><small>'+E(o.dateLabel(x.date)+' · '+x.label+' · '+money(x.amount))+'</small></td></tr>').join('');
    }).join('');
    const content=detail('No. Unit',a.lot)+detail(a.party,a.recipient)+detail('Saldo seluruh periode',d.money(a.balance))+
      detail('Lewat jatuh tempo',d.money(a.overdue))+detail('Total tagihan',d.money(a.total))+detail('Pembayaran',d.money(a.paid))+
      detail('Nota kredit',d.money(a.credited))+detail('Per tanggal',today())+
      (a.vas.length?'<p class="wide">VA simulasi · '+E(a.vas.map(v=>v.bank+' '+v.number).join(' / '))+'</p>':'')+
      (records?'<div class="wide" style="overflow:auto"><table class="invoice-lines"><thead><tr><th>Invoice dan mutasi</th><th class="amount">Tagihan</th><th class="amount">Sisa</th></tr></thead><tbody>'+records+
        '</tbody><tfoot><tr><td colspan="2">Sisa seluruh invoice</td>'+amountCell(a.balance)+'</tr></tfoot></table></div>':
        '<p class="wide">Belum ada invoice aktif.</p>')+
      '<p class="wide muted">Saldo sudah memperhitungkan mutasi di bawah setiap invoice. Transaksi batal tidak dihitung.</p>';
    if(print){
      const sheet=document.querySelector('#print-sheet');
      sheet.innerHTML='<header><h1>Manhattan Condominium Medan</h1><p>STATEMENT OF ACCOUNT · SIMULASI · BUKAN INSTRUKSI PEMBAYARAN</p></header><div class="form-grid">'+content+'</div>';
      return ui.showPrint(sheet);
    }
    modal('Statement of Account · '+a.lot,content);
    for(const button of form().querySelectorAll('[data-invoice-index]')){
      button.onclick=()=>ui.openInvoice(a.invoices[Number(button.dataset.invoiceIndex)]);
    }
    return;
   }
   case 'account-va':{
    const a=needRow(row);
    // Store as text, preserving the leading zeros of each simulated VA.
    const slots=[0,1,2];
    return modal('Virtual Account · '+a.lot,detail('Debitur',a.recipient)+detail('Peran',a.party)+
      '<p class="wide muted">Hanya untuk simulasi. Masukkan nama bank dan nomor VA fiktif. Kosongkan keduanya untuk menghapus tautan.</p>'+
      slots.map(k=>input('bank'+k,'Bank '+(k+1),a.vas[k]?.bank||'',{attrs:'maxlength="36"'})+
        input('va'+k,'No. VA demo '+(k+1),a.vas[k]?.number||'',{attrs:'inputmode="numeric" maxlength="24"'})).join(''),
      expect(v=>{
        const banks=slots.map(k=>({bank:v['bank'+k].trim(),number:v['va'+k].trim()})).filter(x=>x.bank||x.number);
        const used=new Set();
        for(const x of banks){
          if(!x.bank||!/^\d{1,24}$/.test(x.number)) throw Error('Isi nama bank dan nomor VA dengan angka.');
          const key=x.bank.toUpperCase();
          if(used.has(key)) throw Error('Pilih satu VA per bank.');
          used.add(key);
          if(db.accountVAs?.some(entry=>entry.id!==a.id&&entry.banks.some(y=>y.bank.toUpperCase()===key&&y.number===x.number))) throw Error('VA di bank tersebut sudah digunakan.');
        }
        db.accountVAs??=[];
        let row=db.accountVAs.find(r=>r.id===a.id);
        if(!row){row={id:a.id,banks:[]};db.accountVAs.push(row);}
        db.audit.push({event:'VA simulasi',entity:a.id,actor,at:new Date().toISOString(),previous:row.banks});
        row.banks=banks;
      },'Virtual account simulasi diperbarui.'));
   }
   case 'view-invoice':{
    const i=needRow(row);
    const line=(label,total)=>'<tr><td>'+E(label)+'</td><td class="amount">'+E(ui.currency(total))+'</td></tr>';
    const history=[...db.payments.filter(p=>p.invoice===i.id).map(p=>['Pembayaran '+p.reference+' · '+o.dateLabel(p.date),p]),
      ...db.creditNotes.filter(n=>n.invoice===i.id).map(n=>['Nota kredit '+n.id+' · '+o.dateLabel(n.date)+' · '+n.reason,n])]
      .map(([label,r])=>'<li>'+E(label+' · '+ui.currency(r.amount)+' · '+r.actor)+(r.voided?'<small class="warn">Dibatalkan '+E(d.dateTimeLabel(r.voided.at)+' oleh '+r.voided.actor+': '+r.voided.reason)+'</small>':'')+'</li>').join('');
    return modal('Invoice Demo · '+i.id,detail('Unit',i.lot)+detail('Jenis',billLabel(i))+detail('Penerima',i.recipient)+detail('Periode',i.from?o.dateLabel(i.from)+' – '+o.dateLabel(i.to):o.periodLabel(i.period))+
      detail('Jatuh tempo',o.dateLabel(i.due))+detail('Status',o.invoiceStatus(i))+detail('Diterbitkan oleh',i.issuer)+
      (i.voided?'<div class="notice wide warn">Dibatalkan '+E(d.dateTimeLabel(i.voided.at)+' oleh '+i.voided.actor+': '+i.voided.reason)+'</div>':'')+
      '<table class="invoice-lines wide"><tbody>'+invoiceLines(i).map(x=>line(...x)).join('')+'</tbody><tfoot>'+invoiceTotals(i).map(x=>line(...x)).join('')+'</tfoot></table>'+
      (history?'<div class="wide"><h3>Riwayat</h3><ul class="history">'+history+'</ul></div>':''));
   }
   case 'print-invoice':
    return ui.printInvoice(needRow(row));
   case 'invoice-void':{
    const i=needRow(row), blocked=o.invoiceVoidBlock(db,i);
    if(blocked) throw Error(blocked);
    const group=o.voidGroup(db,i);
    return propose('Pembatalan Invoice · '+i.id,detail('Unit',i.lot)+detail('Total yang dibatalkan',ui.currency(group.reduce((sum,x)=>sum+x.total,0)))+
      (group.length>1?'<div class="notice wide warn">Tagihan bulan ini dibagi untuk beberapa penghuni. Seluruh invoice berikut akan dibatalkan bersama<br>'+E(group.map(x=>x.id+' ('+x.recipient+')').join(', '))+'</div>':'')+
      reason()+'<p class="wide muted">Setelah disetujui, invoice tetap tercatat dengan status Dibatalkan. Prabayar yang digunakan dikembalikan dan tagihan dapat diterbitkan ulang.</p>',
      v=>({id:i.id,reason:v.reason}));
   }
   case 'credit-note':{
    const i=needRow(row), blocked=o.paymentBlock(i);
    if(blocked) throw Error(blocked+(i.voided?'':' Ajukan pembatalan pembayaran dahulu bila tagihan perlu dikurangi.'));
    return propose('Nota Kredit · '+i.id,detail('Unit',i.lot)+detail('Sisa tagihan',ui.currency(o.outstanding(i)))+
      rupiah('amount','Jumlah dikurangi')+detail('Petugas',actor)+reason('Alasan koreksi'),
      v=>({invoice:i.id,amount:v.amount,reason:v.reason}));
   }
   case 'credit-note-void':{
    const r=activeRow(row);
    return propose('Pembatalan Nota Kredit · '+r.id,detail('Unit',r.lot)+detail('Invoice',r.invoice)+detail('Jumlah',ui.currency(r.amount))+reason(),
      v=>({id:r.id,reason:v.reason}));
   }
   case 'payment-reverse':{
    const r=activeRow(row);
    return propose('Pembatalan Pembayaran · '+r.id,detail('Unit',r.lot)+detail('Invoice',r.invoice)+detail('Jumlah',ui.currency(r.amount))+detail('Referensi',r.reference)+
      detail('Tanggal bayar',o.dateLabel(r.date))+reason(),v=>({id:r.id,reason:v.reason}));
   }
   case 'credit-void':{
    const r=activeRow(row);
    return propose('Pembatalan Prabayar · '+r.id,detail('Unit',r.lot)+detail('Sisa kredit',ui.currency(r.balance))+detail('Referensi',r.reference)+reason(),
      v=>({id:r.id,reason:v.reason}));
   }
   case 'charge-void':{
    const r=activeRow(row);
    if(r.invoice) throw Error('Layanan sudah terbit di '+r.invoice+'. Ajukan pembatalan invoice atau nota kredit.');
    return propose('Pembatalan Layanan · '+r.lot,detail('Layanan',r.label)+detail('Total',ui.currency(r.total))+detail('Sumber',r.source+' · '+r.reference)+reason(),
      v=>({id:r.id,period:r.period,reason:v.reason}));
   }
   case 'contract-void':{
    const r=activeRow(row);
    return modal('Batalkan Kontrak · '+r.lot,detail('Paket',r.packageName)+detail('Periode',o.dateLabel(r.start)+' – '+o.dateLabel(r.end))+contractNotice+reason('Alasan pembatalan (min. 5 karakter)'),
      expect(v=>o.voidContract(db,r.id,v.reason,actor,role),'Kontrak dibatalkan.'),'Batalkan Kontrak');
   }
   case 'utility-save':{
    const next=row&&!row.voided?row:o.utilityRateFor(db,period);
    return modal('Tarif Listrik, Air & PPN',month('period','Berlaku mulai',row?.period||period)+rupiah('electricity','Listrik / kWh',next?d.money(next.electricity):'')+
      rupiah('water','Air / m³',next?d.money(next.water):'')+
      rupiah('fixed','Beban tetap per bulan',d.money(next?.fixed||0))+rupiah('pju','PJU per bulan',d.money(next?.pju||0))+
      input('ppju','PPJU listrik (%)',String(next?.ppju||0).replace('.',','),{attrs:'inputmode="decimal"'})+
      input('ppn','PPN listrik & air (%)',String(next?.ppn||0).replace('.',','),{attrs:'inputmode="decimal"'})+
      '<p class="wide muted">Pilih PJU tetap atau PPJU persen atas biaya listrik. Jangan isi keduanya. Isi 0 untuk komponen yang tidak dikenakan. Tarif lama tetap tersimpan.</p>',
      expect(v=>o.saveUtilityRate(db,v,actor),'Tarif utilitas disimpan.'));
   }
   case 'utility-archive':{
    const r=activeRow(row);
    return modal('Arsipkan Tarif · '+o.periodLabel(r.period),detail('Listrik / kWh',ui.currency(r.electricity))+detail('Air / m³',ui.currency(r.water))+reason('Alasan'),
      expect(v=>o.archiveUtilityRate(db,r.id,v.reason,actor),'Tarif diarsipkan.'),'Arsipkan');
   }
   case 'pay-invoice':{
    const i=needRow(row), blocked=o.paymentBlock(i);
    if(blocked) throw Error(blocked);
    return modal('Catat Pembayaran · '+i.id,detail('Penerima',i.recipient)+detail('Sisa tagihan',ui.currency(o.outstanding(i)))+
     rupiah('amount','Jumlah dibayar')+dateField('date','Tanggal bayar',today())+
     input('reference','Referensi pembayaran','',required)+name('Petugas',actor),
     expect(v=>ui.model.pay(db,{...v,invoice:i.id},actor),'Pembayaran dicatat.'));
   }
   case 'import-csv':{
    modal('Pra-tinjau Impor CSV',field('csv','Pilih CSV dari Excel','<input type="file" name="csv" id="import-operations-csv" accept=".csv,text/csv" required>',true,true)+
      '<p class="wide muted" id="csv-preview" role="status">Periksa hasil sebelum menyimpan.</p>',async(_,form)=>{
       const f=form.get('csv');
       if(!f||f.size>500000) throw Error('Pilih CSV maksimal 500 KB.');
       const result=previewCSV(db,screen,await f.text(),actor,role);
       ui.replaceState(result.draft);
       return finish(result.count+' baris diimpor.');
      },'Terapkan CSV');
    const form=ui.dialog.querySelector('form'), button=form.querySelector('[type=submit]'), preview=form.querySelector('#csv-preview');
    button.disabled=true;
    let generation=0;
    form.elements.csv.addEventListener('change',async()=>{
      const waiting=++generation;
      button.disabled=true;
      try{
       const f=form.elements.csv.files[0];
       if(!f||f.size>500000) throw Error('Pilih CSV maksimal 500 KB.');
       const result=previewCSV(db,screen,await f.text(),actor,role);
       if(waiting===generation){preview.textContent=result.count+' baris valid. Terapkan CSV untuk menyimpan.';button.disabled=false;}
      }catch(e){if(waiting===generation)preview.textContent=e.message;}
    });
    return;
   }
   case 'template-csv':
    return ui.download('template-'+screen+'.csv',csvTemplate(screen));
  }
 };
}
