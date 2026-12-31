import {handoverScreens,handoverActions,handoverButtons} from './handover.mjs';
import {enableReports,usesReports,submitDepartment,departmentStatus} from './readiness.mjs';
import {startBuildingOptions,buildingRoles,practiceOverview,submissionPanel,submitDialog} from './readiness-ui.mjs';
import {createBuildingPractice} from './building-practice.mjs';
import {issueBuilding} from './monthly.mjs';
import {saveBon} from './bon.mjs';
import {submitReading} from './meter-entry.mjs';
import {createNormalPractice} from './normal-practice.mjs';
import {unitHome,unitMatches,unitResults,unitProfile,unitPersonActions,unitHandoverActions} from './unit-profile.mjs';
import {normalGuide,monthlyAction,refreshList} from './monthly-ui.mjs';
import {recordDeposits} from './bank.mjs';
import {issueMonthly,markDelivered,settleTransfer,asOf} from './monthly.mjs';
let profileLot='', unitReturn=null;
import {bonHome,bonPage,bonAction} from './bon-ui.mjs';
import {meterHome,meterPage,meterAction} from './meter-entry.mjs';
import {isBonItem,isParking,billingCycle} from './cycle.mjs';
let bonView={};
let monthView={lot:'',query:'',filter:'all'};
import {financePages,financeHome,financePage,financeAction} from './finance-ui.mjs';
import {invoicePrint,invoiceNumber} from './invoice-print.mjs';
import {syncCollections} from './collections.mjs';
import {caseHome,caseList,caseResults} from './case-list.mjs';
import {caseIntake} from './case-intake.mjs';
import {showCase} from './case-detail.mjs';
import {visibleCase} from './cases.mjs';
let casesView={filter:'active',query:'',page:1};
import * as d from './domain.mjs';
import * as operations from './operations.mjs';
import { createPractice, practiceGuide } from './practice.mjs';
import { operationsScreens, periodScreens, screenHints, caseSearch, operationHandler, stringifyCSV, csvRows, invoiceLines, invoiceTotals } from './operations-ui.mjs';
import { can, canOpen, denial, unitScreen } from './permissions.mjs';
import { roomCode, validRoom, savedRoom, rememberRoom, syncRoom } from './sync.mjs';
import { demoUsers, getDemoUser, chooseDemoUser, clearDemoUser } from './demo-login.mjs';
import { queues, deskSummary, setupHandover, handleHandover } from './desk.mjs';
import { billingControls, draftOpts } from './batch-ui.mjs';
import {setupReadOnly,readOnlyDetail} from './access-views.mjs';
import {reviewForm,reviewHistory} from './wo-review.mjs';
setupHandover(operationsScreens);
setupReadOnly(operationsScreens,periodScreens);
let batch={scope:'all',months:1};
const checkedLots=new Set();
const billingScreen=()=>screen==='ipl'||screen==='we';
let unitScope='building',focusQueue='', tower='', strFrom='', strTo='';
const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
import {readLocal,writeLocal,subscribeLocal} from './local-store.mjs';
import {isProof,storeProofs,loadProof} from './proofs.mjs';
const practiceKey = 'manhattan-pms2-practice-v25';
function seedDemo() {
  const data=operations.upgrade(d.seed());
  const actor='QA Demo', period=operations.currentPeriod(), date=d.dateJakarta();
  operations.saveUnit(data,{lot:'Q8A',owner:'QA Pemilik Queen',status:'Standard ready'},actor);
  operations.saveUnit(data,{lot:'P8A',owner:'QA Pemilik Prince',status:'Furnished ready'},actor);
  operations.saveHandover(data,{lot:'Q8A',complete:true,completed:date,checks:operations.handoverChecks},actor);
  const month=operations.monthBounds(period);
  operations.savePerson(data,{lot:'Q8A',kind:'Penyewa',name:'QA Penyewa Queen',start:month.start,end:month.end},actor);
  operations.saveMeter(data,{lot:'Q8A',period,date:billingCycle(period).meterDue,cycle:true,e0:'1900',e1:'2140',w0:'60',w1:'67'},'QA Engineering','eng');
  operations.saveMeter(data,{lot:'P8A',period,date:billingCycle(period).meterDue,cycle:true,e0:'600',e1:'3800',w0:'25',w1:'31'},'QA Engineering','eng');
  return data;
}
async function readWorkspace(code){
  const result=code?await syncRoom(code):await readLocal();
  return {revision:result.revision,state:enableReports(operations.upgrade(result.state??seedDemo()))};
}
const practiceUsers=demoUsers;
function readPractice(){
  try{
    const saved=JSON.parse(sessionStorage.getItem(practiceKey));
    if(saved?.practice?.cases&&saved.practice.period&&Array.isArray(saved.units)) return saved;
  }catch{ /* Ordinary mode stays available if the training tab has no saved data. */ }
  return null;
}
const restoredPractice=readPractice();
let practiceMode=Boolean(restoredPractice), workspaceVersion=0, practiceLot='';
let room=savedRoom(),revision=0,persisting=false,loadingRoom=false,loadError='',pendingDevice=0;
let db;
if(restoredPractice)db=operations.upgrade(restoredPractice);
else{
  app.innerHTML='<main class="workspace"><p class="notice" role="status">Membuka data Manhattan…</p></main>';
  try{({state:db,revision}=await readWorkspace(room));}
  catch(error){loadError=error.message;db={};}
}
let user=practiceMode?practiceUsers.find(u=>u.role===db.practice.role)||null:getDemoUser();
let screen=practiceMode?(db.practice.building&&({hk:'bons',eng:'readings',fin:'monthly'})[user?.role]||'practice'):'home', selected='', page=1, size=25;
if(screen==='monthly')monthView.filter='held';
let filters = {}, quick = '', message = '', isError = false, period = db.practice?.period||operations.currentPeriod();
const storageState=()=>practiceMode?'Latihan · tab ini':(room?'Ruang bersama':'Perangkat ini')+' · versi '+revision;

let year = d.dateJakarta().slice(-4), from = '', until = '';
const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const E = escape;
const tonight = () => d.dateJakarta();
const btn = (name, text, icon = '', extra = '') => `<button type="button" class="button ${extra}" data-action="${name}">${icon ? `<span aria-hidden="true">${icon}</span> ` : ''}${E(text)}</button>`;
const customer = [
  ['items','Katalog Barang & Jasa'], ['open','Tenant Request Belum Selesai'], ['done','Tenant Request Selesai'],
  ['wo','Work Order'], ['closed','Work Order Close'], ['report','Work Order Report'],['referrals','Rujukan Developer/CR'],
];
const tenancy = [['lot-type','Lot Type'],['active','Active Tenant'],['inactive','Inactive Tenant'],['owners','Ownership History'],['renters','Penyewa']];
const handoverCs = [['invite','Handover Invitation'],['str','Serah Terima'],['invite3','Invitation 3x'],['checklist','Checklist Unit'],['handover-report','Handover Report']];
const handoverEng = [['handover-list','List Handover Unit']];
const hk=[['bons','Bon layanan'],['hk-contracts','Kontrak']];
const master=[['items','Katalog Barang & Jasa'],['unit-rates','IPL & SF per Unit'],['utility-rates','Tarif Listrik, Air & PPN']];
const debtor = [['enquiries','Saldo Penghuni'],['approvals','Persetujuan GM'],['accounts','Debtor Account'],['debtor','Daftar Invoice'],['payments','Riwayat Pembayaran'],['credit-notes','Nota Kredit']];
const ar = [['readings','Catat meter'],['utilities','Tagihan Utilitas'],['meters','Pembacaan Meter'],['ipl','Generate Invoices IPL SF'],['we','Generate Invoice WE'],['drafts','Daftar Draf'],['charges','Layanan Tambahan'],['credits','Prabayar IPL/SF']];
const tableId = row => String(row.id ?? row.code ?? row.lot);
const titleFor = Object.fromEntries([['home','Home'],['unit','Ringkasan unit'],['cases','Permintaan penghuni'],...financePages,...customer,...tenancy,...handoverCs,...handoverEng,...debtor,...ar,...hk,...master.slice(1)]);
const group = (label, all) => { const entries=all.filter(([id])=>canOpen(user.role,id)); return !entries.length?'':`<div class="menu-group"><button type="button" class="menu-trigger" aria-expanded="false">${E(label)} <span aria-hidden="true">▾</span></button><div class="dropdown">${entries.map(([id,title])=>`<button type="button" data-screen="${id}"${id===screen?' aria-current="page"':''}>${E(title)}</button>`).join('')}</div></div>`; };
const counter = (screen, label, count,queue='') => `<button data-queue="${queue}" type="button" class="counter" data-screen="${screen}">${label} <span class="badge">${count ?? '—'}</span></button>`;
const pending = () => db.orders.filter(o=>!o.closing);
const requests = (done = false) => db.requests.filter(r=>!r.direct&&visibleCase(r,user.role)&&(r.status===d.statuses[3])===done);
const current = () => {
  const id=selected||(billingScreen()&&checkedLots.size===1?[...checkedLots][0]:'');
  return id?getRows().find(r=>tableId(r)===id):undefined;
};
const tone = status => ({ [d.statuses[0]]:'awaiting',[d.statuses[1]]:'review',[d.statuses[2]]:'progress',[d.statuses[4]]:'review',[d.statuses[3]]:'done',Pending:'review' }[status] || 'review');
const badge = status => `<span class="status ${tone(status)}">${E(status)}</span>`;
const safeAttachment = f => typeof f?.data === "string" && /^data:(?:image\/(?:png|jpeg|gif|webp)|application\/(?:pdf|octet-stream)|text\/plain);base64,[a-z0-9+/=]+$/i.test(f.data);
const attach = file => isProof(file)?`<button type="button" class="file-link" data-proof="${E(JSON.stringify(file))}">${E(file.name)}</button>`:safeAttachment(file) ? `<a class="file-link" download="${E(file.name)}" href="${E(file.data)}">${E(file.name)}</a>` : E(file?.name || file || '—');
const managesUnits=()=>canOpen(user?.role,'unit');
const unitDirectory=()=>screen==='str'&&managesUnits();
const peopleDirectory=()=>['active','inactive','owners','renters'].includes(screen)&&managesUnits();
const directoryTitle=()=>unitDirectory()?'Unit &amp; STR':titleFor[screen];
function shell(content) {
  const hkOnly=user?.role==='hk';
  const practiceBanner=practiceMode?`<div class="practice-banner"><div><strong>MODE LATIHAN</strong><span>Data fiktif · ${E(db.practice.building?'308 unit · Invoice '+operations.dateLabel(db.practice.building.day):db.practice.normal?'Simulasi tagihan '+operations.dateLabel(db.practice.normal.day):db.practice.period)} · tersimpan di tab ini</span></div>
    ${db.practice.building&&user?buildingRoles(user.role):''}<div class="practice-actions">${user?btn('practice-guide','Panduan Latihan','')+
      (db.practice.normal?btn('practice-reset','Ulangi latihan')+(['cs','hk','eng'].includes(user.role)?'<button type="button" data-normal-role="fin" data-normal-lot="'+E(profileLot||db.practice.normal.lot)+'">Kembali ke Finance</button>':''):btn('practice-reset','Acak Ulang','↻')):''}${btn('practice-exit','Keluar Mode Latihan','↪')}</div></div>`:'';
  const navigation=user?`<nav class="menu" id="main-menu" aria-label="Menu utama"><button type="button" class="menu-trigger" data-screen="home"${screen==='home'?' aria-current="page"':''}>Home</button>
    <button type="button" class="menu-trigger" data-screen="cases"${screen==='cases'?' aria-current="page"':''}>Permintaan penghuni</button>
    ${managesUnits()?'<button type="button" class="menu-trigger" data-screen="str"'+(screen==='str'||screen==='unit'?' aria-current="page"':'')+'>Unit &amp; STR</button>':''}
    ${group('Finance',financePages)}${group('Tenancy Management',tenancy)}${group('Customer Services',customer)}${group(managesUnits()?'Dokumen STR':'Serah Terima Unit',[...handoverCs,...handoverEng].filter(([id])=>id!=='str'||!managesUnits()))}
    ${group('Housekeeping',hk)}${user.role==='master'?group('Master Data',master):''}${group('Debtor',debtor)}${group('Account Receivable',ar)}</nav>`:'';
  app.innerHTML = `<header class="site-header"><div class="brand"><div class="brand-mark" aria-hidden="true">M</div><div><div class="eyebrow"><span>MANAJEMEN PROPERTI · </span>DEMO 2.12.1</div><strong>Manhattan Condominium Medan</strong></div></div>${user ? `<button type="button" class="menu-toggle" data-action="menu-toggle" aria-expanded="false" aria-controls="main-menu"><span aria-hidden="true">☰</span> Menu</button><div class="header-actions"><div class="header-counters">${hkOnly?'':counter('wo',user.role==='cs'?'WO tim CS':user.role==='eng'?'WO Engineering':'WO Pending',pending().filter(queues(user.role).pending.match).length,'pending')}${user.role==='cs'?counter('renters','Sewa berakhir',db.people.filter(r=>r.kind==='Penyewa'&&queues(user.role).expired.match(r)).length,'expired'):''}</div><div class="header-tools"><span class="user-chip">${E(user.name)}</span>${practiceMode?'':btn('building-enter','Latihan 308 unit','')+btn('practice-enter','Latihan Q7A','')+btn('advanced-enter','Lanjutan','')+btn('open-room',room?'Ruang bersama':'Sinkronisasi','↔')}${btn('logout',practiceMode?'Ganti Peran':'Keluar','↪')}</div></div>` : ''}</header>${navigation}${practiceBanner}<main class="workspace">${content}</main><footer class="site-footer"><strong>Manhattan PMS v2.12.1 · Demo</strong><span id="storage-state" role="status">${E(storageState())}</span><span>Gunakan data fiktif. Demo tidak mengirim pesan kepada penghuni.</span></footer><section class="print-sheet" id="print-sheet" aria-label="Cetakan" hidden></section>`;
}
const col = (label, value, html, extra) => ({ label, value, html, ...extra });
const val = key => o => o[key];
// Phones show the record number under the unit, so the pinned column identifies the row on its own.
const unitCell = r => `<span class="cell-key">${E(r.lot)}</span><small class="cell-sub">${E(r.id)}</small>`;
const requestStep = r => r.id.startsWith('CR')?r.status:d.isReferral(db,r)?'Rujuk ke Developer/CR':r.closedDate?'Selesai':r.status===d.statuses[4]?'CS · Konfirmasi penghuni':r.woId?'WO '+r.woId:r.dept?'CS · Buat WO':r.verifiedDate?'CS · Pilih tujuan':'CS · Verifikasi';
const woLink = r => r.woId?`<button type="button" data-open-wo="${E(r.woId)}">${E(r.woId)}</button>`:'—';
const reqCols = [
  col('No. Complain',val('id')),col('Tgl Laporan',val('date')),col('No. Unit',val('lot'),unitCell),col('Nama Pelapor',val('name')),
  col('Status Pelapor',val('reporter')),col('Sales / Agent',val('agent')),col('Kategori',val('category')),col('Pelaporan Via',val('via')),
  col('Isi Laporan',val('description')),col('Bersurat?',r=>r.letter?'Ya':'Tidak'),col('Lampiran',r=>r.attachment?.name),
  col('Tgl Verifikasi',val('verifiedDate')),col('Diverifikasi Oleh',val('verifiedBy')),col('Tujuan WO',val('dept')),
  col('Status',val('status'),r=>badge(r.status)+(!r.woId?'<small class="next-step">'+E(requestStep(r))+'</small>':'')),col('No. WO',val('woId'),woLink),col('Tindak lanjut',requestStep),col('Ditutup Oleh',val('closedBy')),col('Tgl Selesai',val('closedDate')),
];
const crCols=[col('No. Rujukan',val('id')),col('No. Unit',val('lot')),col('Status',val('status')),
  col('Tgl Laporan',val('date')),col('Pelapor',val('name')),col('Kategori',val('category')),col('Uraian',val('description')),
  col('Dicatat oleh',val('recordedBy')),col('PIC Developer/CR',r=>r.resolution?.contact),col('Diterima',r=>r.resolution?.date),
  col('Catatan',r=>r.resolution?.note),col('Dikonfirmasi oleh',r=>r.resolution?.actor),col('No. Complain asal',val('sourceId'))];
const orderCols = [
  col('EX/IN',val('type')),col('No. Complain',val('requestId')),col('No. WO',val('id')),col('Jenis WO',val('category')),
  col('Sub Jenis WO',val('subCategory')),col('Tanggal',val('date')),col('Estimasi Selesai',val('estimated')),col('No. Unit',val('lot'),unitCell),
  col('Nama',val('name')),col('Uraian',val('description')),col('Status',o=>o.awaitingConfirmation?d.statuses[4]:o.status,o=>badge(o.awaitingConfirmation?d.statuses[4]:o.status)),
  col('Durasi',o=>d.duration(o).text),col('Durasi Bln',o=>d.duration(o).month),col('Diminta Oleh',val('requestBy')),
  col('Pelaporan Via',val('via')),col('Departemen',val('dept'),o=>workAction(o,'department',o.dept)),
  col('Petugas',o=>o.staff.join(', '),o=>workAction(o,'assign',o.staff.join(', ')||'Tambah petugas')),
  col('Item & Service',o=>o.lines.filter(i=>!i.removed).map(i=>i.description).join(', '),o=>{
    const label=o.lines.filter(i=>!i.removed).map(i=>i.description).join(', ');
    return workAction(o,'lines',label||'Tambah item');
  }),
];
const closeCols = [...orderCols,
  col('Mulai Kerja',o=>o.closing&&o.closing.startDate+' '+o.closing.startTime),
  col('Ditutup',o=>o.closing&&o.closing.closeDate+' '+o.closing.closeTime),
  col('Petugas Penutupan',o=>o.closing?.by),col('Tindakan',o=>o.closing?.action),
];
const itemCols = [col('Kode',val('code')),col('Deskripsi',val('description')),
  col('Harga',i=>i.ratesByType?'Per tipe unit':d.money(i.price),null,{csv:i=>i.ratesByType?'Per tipe unit':i.price}),col('Kelompok',i=>i.group||d.priceGroups[0]),
  col('Satuan',i=>i.quantityUnit||'kali'),col('Kuota',val('quota')),col('Status',i=>i.active===false?'Nonaktif':'Aktif')];
function getRows() {
  switch(screen) {
    case 'items': return db.items;
    case 'open': return requests();
    case 'referrals':return db.referrals||[];
    case 'done': return requests(true);
    case 'wo': return pending();
    case 'closed': return db.orders.filter(o=>o.closing?.closeDate?.slice(-4)===year);
    case 'report': {
      const low=d.dateKey(from), high=d.dateKey(until);
      return db.orders.filter(o=>(!low||d.dateKey(o.date)>=low)&&(!high||d.dateKey(o.date)<=high));
    }
    default: return operationsScreens[screen]?.rows(db,period,batch) || [];
  }
}
const toolbarFor = {
  items:[['item-add','Tambah','＋'],['item-edit','Ubah','✎'],['import-csv','Impor CSV','↑'],['template-csv','Template CSV','↓']],
  open:[['request-add','Input','＋'],['request-view','Lihat','◉'],['verify','Verifikasi','✓'],['to-eng','WO TO ENG','↗'],['to-cs','WO TO CS','↗'],['create-wo','BUAT WO','＋'],['review-wo','Konfirmasi Penghuni','✓']],
  referrals:[['request-view','Lihat','◉'],['resolve-referral','Catat Konfirmasi','✓']],
  done:[['request-view','Lihat','◉']],
  wo:[['wo-add','Tambah','＋'],['wo-edit','Ubah','✎'],['reply','Balas Request','↩'],['assign','Tugaskan Petugas','♙'],['lines','Item & Service','▤'],['close','Tutup WO','✓'],['print','Cetak WO','▧']],
  closed:[['wo-view','Lihat','◉'],['print','Cetak WO','▧'],['print-completion','Cetak Penutupan','▧']],
  report:[['wo-view','Lihat','◉'],['print','Cetak WO','▧'],['export','Unduh CSV','↓']],
};
const isRequest = () => ['open','done'].includes(screen);
const sourceColumns = () => {
  if(screen==='ipl'&&batch.scope!=='all'){
    const hide=batch.scope==='ipl'?['Listrik','Air','Beban tetap','PJU','PPN','Layanan (OT)']:
      ['IPL','SF','Kredit IPL','Kredit SF','Listrik','Air','Beban tetap','PJU','PPN','Tarif SF/m²','Tarif IPL/m²','Luas m²','Jumlah bulan'];
    return operationsScreens.ipl.columns.filter(c=>!hide.includes(c.label));
  }
  return operationsScreens[screen]?.columns || (screen==='referrals'?crCols:screen==='items'?itemCols:isRequest()?reqCols:['closed','report'].includes(screen)?closeCols:orderCols);
};
// On screen the columns people act on come first and stay pinned; CSV files keep the original order.
const leading = {open:['No. Unit','Status','Aksi','No. Complain','No. WO'],done:['No. Unit','Status','No. Complain','No. WO'],
  wo:['No. Unit','Status','No. WO','Petugas','Item & Service','Departemen'],closed:['No. Unit','Status','No. WO'],report:['No. Unit','Status','No. WO']};
const actionColumn = {label:'Aksi',value:()=>'',html:r=>rowActionButtons(r),actions:true};
const handoverGrid=()=>handoverScreens.includes(screen);
const columns = () => {
  const all=[...(inlineActions()?[actionColumn]:[]),...sourceColumns()];
  if(handoverGrid()||peopleDirectory()){
    const number=all.findIndex(c=>c.label==='No. Unit');
    all[number]={...all[number],html:r=>managesUnits()?
      '<button class="str-lot" type="button" data-unit-open="'+E(r.lot)+'" data-unit-row="'+E(tableId(r))+'" aria-label="Buka unit '+E(r.lot)+'">'+E(r.lot)+'</button>':
      '<button class="str-lot" type="button" data-str-action="handover-view" data-str-lot="'+E(r.lot)+'" aria-label="Rincian unit '+E(r.lot)+'">'+E(r.lot)+'</button>'};
  }
  if(handoverGrid()){
    const status=all.findIndex(c=>c.label==='Status');
    all[status]={...all[status],html:r=>'<span class="str-status'+(r.str?' complete':'')+'">'+(r.str?'Sudah STR':'Menunggu')+'</span>'};
    all.unshift({label:'Tindakan',value:()=>'',actions:true,html:r=>'<div class="str-actions">'+handoverButtons(screen,r,user.role,E)+'</div>'});
    // Keep the working list short. Full detail stays in Rincian, reports and CSV.
    if(screen==='str'){
      const order=['No. Unit','Status','Tindakan','Pemilik','Checklist','Tgl STR','Undangan','PPJB','AJB'];
      return order.map(label=>all.find(c=>c.label===label)).filter(Boolean);
    }
  }
  if(billingScreen()&&allows('issue-month')){
    const unitIndex=all.findIndex(c=>c.label==='No. Unit');
    all[unitIndex]={...all[unitIndex],html:r=>'<span class="lot-mark"><input type="checkbox" data-pick-lot="'+E(r.lot)+'" aria-label="Pilih '+E(r.lot)+'" '+(checkedLots.has(r.lot)?'checked ':'')+(!r.draftId&&r.state!=='Siap'?'disabled ':'')+'>'+E(r.lot)+'</span>'};
  }
  if(!all.some(c=>c.label==='No. Unit')) return all;
  const first=(leading[screen]||['No. Unit','Status']).map(label=>all.find(c=>c.label===label)).filter(Boolean);
  return [...first,...all.filter(c=>!first.includes(c))];
};
const pinned = (c,i) => i===0?'pin pin-unit':c.label==='Status'&&i===1?'pin pin-status':c.actions&&i===2?'pin pin-actions row-actions':c.actions?'row-actions':'';
const pinClass = (c,i,all) => all[0].label==='No. Unit'&&pinned(c,i)?` class="${pinned(c,i)}"`:'';
const rowScreens = new Set(['items','referrals','open','done','wo','closed','report']);
// Keep the original unit CSV schema and authorization separate from the read-only STR report.
const operationScreen=action=>unitDirectory()&&['template-csv','import-csv'].includes(action)?'lot-master':screen;
const allows = (action,order) => can(user?.role,action,{screen:operationScreen(action),order});
const toolbar = () => {
  // The unit number opens the whole record. Keep the footer for bulk tools and printing.
  const tools=unitDirectory()?
    [['print-handover','Cetak STR','▧'],['import-csv','Impor unit','↑'],['template-csv','Template unit','↓']]:
    toolbarFor[screen]||operationsScreens[screen]?.toolbar||[];
  return [...tools,...(screen==='report'?[]:[['export-grid','Unduh CSV','↓']])].filter(([action])=>allows(action));
};
const screenIntro = {
  ipl:'Periksa unit dan jumlah, lalu Generate. Pilih satu draf untuk Terbitkan & cetak, atau Post untuk menerbitkan beberapa unit sekaligus.',
  we:'Periksa pembacaan, lalu Generate. Pilih satu draf untuk Terbitkan & cetak.',
  referrals:'Laporan sebelum STR. Catat konfirmasi setelah Developer/CR menerima laporan. Demo tidak mengirim pesan.',
  items:'Daftar harga barang dan jasa untuk Work Order.',open:'Untuk semua departemen dan eskalasi GM, buka Permintaan penghuni. Daftar ini khusus alur WO. Verifikasi dan teruskan laporan. Setelah WO selesai, hubungi penghuni dan pilih Konfirmasi Penghuni untuk menutup atau membuka ulang.',
  enquiries:'Hanya baca. Cari nomor unit atau nama, lalu pilih Rincian saldo untuk melihat tagihan yang masih terbuka.',
  utilities:'Pilih periode untuk memeriksa pemakaian dan biaya air serta listrik per unit. Tidak termasuk IPL, SF, layanan atau saldo debitur.',
  approvals:'Pilih pengajuan untuk memeriksa alasan dan dampaknya. Hanya GM (Master) yang dapat menyetujui atau menolak. Peran dalam demo ini dapat diganti.',
  done:'Riwayat laporan WO selesai. Sejak v2.5.3, laporan penghuni memerlukan konfirmasi TR setelah pekerjaan selesai.',wo:'Kelola WO eksternal dan internal hingga selesai.',
  closed:'Cari WO yang sudah ditutup berdasarkan tahun penutupan.',report:'Tampilkan WO berdasarkan tanggal pembuatan dan unduh sebagai CSV.',
};
function unitScopeControl(){
  if(!handoverGrid()||focusQueue)return '';
  const choices=[['building','Queen & Prince'],['done','Sudah STR'],['open','Belum STR']];
  if(db.units.some(u=>!u.tower))choices.push(['sample','Contoh lama']);
  return '<label class="unit-scope">Daftar<select id="unit-scope">'+choices.map(([key,label])=>
    '<option value="'+key+'"'+(key===unitScope?' selected':'')+'>'+label+'</option>').join('')+'</select></label>';
}
function inUnitScope(row){
  if(!handoverGrid()||focusQueue)return true;
  if(unitScope==='sample')return !row.tower;
  return !!row.tower&&(unitScope==='building'||!!row.str===(unitScope==='done'));
}
function grid() {
  const hint=handoverGrid()?(allows('unit-edit')?
    ({str:'Cari nomor unit, pemilik, penghuni atau keluarga. Pilih nomor unit untuk membuka profil.',
      'handover-report':'Pilih nomor unit untuk membuka profil lengkap. Perubahan tersimpan di Unit & STR.',
      checklist:'Simpan checklist bertahap. Untuk unit yang sudah diserahterimakan, gunakan Ubah STR.'}[screen]||screenHints[screen]):
    'Pilih nomor unit untuk melihat rincian serah terima.'):(screenIntro[screen]||screenHints[screen]||'');
  const reportFilter = screen==='handover-report'?`<form class="report-filter" id="str-form"><label>Tower<select name="tower"><option value="">Semua</option>${['Queen','Prince'].map(t=>'<option '+(tower===t?'selected':'')+'>'+t+'</option>').join('')}</select></label>${dateField('from','STR dari',operations.dateLabel(strFrom),false)}${dateField('until','STR sampai',operations.dateLabel(strTo),false)}<button class="button primary">Tampilkan</button></form>`:periodScreens.includes(screen)||unitDirectory() ? '<label>'+(unitDirectory()?'Periode tarif':'Periode')+' <input id="screen-period" type="month" value="'+E(period)+'"></label>'+(billingScreen()?billingControls(screen,batch):'') : screen==='report' ? `<form class="report-filter" id="range-form">${dateField('from','Dari tanggal',from,false)}${dateField('until','Sampai tanggal',until,false)}<button class="button primary">Tampilkan</button></form>` : screen==='closed' ? `<form class="report-filter" id="year-form"><label>Tahun penutupan <select id="year" name="year">${[...new Set([tonight().slice(-4),year,...db.orders.flatMap(o=>o.closing?[o.closing.closeDate.slice(-4)]:[])])].sort().reverse().map(y=>`<option${y===year?' selected':''}>${E(y)}</option>`).join('')}</select></label><button class="button primary">Tampilkan</button></form>` : '';
  const pager = pagerControls();
  const label = ['items','unit-rates','utility-rates'].includes(screen)?'MASTER DATA':screen==='hk-contracts'?'HOUSEKEEPING':
    tenancy.some(([id])=>id===screen)?'TENANCY MANAGEMENT':[...ar,...debtor].some(([id])=>id===screen)?'FINANCE':
    screen in operationsScreens?'SERAH TERIMA UNIT':'CUSTOMER SERVICES';
  return `<section class="panel"><div class="panel-title"><div><div class="section-kicker">${label}</div><h1>${directoryTitle()}</h1><p>${hint}</p></div><span class="table-count" id="table-count"></span></div><div class="table-tools"><label>Cari <input type="search" id="smart-search" placeholder="${unitDirectory()?'Nomor unit atau nama':handoverGrid()?'Unit, tower, pemilik':'Unit, nama, TR, WO'}" value="${E(quick)}"></label>${unitScopeControl()}${reportFilter}${focusQueue?'<strong class="queue-label">'+E(queues(user.role)[focusQueue].title)+'</strong>':''}<button type="button" data-screen="${E(screen)}">Hapus filter</button><span class="scroll-hint">Geser tabel →</span></div><div class="inline-alert" id="message" role="status" hidden></div><div class="grid-scroll" tabindex="0" aria-label="Tabel ${directoryTitle()}"><table class="data-grid${handoverGrid()?' str-grid':''}${screen==='str'?' str-work':''}"><thead><tr>${columns().map((c,i,all)=>`<th scope="col"${pinClass(c,i,all)}>${c.label}</th>`).join('')}</tr><tr class="filter-row">${columns().map((c,i,all)=>`<th${pinClass(c,i,all)}>${c.actions?'':`<input aria-label="Filter ${c.label}" data-filter="${i}" size="5" placeholder="Filter" value="${E(filters[i]??'')}">`}</th>`).join('')}</tr></thead><tbody id="rows"></tbody></table></div><div class="grid-footer"><div class="toolbar">${toolbar().map(([id,label,icon],i)=>btn(id,label,icon,i===0?'primary':'')).join('')}</div>${pager}</div></section>`;
}
const pagerControls=()=>`<div class="pager"><label>Baris <select id="size" aria-label="Ukuran halaman">${[10,25,50,100,150,250].map(n=>`<option${n===size?' selected':''}>${n}</option>`).join('')}</select></label><button type="button" data-action="first" aria-label="Halaman pertama">«</button><button type="button" data-action="prev" aria-label="Halaman sebelumnya">‹</button><span id="page-info"></span><button type="button" data-action="next" aria-label="Halaman berikutnya">›</button><button type="button" data-action="last" aria-label="Halaman terakhir">»</button></div>`;
function filtered(){
  const focus=queues(user.role)[focusQueue], cols=columns();
  const units=unitDirectory()&&quick.trim()?new Set(unitMatches(db,quick).map(u=>u.lot)):null;
  return getRows().filter(r=>inUnitScope(r)&&(!focus||focus.match(r))&&
    (screen!=='handover-report'||((!tower||r.tower===tower)&&(!strFrom||r.strDate>=strFrom)&&(!strTo||r.strDate&&r.strDate<=strTo)))&&
    (units?units.has(r.lot):searchRow(r))&&cols.every((c,i)=>String(c.value(r)??'').toLowerCase().includes((filters[i]??'').toLowerCase())));
}
function searchRow(row) {
 if (!quick) return true;
 return caseSearch(row,columns(),db,quick);
}
const inlineActions=()=>screen==='open'&&allows('create-wo');
const workAction=(order,action,label)=>screen==='wo'&&allows(action,order)
  ? `<button type="button" class="button row-action row-cell-button" data-action="row-${action}" data-row-id="${E(order.id)}">${E(label||'—')}</button>`
  : E(label||'—');
const rowActionButtons = r => r.status===d.statuses[4]?'<button type="button" class="button row-action" data-action="review-wo" data-row-id="'+E(r.id)+'">Konfirmasi Penghuni</button>':d.isReferral(db,r)?'<button type="button" class="button row-action" data-action="refer-old" data-row-id="'+E(r.id)+'">Rujuk ke Developer/CR</button>':r.woId?woLink(r):[['to-eng','WO TO ENG'],['to-cs','WO TO CS'],['create-wo','BUAT WO']]
  .map(([id,label]) => `<button type="button" class="button row-action" data-action="${id}" data-row-id="${E(r.id)}">${E(label)}</button>`).join('');
function rows() {
  const target=document.querySelector('#rows');
  if (!target) return;
  const all=filtered(), pageSize=size, pages=Math.max(1,Math.ceil(all.length/pageSize));
  page=Math.min(page,pages);
  if(billingScreen()){
    const eligible=new Set(all.filter(r=>r.draftId||r.state==='Siap').map(r=>r.lot));
    for(const l of checkedLots)if(!eligible.has(l))checkedLots.delete(l);
  }
  if(!all.some(r=>tableId(r)===selected)) selected='';
  target.innerHTML=all.slice((page-1)*pageSize,page*pageSize).map(r=>{
    const id=tableId(r);
    return `<tr data-id="${E(id)}" tabindex="0" aria-selected="${id===selected}">${columns().map((c,i,all)=>`<td title="${E(c.value(r)??'')}"${pinClass(c,i,all)}>${c.html?c.html(r):E(c.value(r)??'—')}</td>`).join('')}</tr>`;
  }).join('') || `<tr><td class="empty-table" colspan="${columns().length}">Tidak ada data yang cocok.</td></tr>`;
  document.querySelector('#table-count').textContent=`${all.length} data`+(billingScreen()&&checkedLots.size?' · '+checkedLots.size+' dipilih':'');
  const info=document.querySelector('#page-info');
  if(info){
    const first=all.length?(page-1)*pageSize+1:0;
    info.textContent=`${first}–${Math.min(page*pageSize,all.length)} dari ${all.length} · ${page}/${pages}`;
    app.querySelector('[data-action=first]').disabled=page===1;
    app.querySelector('[data-action=prev]').disabled=page===1;
    app.querySelector('[data-action=next]').disabled=page>=pages;
    app.querySelector('[data-action=last]').disabled=page>=pages;
  }
  const alert=document.querySelector('#message');
  alert.hidden=!message;
  alert.textContent=message;
  alert.dataset.error=String(isError);
  syncScrollHint();
}
function syncScrollHint() {
  const grid=document.querySelector('.grid-scroll');
  const hint=document.querySelector('.scroll-hint');
  if(grid&&hint) hint.hidden=grid.scrollWidth<=grid.clientWidth+1;
}
function practiceBill(){
  return db.invoices.find(i=>i.id===db.practice.cases.overdue&&!i.voided);
}
function practicePage(){
  if(db.practice.building)return practiceOverview(db,user.role);
  if(db.practice.normal)return normalGuide(db,user.role,E);
  const sample=practiceBill();
  const dispute=sample&&db.requests.find(r=>r.invoiceId===sample.id&&r.kind==='dispute');
  const example=dispute&&visibleCase(dispute,user.role)
    ?'<button type="button" data-case-id="'+E(dispute.id)+'">Buka keberatan tagihan · '+E(dispute.id)+'</button>'
    :sample&&user.role==='cs'?btn('practice-dispute','Coba keberatan tagihan'):'';

  const guide=practiceGuide(db,user.role);
  const completed=guide.steps.filter(s=>s.done||s.checked).length;
  return `<section class="panel"><div class="panel-title practice-heading"><div><div class="section-kicker">PANDUAN LATIHAN</div>
    <h1>${E(guide.title)}</h1><p>${E(guide.priority)}</p></div><span class="table-count">${completed} dari ${guide.steps.length} langkah</span></div>
    <div class="practice-intro"><p>Kasus Q7A dimulai di Customer Service, lalu Engineering, konfirmasi penghuni oleh CS, dan Finance. Kembali ke Panduan Latihan untuk berpindah peran di tab ini. Data latihan terpisah dari ruang bersama.</p>
    <div class="practice-roles" aria-label="Peran latihan">${practiceUsers.map(u=>`<button type="button" class="button" data-action="login-${u.role}" aria-pressed="${user.role===u.role}">${E(u.label)}</button>`).join('')}</div></div>
    ${example?'<div class="notice">'+example+' Mulai dari TR, lalu pilih Finance untuk melaporkan hasil dan kembali ke TR untuk konfirmasi. Jika perlu, eskalasi ke Master.</div>':''}
    <ol class="practice-list">${guide.steps.map(s=>`<li class="${s.id.startsWith('alur-')?'linked':''}"><div><h2>${E(s.title)}</h2>
      ${s.query?`<p class="practice-ref">${E(s.query)}</p>`:''}<p>${E(s.detail)}</p></div>
      <div class="practice-step-actions"><button type="button" class="button primary" ${s.blocked?'disabled':''} data-practice-step="${E(s.id)}">Buka ${E(titleFor[s.screen])}</button>
      ${s.done?'<span class="status done">✓ Selesai</span>':s.blocked?'<small>Menunggu langkah sebelumnya</small>':s.id.startsWith('alur-')&&!['alur-unit','alur-saldo'].includes(s.id)?'<small>Otomatis saat tersimpan</small>':`<label class="check-option practice-check"><input type="checkbox" data-practice-check="${E(s.id)}" ${s.checked?'checked':''}> Tandai selesai</label>`}</div>
    </li>`).join('')}</ol></section>`;
}
function home() {
  if(user.role==='hk') return '<section class="panel">'+bonHome(financeContext())+caseHome(db,user.role,E)+'</section>'+(practiceMode?practicePage():'');
  const roleName={master:'Ringkasan GM',cs:'Customer Service',eng:'Engineering',fin:'Finance'}[user.role];
  return `<section class="panel"><div class="panel-title"><div><div class="section-kicker">HOME · ${E(tonight())}</div><h1>${E(roleName)}</h1><p>Pilih angka untuk membuka daftar terkait.</p></div>
  ${canOpen(user.role,'unit')?'':'<label class="home-search">Cari Unit / Penghuni <input type="search" id="home-search" placeholder="Q 7A, Queen, atau nama"><span id="home-results" aria-live="polite"></span></label>'}</div>
  ${unitHome(db,user.role,E)}${bonHome(financeContext())}${meterHome(financeContext())}
  ${['fin','master'].includes(user.role)?financeHome(db,period):''}${caseHome(db,user.role,E)}${deskSummary(db,user.role,period,operationsScreens,E)}</section>`;
}
function render() {
  if(loadError){
    app.innerHTML='<main class="workspace"><section class="login-panel"><h1>Data belum dapat dibuka</h1><p role="alert">'+E(loadError)+'</p><p>Tidak ada data yang diganti. Periksa koneksi atau izin penyimpanan lalu coba lagi.</p>'+
      btn('retry-storage','Muat ulang','','primary')+(room?btn('open-device','Buka data perangkat'):'')+'</section></main>';return;
  }
  if (!user) { shell(`<section class="login-panel"><div class="section-kicker">MANHATTAN PMS V2.12.1</div><h1>Masuk ke demo</h1><p>Demo publik dengan pilihan peran simulasi. Gunakan data fiktif saja.</p>${practiceMode?'':startBuildingOptions()}<div class="login-actions">${practiceMode?'':btn('start-normal','Latihan bulanan Q7A','','primary')+btn('start-case','Latihan lanjutan · keluhan dan koreksi')}</div><div class="login-actions">${(practiceMode?practiceUsers:demoUsers).map(u=>btn('login-'+u.role,'Masuk sebagai '+u.label,'',u.role==='cs'?'primary':'')).join('')}</div></section>`); return; }
  if(['cs','fin','master'].includes(user.role))syncCollections(db);
  const alert=message?'<p class="inline-alert" id="message" role="status" data-error="'+isError+'">'+E(message)+'</p>':'';
  if(['bons','readings'].includes(screen)&&canOpen(user.role,screen)){
    const ui=financeContext();
    shell(alert+submissionPanel(ui,screen==='bons'?'hk':'eng')+(screen==='bons'?bonPage:meterPage)(ui));return;
  }
  if(screen==='unit'&&canOpen(user.role,'unit')){
    shell(alert+unitProfile(db,profileLot,user.role,E,db.practice?.period||operations.currentPeriod(),unitReturn?.screen==='str'?unitReturn.period:undefined));
    return;
  }
  if(financePages.some(([id])=>id===screen)){
    shell((message?'<p class="inline-alert" id="message" role="status" data-error="'+isError+'">'+E(message)+'</p>':'')+financePage(screen,financeContext()));
    return;
  }
  shell(screen==='practice'&&practiceMode?practicePage():screen==='home'?alert+home():screen==='cases'?
    (message?'<p class="inline-alert" id="message" role="status" data-error="'+isError+'">'+E(message)+'</p>':'')+
    caseList(db,user.role,E,casesView):screen in toolbarFor||screen in operationsScreens?grid():`<section class="panel"><div class="panel-title"><h1>${E(titleFor[screen])}</h1></div><div class="notice"><strong>Belum tersedia dalam demo ini.</strong><p>Fokus draft ini adalah alur laporan penghuni sampai Work Order ditutup. Buka menu Customer Services untuk mencoba.</p></div></section>`);
  rows();
}
function go(id,status,queue='',opts=null) {
  if(id==='lot-master'&&managesUnits())id='str';
  if(id==='practice'&&!(practiceMode&&user)) return;
  if(id!=='practice'&&!Object.hasOwn(titleFor,id)) return;
  if((!user&&id!=='home')||(user&&!canOpen(user.role,id))) return;
  if(id!=='unit')unitReturn=null;
  if(id==='bons')bonView=usesReports(db)?{period}:{};
  if(id==='monthly')monthView={lot:'',query:'',filter:usesReports(db)?'held':'all'};
  casesView={filter:id==='cases'&&queue?queue:'active',query:'',page:1};
  focusQueue=queues(user?.role)[queue]?.screen===id?queue:'';
  unitScope='building';tower=strFrom=strTo='';
  checkedLots.clear();
  batch=opts||{scope:id==='we'?'we':id==='ipl'&&queue!=='ready'?'ipl':'all',months:1};
  screen=id; filters={}; quick=''; selected=''; message=''; page=1; practiceLot='';
  if(status) filters[columns().findIndex(c=>c.label==='Status')]=status;
  render();
}
function inform(text,error=false) { message=text;isError=error;rows();if(error) document.querySelector('#message')?.scrollIntoView({block:'nearest'}); }
const field = (name,label,body,required=false,wide=false) => `<label class="field ${wide?'wide':''}"><span>${E(label)}${required?' <b aria-hidden="true">*</b>':''}</span>${body}</label>`;
const input = (name,label,value='',opts={}) => field(name,label,`<input name="${name}" type="${opts.type||'text'}" value="${E(value)}" ${opts.required?'required':''} ${opts.attrs||''}>`,opts.required,opts.wide);
const dateField = (name,label,v,required=true) => input(name,label,v,{required,attrs:'inputmode="numeric" placeholder="dd/mm/yyyy" maxlength="10" data-date'});
const select = (name,label,choices,value='',required=true) => field(name,label,`<select name="${name}" ${required?'required':''}>${choices.map(c=>{ const [id,display]=Array.isArray(c)?c:[c,c];return `<option value="${E(id)}"${id===value?' selected':''}>${E(display)}</option>`; }).join('')}</select>`,required);
const textarea = (name,label,value='',required=false) => field(name,label,`<textarea name="${name}" rows="3"${required?' required':''}>${E(value)}</textarea>`,required,true);
const file = (name,label,accept='') => field(name,label,`<input name="${name}" type="file"${accept?` accept="${accept}"`:''}><small>Foto otomatis diperkecil. Berkas lain maks. 750 KB. Hanya berkas uji/demo.</small>`,false,true);
const lot = (value='',required=true) => input('lot','No. Unit',value,{required,attrs:'list="lot-suggestions" autocomplete="off" placeholder="Q7A atau cari nama unit"'})+`<datalist id="lot-suggestions">${db.units.map(u=>`<option value="${E(u.lot)}">${E(u.name)}</option>`).join('')}</datalist>`;
const options = (xs) => [['','Pilih…'],...xs];
function modal(title, body, submit, label='Simpan') {
  dialog.innerHTML=`<form id="modal-form"><div class="dialog-header"><h2 id="dialog-title">${E(title)}</h2><button type="button" data-dialog="cancel" aria-label="Tutup dialog">×</button></div><div class="dialog-body"><div class="form-grid">${body}</div><p class="field-error" id="form-error" role="alert" hidden></p></div><div class="dialog-actions"><button type="button" class="button" data-dialog="cancel">${submit?'Batal':'Tutup'}</button>${submit?`<button type="submit" class="button primary">${E(label)}</button>`:''}</div></form>`;
  dialog.setAttribute('aria-labelledby','dialog-title');
  if(!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
  const form=dialog.querySelector('form');
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(!submit) return;
    const button=form.querySelector('[type=submit]');
    if(persisting||button.disabled||!dialog.open||form!==dialog.querySelector('form'))return;
    button.disabled=true;
    // Large ledgers already have a committed copy. Re-read that copy only on failure.
    const snapshot=practiceMode||(!room&&!revision)||db.invoices.length<1500?JSON.stringify(db):null;
    const baseRevision=revision;
    const source=room;
    const before=button.textContent;button.textContent='Memproses…';
    form.setAttribute('aria-busy','true');
    try {
      const f=new FormData(form), values=Object.fromEntries(f.entries());
      for(const name of Object.keys(values)){
        if(name!=='csv'&&values[name] instanceof File){
          const f=values[name];
          if(!f.size){values[name]=null;continue;}
          const meterFile=['ePhoto','wPhoto'].includes(name);
          if((meterFile||['photo','beforePhoto'].includes(name))&&!f.type.startsWith('image/')) throw new Error((meterFile?'Foto meter':'Foto penutupan')+' harus berupa gambar.');
          const shrunk=f.type.startsWith('image/')?await shrinkImage(f):null;
          if(meterFile&&!shrunk) throw new Error('Foto meter '+f.name+' tidak dapat dibaca. Gunakan JPG, PNG atau WebP.');
          if(shrunk){values[name]=shrunk;continue;}
          if(f.size>750*1024)throw new Error('Berkas terlalu besar. Batas unggahan demo 750 KB.');
          const data=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=fail;r.readAsDataURL(f);});
          values[name]={name:f.name,data};
        }
      }
      await submit(values,f);
    }catch(err){
      if(err.status===409&&err.refreshed){dialog.close();message=err.message;isError=true;render();return;}
      // Operation callbacks retain the workspace object when a user retries a form.
      let original;
      if(snapshot)original=operations.upgrade(JSON.parse(snapshot));
      else {
        try{
          const fresh=await readWorkspace(source);
          if(fresh.revision!==baseRevision){
            revision=fresh.revision;db=fresh.state;
            dialog.close();message='Data terbaru dimuat. Periksa status transaksi sebelum mengulang.';isError=true;render();return;
          }
          original=fresh.state;
        }catch(e){loadError=e.message;dialog.close();render();return;}
      }
      for(const k of Object.keys(db))if(!(k in original))delete db[k];
      Object.assign(db,original);
      const el=dialog.querySelector('#form-error');
      if(el){el.textContent=err.name==='QuotaExceededError'?'Penyimpanan perangkat penuh. Perubahan ini belum tersimpan. Periksa ruang kosong perangkat tanpa menghapus data situs.':err.message;el.hidden=false;el.scrollIntoView({block:'nearest'});}
    }finally{button.disabled=false;button.textContent=before;form.removeAttribute('aria-busy');}
  });
}
// Photos are resized (longest side 1280 px, JPEG) before saving, so a phone photo of several MB
// becomes roughly 150-300 KB and many more fit in the browser's demo storage.
// Returns null when the browser cannot read the image; the caller then keeps the original file.
async function shrinkImage(file,maxSide=1280,quality=0.72){
  try{
    const bitmap=await createImageBitmap(file);
    const scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    bitmap.close?.();
    const data=canvas.toDataURL('image/jpeg',quality);
    if(!data.startsWith('data:image/jpeg'))return null;
    return {name:file.name.replace(/\.[^.]+$/,'')+'.jpg',data};
  }catch{return null;}
}
function storePractice(data){
  sessionStorage.setItem(practiceKey,JSON.stringify(data));
}
function goBuildingRole(role){
  if(!db.practice?.building||!['hk','eng','fin'].includes(role))return;
  storePractice({...db,practice:{...db.practice,role}});
  db.practice.role=role; user=practiceUsers.find(u=>u.role===role);
  period=db.practice.period;
  go(({hk:'bons',eng:'readings',fin:'monthly'})[role]);
}
function startBuilding(mode){
  if(!['ready','hk','eng','fin'].includes(mode))return;
  const next=createBuildingPractice(crypto.getRandomValues(new Uint32Array(1))[0]);
  const p=next.practice.period;
  // This optional starting point is constructed solely on new fictional data.
  if(mode==='ready'){
    const hk='HK Latihan',eng='Engineering Latihan';
    for(const t of next.practice.building.bons)saveBon(next,{...t,lines:[{code:t.code,qty:t.qty}]},hk,'hk');
    for(const t of next.practice.building.meters)submitReading(next,t,eng,'eng');
    submitDepartment(next,p,hk,'hk',{count:departmentStatus(next,p,'hk').count});
    submitDepartment(next,p,eng,'eng');
  }
  const role=mode==='ready'?'fin':mode;
  next.practice.role=role;
  storePractice(next);
  profileLot='';workspaceVersion++;practiceMode=true;db=next;period=p;
  user=practiceUsers.find(u=>u.role===role);
  dialog.close();go(({hk:'bons',eng:'readings',fin:'monthly'})[role]);
}
function chooseBuilding(mode){
  try{startBuilding(mode);}catch(err){modal('Latihan 308 unit',detail('Periksa penyimpanan',err.message));}
}
function enterPractice(role,normal=true){
  const next=(normal?createNormalPractice:createPractice)(crypto.getRandomValues(new Uint32Array(1))[0]);
  next.practice.role=role;
  storePractice(next);
  profileLot='';workspaceVersion++; practiceMode=true; db=next; period=next.practice.period;
  dialog.close(); go('practice');
}
async function exitPractice(){
  const restored=await readWorkspace(room);
  sessionStorage.removeItem(practiceKey);
  profileLot='';workspaceVersion++; practiceMode=false;
  db=restored.state;revision=restored.revision;period=operations.currentPeriod();
  user=getDemoUser(); dialog.close(); go('home'); void refreshRoom();
}
function practicePrompt(action){
  const reset=action==='practice-reset';
  if(action==='practice-enter'||action==='advanced-enter'){
    try{enterPractice(user.role,action!=='advanced-enter');}catch(e){
      modal('Mode Latihan',detail('Penyimpanan','Tab ini tidak dapat menyimpan latihan. '+e.message));
    }
    return;
  }
  modal(reset?(db.practice.normal?'Ulangi latihan bulanan?':'Acak ulang data latihan?'):'Keluar dari Mode Latihan?',
    detail('Data latihan',reset?'Kasus baru menggantikan latihan dan progres dalam tab ini.':'Data dan progres latihan dalam tab ini akan dihapus.'),
    ()=>reset?(db.practice.building?startBuilding(['eng','fin'].includes(user.role)?user.role:'hk'):enterPractice(user.role,!!db.practice.normal)):exitPractice(),reset?(db.practice.normal?'Ulangi latihan':'Acak ulang'):'Keluar dari latihan');
}
function navigatePractice(id){
  const step=practiceGuide(db,user.role).steps.find(s=>s.id===id);
  if(!step||step.blocked) return;
  period=step.period;if(step.screen==='closed')year=period.slice(0,4);
  const guided=step.screen==='ipl'&&id!=='split-ipl'&&id!=='cek-str';
  go(step.screen,'','',guided?{scope:'all',months:1}:null);
  quick=step.query;
  const matches=filtered();
  if(matches.length===1) selected=tableId(matches[0]);
  practiceLot=db.units.some(u=>u.lot===quick)?quick:'';
  if(document.querySelector('#smart-search')) document.querySelector('#smart-search').value=quick;
  rows();
}
async function saveChanges(){
  if(['cs','fin','master'].includes(user?.role))syncCollections(db);
  if(practiceMode){storePractice(db);return;}
  if(room&&!revision)throw Error('Muat ruang bersama sebelum menyimpan perubahan.');
  if(loadError||persisting)throw Error('Data belum siap disimpan.');
  persisting=true;
  const label=document.querySelector('#storage-state');
  if(label)label.textContent='Menyimpan…';
  try {
    if(!room)await storeProofs(db,'');
    const result=room?await syncRoom(room,'PUT',{state:db,revision}):await writeLocal(db,revision);
    revision=result.revision;
  } catch(error){
    if(error.status===409){
      try{
        const current=await readWorkspace(room);
        db=current.state;revision=current.revision;error.refreshed=true;
        error.message='Data terbaru dimuat. Perubahan Anda belum tersimpan. Periksa kembali sebelum mencoba lagi.';
      }catch{error.status=503;}
    }
    throw error;
  }finally{persisting=false;if(label)label.textContent=storageState();}
}
async function finish(text) {
  await saveChanges();
  // Follow the updated record if it left a filtered queue during the action.
  if(screen==='open'&&selected&&!filtered().some(r=>r.id===selected)){
    filters={};quick=selected;focusQueue='';page=1;
  }
  if(billingScreen()){if(checkedLots.size===1)selected=[...checkedLots][0];checkedLots.clear();}
  if(['ipl','we'].includes(screen)&&(focusQueue||Object.values(filters).some(Boolean))&&/draft|draf|generate|post|rekonsiliasi|invoice terbit/i.test(text)){
    const lot=current()?.lot;focusQueue='';filters={};if(lot)quick=lot;page=1;
  }
  const keepList=handoverGrid();
  const scroll=keepList&&document.querySelector('.grid-scroll');
  const pos=scroll&&[scroll.scrollLeft,scroll.scrollTop];
  const outside=keepList&&selected&&!filtered().some(r=>tableId(r)===selected);
  dialog.close(); message=text+(outside?' Unit ini sekarang di luar filter.':'');isError=false;render();
  if(pos){
    const grid=document.querySelector('.grid-scroll');
    grid.scrollLeft=pos[0];grid.scrollTop=pos[1];
    const row=grid.querySelector('[aria-selected="true"]');
    if(row){
      const area=grid.getBoundingClientRect(),box=row.getBoundingClientRect();
      const header=grid.querySelector('thead')?.offsetHeight||0;
      if(box.top<area.top+header||box.bottom>area.bottom)
        grid.scrollTop+=box.top-area.top-header;
      row.focus({preventScroll:true});
    }
  }
}
async function refreshRoom(){
  if(loadError||practiceMode||persisting||loadingRoom||dialog.open||(!room&&pendingDevice<=revision))return;
  loadingRoom=true;
  const code=room,version=workspaceVersion;
  try{
    const fresh=code?await syncRoom(code,'GET',{revision}):await readLocal();
    if(!practiceMode&&version===workspaceVersion&&room===code&&fresh.revision>revision&&!persisting&&!dialog.open){
      db=enableReports(operations.upgrade(fresh.state));revision=fresh.revision;render();
    }
    const el=document.querySelector('#storage-state');if(el)el.textContent=storageState();
  }catch{
    const el=document.querySelector('#storage-state');if(el)el.textContent='Sinkronisasi tertunda. Periksa koneksi.';
  }finally{loadingRoom=false;}
}
function storageInfo(){
  if(!['fin','master'].includes(user?.role))return detail('Penyimpanan',storageState());
 const dates=db.invoices.map(r=>r.period).sort();
 const range=dates.length?operations.periodLabel(dates[0])+' – '+operations.periodLabel(dates.at(-1)):'Belum ada invoice';
 const usage=room&&syncRoom.usage(room,revision);
 let capacity='';
 if(usage){
  const {pages,maxPages,bytes,maxBytes}=usage;
  const occupied=Math.max(pages/maxPages,bytes/maxBytes);
  const mib=n=>(n/1048576).toLocaleString('id-ID',{maximumFractionDigits:2});
  capacity=detail('Data ruang tanpa lampiran',mib(bytes)+' / '+mib(maxBytes)+' MiB')+
    detail('Blok terpakai',pages.toLocaleString('id-ID')+' / '+maxPages.toLocaleString('id-ID'));
  if(occupied>=0.8)capacity+='<p class="wide notice">Kapasitas ruang hampir penuh. Hubungi pengelola sebelum menerbitkan tagihan berikutnya.</p>';
 }
 return detail('Penyimpanan',storageState())+detail('Periode tagihan',range)+capacity+
        detail('Invoice',db.invoices.length.toLocaleString('id-ID'))+detail('Pembayaran',db.payments.length.toLocaleString('id-ID'));
}
function roomDialog(){
  if(room){
    modal('Ruang Demo Bersama',storageInfo()+field('share','Kode ruang','<textarea readonly rows="3" name="share" class="room-key">'+E(room)+'</textarea>',false,true)+
      '<p class="wide muted">Bagikan kode hanya kepada peserta demo. Perubahan ruang terlihat di perangkat lain yang menggunakan kode ini.</p>'+
      '<button type="button" class="button wide" data-leave-room>Keluar dari ruang</button>',null);
    dialog.querySelector('[data-leave-room]').addEventListener('click',async()=>{
      try{
        const local=await readWorkspace('');
        rememberRoom('');workspaceVersion++;room='';db=local.state;revision=local.revision;dialog.close();go('home');
      }catch(error){const el=dialog.querySelector('#form-error');el.textContent=error.message;el.hidden=false;}
    });
    return;
  }
  modal('Sinkronisasi Demo',storageInfo()+field('code','Kode ruang (kosong untuk membuat ruang baru)','<textarea rows="3" name="code" class="room-key" autocomplete="off" spellcheck="false"></textarea>',false,true)+
    '<p class="wide muted">Gunakan data fiktif saja. Kosongkan kode untuk menyalin data perangkat dan lampirannya ke ruang bersama baru. Masukkan kode ruang untuk membuka data yang sudah tersimpan di server. Simpan kode agar ruang dapat dibuka dari perangkat lain.</p>',
    async v=>{
      const code=v.code.trim().toLowerCase()||roomCode();
      if(!validRoom(code))throw Error('Kode ruang tidak valid.');
      let next;
      if(v.code.trim()){
        next=await readWorkspace(code);
      }else{
        const created=await syncRoom(code,'POST',{state:db,revision:0});
        next={state:db,revision:created.revision};
      }
      try{rememberRoom(code);}catch{ /* The code remains visible for manual reopening. */ }
      workspaceVersion++;room=code;db=next.state;revision=next.revision;dialog.close();go('home');roomDialog();
    },'Buka Ruang');
}

function newCase(initial={}){
  if(!allows('request-add'))return;
  caseIntake(db,{modal,dialog,E,field,input,select,lot,dateField,textarea,file,actor:user.name,role:user.role,
    onCreated:async r=>{
      await saveChanges();
      dialog.close();
      go('cases');
      message=r.id+' tersimpan. '+(r.id.startsWith('CR')?'Hubungi Developer/CR, lalu catat penerimaannya.':
        (r.woId?'WO '+r.woId+' dibuat. ':'')+'Penanganan oleh '+r.dept+'.');
      render();
      viewCase(r.id);
    }
  },initial);
}
function viewCase(id){
  const record=db.requests.find(r=>r.id===id)||db.referrals?.find(r=>r.id===id);
  if(!user||!visibleCase(record,user.role))return;
  if(screen!=='cases'&&screen!=='unit'){
    go('cases','',record.status===d.statuses[3]?'done':'active');
  }
  showCase(db,record,{modal,dialog,E,detail,attach,input,select,dateField,textarea,finish,actor:user.name,role:user.role,
    workHistory:r=>requestHistory(r)+reviewHistory(r,{E,attach}),
    external:(action,r,order,invoice)=>{
      if(action==='refer')return referOld(r);
      if(action==='review')return reviewResident(r);
      if(action==='staff')return assign(order);
      if(action==='close')return closing(order);
      if(action==='order')return openLinkedWO(order.id);
      if(action==='invoice'||action==='approvals'){
        dialog.close();
        if(action==='invoice')period=invoice.period;
        go(action==='invoice'?'debtor':'approvals');
        quick=action==='invoice'?invoice.id:r.lot;
        selected=action==='invoice'?invoice.id:'';
        render();
      }
    }
  });
}
function requestInput() {
  modal('Input Tenant Request',dateField('date','Tgl Laporan',tonight())+lot()+'<p id="str-notice" class="wide notice" hidden></p>'+input('name','Nama Pelapor','',{required:true})+
    select('reporter','Status Pelapor',options(['Pemilik','Penyewa']))+input('agent','Nama Sales / Agent')+
    select('category','Kategori Laporan',options(d.categories.map(c=>c.name)))+select('via','Pelaporan Via',options(d.channels))+
    textarea('description','Isi Laporan')+field('letter','Bersurat?','<input type="checkbox" name="letter">')+file('attachment','Lampiran'),async v=>{
      v.lot=v.lot.toUpperCase().trim();v.letter=!!v.letter;
      const r=d.addRequest(db,v,user.name);
      if(r.id.startsWith('CR')){
        await saveChanges();dialog.close();go('referrals');selected=r.id;
        return inform(r.id+' tercatat untuk Developer/CR. Hubungi PIC secara terpisah, lalu catat konfirmasi.');
      }
      selected=r.id;page=1;return finish(`Laporan ${r.id} tercatat sebagai Pesan Diterima.`);
  });
  const notice=dialog.querySelector('#str-notice');
  const alertSTR=()=>{
    const lotNumber=dialog.querySelector('[name=lot]').value;
    const u=db.units.find(x=>operations.normalizeCode(x.lot)===operations.normalizeCode(lotNumber));
    notice.hidden=!u;
    const cr=u&&d.beforeHandover(u,dialog.querySelector('[name=date]').value);
    if(u)notice.textContent=cr?'Belum STR pada tanggal laporan. Simpan sebagai rujukan Developer/CR. Tidak ada pesan yang dikirim otomatis.':'Sudah STR · CS menangani laporan ini.';
    dialog.querySelector('[type=submit]').textContent=cr?'Catat Rujukan':'Simpan';
  };
  dialog.querySelector('form').addEventListener('input',alertSTR);
}
const detail = (label,val) => `<div class="field"><span>${E(label)}</span><div>${E(val==null||val===''?'—':val)}</div></div>`;
function requestView(r) {
  if(screen==='referrals'||r.kind||r.events?.length)return viewCase(r.id);
  modal(`Tenant Request ${r.id}`,reqCols.map(c=>detail(c.label,c.value(r))).join('')+
    `<div class="field wide"><span>Unduh lampiran</span><div>${attach(r.attachment)}</div></div>`+requestHistory(r)+reviewHistory(r,{E,attach}));
}
function requestHistory(r){
  const o=db.orders.find(w=>w.id===r.woId), c=o?.closing;
  if(!o) return '<div class="notice wide">'+E(requestStep(r))+(r.dept?' · Belum ada WO untuk '+E(r.dept)+'.':'')+'</div>';
  return '<h3 class="wide">Riwayat pekerjaan · '+woLink(r)+'</h3>'+detail('Departemen',o.dept)+detail('Penugasan',o.staff.join(', ')||'Belum ada petugas')+
    (o.replies||[]).map(msg=>'<div class="notice wide"><b>'+E(msg.by)+' · '+E(msg.date)+'</b><p>'+E(msg.text)+'</p>'+attach(msg.attachment)+'</div>').join('')+
    (c?detail('Tindakan',c.action)+detail('Waktu selesai',c.closeDate+' '+c.closeTime)+
      '<div class="wide">Sebelum · '+attach(c.beforePhoto)+'<br>Sesudah · '+attach(c.photo)+'</div>':detail('Estimasi',o.estimated));
}
function openLinkedWO(id){
  const o=db.orders.find(w=>w.id===id);
  if(!o||!canOpen(user.role,'wo'))return;
  if(dialog.open) dialog.close();
  if(screen==='unit')return woView(o);
  if(o.closing) year=o.closing.closeDate.slice(-4);
  go(o.closing?'closed':'wo');quick=selected=o.id;render();
  if(o.closing) woView(o);

}
function referOld(r){
  modal('Rujuk '+r.id,detail('Unit',r.lot)+detail('Tanggal laporan',r.date)+'<p class="notice wide">Pindahkan laporan sebelum STR ke daftar Developer/CR. Riwayat tetap tersimpan. Hubungi PIC secara terpisah.</p>',()=>{
    const entry=d.referOld(db,r.id,user.name);selected='';
    return finish(entry.id+' tercatat di Rujukan Developer/CR.');
  },'Catat Rujukan');
}
function verify(r){
  modal(`Verifikasi ${r.id}`,dateField('date','Tgl Verifikasi',tonight())+input('by','Diverifikasi Oleh',user.name,{attrs:'readonly'}),v=>{
    d.verifyRequest(db,r.id,{...v,by:user.name});return finish(`${r.id} sudah diverifikasi. Pilih WO TO ENG atau WO TO CS, kemudian BUAT WO.`);
  });
}
async function route(r,dept) {
  const before={...r};
  try {
    d.routeRequest(db,r.id,dept);
    await finish(`${r.id} diteruskan ke ${dept} · CS masih perlu memilih BUAT WO agar pekerjaan masuk antrean.`);
  } catch (err) {
    if(!err.refreshed)Object.assign(r,before);
    inform(err.message,true);
  }
}
function reviewResident(r){
  if(r.status!==d.statuses[4]){inform('Pilih laporan yang menunggu konfirmasi penghuni.',true);return;}
  try{reviewForm(db,r,{modal,detail,select,input,textarea,finish,actor:user.name,role:user.role,E,attach});}catch(e){inform(e.message,true);}
}
async function requestRowAction(action,id) {
  const r=db.requests.find(x=>x.id===id);
  if(!r||!allows(action)||!['to-eng','to-cs','create-wo','refer-old','review-wo'].includes(action)) return;
  selected=id;
  if(action==='review-wo'){reviewResident(r);return;}
  if(action==='refer-old'){referOld(r);return;}
  if(action==='create-wo'){openCreateWO(r);return;}
  const before={...r};
  try {
    d.routeRequest(db,id,action==='to-eng'?'Engineering':'CS');
    await finish(`${id} diteruskan ke ${action==='to-eng'?'Engineering':'CS'} · CS masih perlu memilih BUAT WO agar pekerjaan masuk antrean.`);
  } catch (err) {
    if(!err.refreshed)Object.assign(r,before);
    inform(err.message,true);
  }
}
function openCreateWO(r){
  const blocker=d.isReferral(db,r)?'Rujuk ke Developer/CR.':d.woBlocker(r);
  if(blocker){inform(blocker,true);return;}
  message='';rows();orderForm(null,r);
}
function orderForm(existing=null,request=null){
  const editing=!!existing, o=existing||request||{};
  const routed=allows('create-wo')?db.requests.filter(r=>!d.woBlocker(r)&&!d.isReferral(db,r)):[];
  const picker=allows('create-wo')&&!request&&!editing;
  const defaultDate=editing?o.date:tonight();
  const categoryChoices=d.categories.filter(c=>request||user.role==='master'||c.dept===(existing?.dept||(user.role==='cs'?'CS':'Engineering'))||c.name===existing?.category).map(c=>[c.name,`${c.name} (${c.dept})`]);
  const initialCategory=o.category || '';
  const fields=request ? detail('No. Complain',request.id)+detail('No. Unit',request.lot)+detail('Uraian',request.description) :
    (editing?select('type','Tipe WO',[[o.type,o.type==='EX'?'Eksternal':'Internal']],o.type):picker?select('type','Tipe WO',[['IN','Internal'],['EX','Eksternal · dari laporan']],'IN'):detail('Tipe WO','Internal')+'<input type="hidden" name="type" value="IN">')+
    (editing&&o.type==='EX'?detail('No. Unit',o.lot):lot(o.lot||''))+
    textarea('description','Uraian',o.description||'')+input('requestBy','Diminta Oleh',o.requestBy||'',{required:true})+
    select('via','Pelaporan Via',options(d.channels),o.via||'');
  modal(editing?`Ubah ${o.id}`:request?`Buat WO: ${request.id}`:'Tambah Work Order',
    fields+dateField('date','Tgl WO',defaultDate)+select('category','Jenis WO',options(categoryChoices),initialCategory)+
    select('subCategory','Sub Jenis WO',options(d.categories.find(c=>c.name===initialCategory)?.subs||[]),o.subCategory||'',false)+
    dateField('estimated','Estimasi Selesai',o.estimated||d.addDays(defaultDate,14))+
    '', v=>{
      if(v.type==='EX'&&!editing&&!request)throw new Error('Buat WO eksternal melalui Tenant Request → BUAT WO.');
      if(v.lot)v.lot=v.lot.toUpperCase().trim();
      const result=request?d.createWO(db,request.id,v):editing?d.editWO(db,o.id,v,user.role):d.addWO(db,v,user.role);
      if(!request||screen==='wo')selected=result.id;
      if(!editing&&screen==='wo'){filters={};quick='';focusQueue='';page=1;}
      return finish(`WO ${result.id} ${editing?'diperbarui':'dibuat'}.`);
    });
  const form=dialog.querySelector('form');
  if(picker)form.elements.type.onchange=()=>{
    if(form.elements.type.value==='IN')return orderForm();
    modal('Tambah Work Order',select('type','Tipe WO',[['IN','Internal'],['EX','Eksternal · dari laporan']],'EX')+
      (routed.length?select('requestId','No. Complain',options(routed.map(r=>[r.id,r.id+' · '+r.lot+' · '+r.dept+' · '+r.name]))):
        '<p class="notice wide">Belum ada laporan yang siap. Verifikasi dan teruskan Tenant Request terlebih dahulu.</p>'),
      routed.length?v=>orderForm(null,db.requests.find(x=>x.id===v.requestId)):null,'Lanjut');
    dialog.querySelector('[name=type]').onchange=()=>orderForm();
  };
  form.elements.category.addEventListener('change',()=>{
    form.elements.subCategory.innerHTML=options(d.categories.find(c=>c.name===form.elements.category.value)?.subs||[]).map(c=>{
      const [v,l]=Array.isArray(c)?c:[c,c];return `<option value="${E(v)}">${E(l)}</option>`;
    }).join('');
  });
  if(!editing)form.elements.date.addEventListener('change',()=>{
    if(d.dateKey(form.elements.date.value)) form.elements.estimated.value=d.addDays(form.elements.date.value,14);
  });
}
function itemForm(i) {
  const rates=i?.ratesByType, moneyInput={required:true,attrs:'inputmode="numeric" data-money'};
  const groups=d.priceGroups;
  modal(i?`Ubah Item · ${i.code}`:'Tambah Barang & Jasa',
    input('code','Kode',i?.code||'',{required:true,attrs:i?'readonly':''})+
    input('description','Nama barang / jasa',i?.description||'',{required:true})+
    select('group','Kelompok',groups,i?.group||groups[0])+
    input('quantityUnit','Satuan',i?.quantityUnit||'kali',{required:true})+
    input('quota','Kuota per periode',i?.quota??'',{type:'number',attrs:'min="1" max="31" step="1"'})+
    `<label class="check-option wide"><input type="checkbox" name="active" ${i?.active===false?'':'checked'}> Aktif di katalog</label>`+
    `<label class="check-option wide"><input type="checkbox" name="byType" ${rates?'checked':''}> Harga berbeda per tipe unit (A/P, B, B′/Ba, C/E, D/S)</label>`+
    input('price','Harga satuan (Rp)',i?.price==null?'':d.money(i.price),moneyInput)+
    d.priceBands.map(b=>input('rate'+b,'Tarif tipe '+d.priceBandLabels[b],rates?d.money(rates[b]):'',moneyInput)).join(''),v=>{
      const record=d.saveItem(db,{...v,byType:!!v.byType,active:!!v.active},i?.code);
      db.audit.push({event:'katalog',entity:record.code,actor:user.name,at:new Date().toISOString()});
      selected=record.code;return finish(`Item ${record.code} disimpan.`);
    });
  const f=dialog.querySelector('form'), elements=f.elements;
  const show=(name,visible)=>{
    const control=elements[name];
    control.disabled=!visible;
    control.required=visible;
    control.closest('label').hidden=!visible;
  };
  const update=()=>{
    show('price',!elements.byType.checked);
    for(const band of d.priceBands) show('rate'+band,elements.byType.checked);
    show('quota',d.isPackage({group:elements.group.value}));
  };
  f.addEventListener('change',update);
  update();
}
function department(o){
  modal(`Departemen · ${o.id}`,detail('Unit',o.lot)+select('dept','Departemen',d.departments,o.dept),
    v=>{ d.assignDepartment(db,o.id,v.dept,user.role);return finish('Departemen WO diperbarui.'); });
}
function assign(o) {
  const people=d.staff.filter(s=>s.dept===o.dept);
  modal(`Tugaskan Petugas · ${o.id}`,detail('Departemen',o.dept)+`<fieldset class="wide"><legend>Tambah pengguna</legend>${people.map(s=>`<label class="check-option"><input type="checkbox" name="staff" value="${E(s.name)}" ${o.staff.includes(s.name)?'checked':''}> ${E(s.name)}</label>`).join('')||'Belum ada petugas demo.'}</fieldset>`,(_,f)=>{
    d.assignStaff(db,o.id,f.getAll('staff'));return finish(`Petugas untuk ${o.id} disimpan.`);
  });
}
function reply(o) {
  const r=db.requests.find(x=>x.id===o.requestId);
  const context=detail('No. Request',o.requestId)+detail('Tanggal Request',r?.date)+detail('No. WO',o.id)+detail('Tanggal WO',o.date)+
    detail('Unit',o.lot)+detail('Pemohon',o.requestBy)+detail('Uraian',o.description);
  const history=(o.replies||[]).map(r=>`<div class="notice"><strong>${E(r.by)} · ${E(r.date)}</strong><p>${E(r.text)}</p>${attach(r.attachment)}</div>`).join('');
  modal(`Balas Request · ${o.requestId}`,context+`<div class="wide">${history}</div>`+textarea('text','Tanggapan','',true)+file('attachment','Lampiran balasan'),v=>{
    d.addReply(db,o.id,{...v,by:user.name,date:tonight()});return finish('Tanggapan tersimpan di riwayat demo. Tidak dikirim ke pihak luar.');
  });
}
function itemTable(o, removable=false) {
  const active=o.lines.filter(l=>!l.removed);
  const rows=active.map(l=>`<tr><td>${E(l.code)}</td><td>${E(l.description)}</td><td>${l.qty}</td><td>${d.money(l.price)}</td><td>${E(l.note||'—')}</td><td>${d.isBillable(o,l)?'Ya':'Tidak'}</td><td>${d.money(l.total??l.qty*l.price)}</td>${removable?`<td><button type="button" class="button danger" data-remove="${E(l.id)}">Hapus</button></td>`:''}</tr>`).join('');
  return `<div class="grid-scroll wide"><table class="data-grid small-grid"><thead><tr><th>Kode</th><th>Deskripsi</th><th>Jml</th><th>Harga</th><th>Catatan</th><th>Ditagihkan</th><th>Subtotal</th>${removable?'<th>Aksi</th>':''}</tr></thead><tbody>${rows||`<tr><td colspan="${removable?8:7}">Belum ada barang/jasa.</td></tr>`}</tbody><tfoot><tr><th colspan="6">Total</th><td>${d.money(active.reduce((n,l)=>n+(l.total??l.qty*l.price),0))}</td>${removable?'<td></td>':''}</tr></tfoot></table></div>`;
}
function lines(o) {
  // A failed save restores db from a copy, so always work on the order as it is in db now.
  o=db.orders.find(x=>x.id===o.id)||o;
  const unit=operations.lotOf(db,o.lot);
  const items=db.items.filter(i=>i.active!==false&&!d.isPackage(i)&&!isBonItem(i)&&!isParking(i)&&d.itemRate(i,unit)!=null);
  modal(`Item & Service · ${o.id}`,itemTable(o,true)+select('code','Pilih Item',options(items.map(i=>[i.code,`${i.description} · ${d.money(d.itemRate(i,unit))}`])))+
    input('qty','Jumlah','1',{attrs:'inputmode="decimal"',required:true})+input('note','Catatan')+
    (o.type==='EX'?'<label class="check-option wide"><input type="checkbox" name="billable" checked> Tagihkan ke pemilik setelah penghuni mengonfirmasi penyelesaian WO.</label>':'<p class="wide muted">WO internal tidak ditagihkan kepada penghuni.</p>')+
    '<p class="wide" id="line-hint">Pilih item untuk melihat subtotal.</p>',async v=>{
      d.addLine(db,o.id,{...v,billable:!!v.billable,qty:Number(v.qty.replace(',','.'))});await saveChanges();rows();lines(o);
    },'Tambah Item');
  const form=dialog.querySelector('form');
  form.querySelector('[data-dialog="cancel"]:not([aria-label])').textContent='Tutup';
  form.addEventListener('input',()=>{
    const item=items.find(i=>i.code===form.elements.code.value), price=d.itemRate(item,unit);
    document.querySelector('#line-hint').textContent=item?`Harga ${d.money(price)} / ${item.quantityUnit||'kali'} · Subtotal ${d.money(price*(Number(form.elements.qty.value.replace(',','.'))||0))}`:'Pilih item untuk melihat subtotal.';
  });
  form.addEventListener('click',e=>{
    const line=o.lines.find(l=>l.id===e.target.closest('[data-remove]')?.dataset.remove);
    if(line&&!persisting) cancelLine(o,line);
  });
}
function cancelLine(o,line) {
  modal(`Batalkan Item · ${o.id}`,detail('Item',line.description)+detail('Subtotal',d.money(line.total??line.qty*line.price))+
    textarea('reason','Alasan pembatalan','',true),async v=>{
      d.removeLine(db,o.id,line.id,{reason:v.reason,by:user.name});await saveChanges();rows();lines(o);
    },'Batalkan Item');
}
function closing(o) {
  modal(`Tutup Work Order · ${o.id}`,detail('No. WO',o.id)+detail('Tanggal WO',o.date)+
    dateField('startDate','Tgl Mulai',o.date)+input('startTime','Jam Mulai',o.date===tonight()&&d.timeJakarta()<'08:00'?'00:00':'08:00',{type:'time',required:true})+
    dateField('closeDate','Tgl Penutupan',tonight())+input('closeTime','Jam Penutupan',d.timeJakarta(),{type:'time',required:true})+
    input('by','Ditangani Oleh',user.name,{attrs:'readonly'})+textarea('action','Tindakan yang Dilakukan','',true)+file('beforePhoto','Foto sebelum pekerjaan','image/*')+
    file('photo','Foto setelah pekerjaan','image/*')+
    (practiceMode&&o.type==='EX'?'<label class="check-option wide"><input type="checkbox" name="sample"> Gunakan bukti simulasi untuk latihan tanpa mengunggah foto.</label>':'')+
    '<label class="check-option wide"><input type="checkbox" name="signed" required> Saya memeriksa pekerjaan dan menandatangani penutupan.</label>',v=>{
      if(practiceMode&&v.sample){
        v.beforePhoto??={name:'Simulasi sebelum pekerjaan · tanpa foto'};
        v.photo??={name:'Simulasi sesudah pekerjaan · tanpa foto'};
      }
      if(o.type==='EX'&&(!v.beforePhoto||!v.photo)) throw Error('Lengkapi foto sebelum dan sesudah untuk WO penghuni.');
    if(practiceMode&&o.requestId===db.practice.cases.request){
      if(o.dept!=='Engineering')throw Error('Ubah departemen ke Engineering untuk kasus Q7A.');
      if(!o.staff.length)throw Error('Tetapkan petugas untuk kasus Q7A terlebih dahulu.');
      if(!o.lines.some(l=>!l.removed&&l.code==='SIM-WASTAFEL'&&d.isBillable(o,l)))throw Error('Masukkan Perbaikan wastafel (latihan) pada Item & Service dan centang Tagihkan ke pemilik.');
    }
    d.closeWO(db,o.id,{...v,by:user.name},user.role);selected='';return finish(`WO ${o.id} selesai.${o.requestId?` Laporan ${o.requestId} menunggu konfirmasi penghuni oleh TR/CS. Biaya WO belum dapat ditagih.`:''}`);
    });
}
function woView(o) {
  const closing=o.closing;
  modal(`Rincian Work Order · ${o.id}`,
    orderCols.map(c=>detail(c.label,c.value(o))).join('')+itemTable(o)+
    (closing?detail('Mulai',`${closing.startDate} ${closing.startTime}`)+detail('Penutupan',`${closing.closeDate} ${closing.closeTime}`)+detail('Ditutup Oleh',closing.by)+detail('Tindakan',closing.action)+detail('Tanda tangan',closing.signedAt?closing.by:'')+`<div class="field wide"><span>Foto pekerjaan</span><div>Sebelum · ${attach(closing.beforePhoto)}</div><div>Sesudah · ${attach(closing.photo)}</div></div>`:'')+
    (o.replies?.length?`<div class="field wide"><span>Riwayat Tanggapan</span>${o.replies.map(r=>`<div class="notice"><strong>${E(r.by)} · ${E(r.date)}</strong><p>${E(r.text)}</p>${attach(r.attachment)}</div>`).join('')}</div>`:''));
}
async function printCompletion(o){
  try{
    const closing={...o.closing};
    for(const key of ['photo','beforePhoto'])if(isProof(closing[key]))closing[key]=await loadProof(closing[key],room);
    print({...o,closing},true);
  }catch(error){inform(error.message,true);}
}
function print(o,completion=false) {
  const sheet=document.querySelector('#print-sheet');
  sheet.innerHTML=`<header><h1>Manhattan Condominium Medan</h1><p>WORK ORDER · ${practiceMode?'MODE LATIHAN':'DOKUMEN DEMO'}</p></header><h2>${E(o.id)}</h2><div class="form-grid">${detail('No. Unit',o.lot)+detail('Nama',o.name)+detail('Tanggal',o.date)+detail('Diminta Oleh',o.requestBy)}</div><h3>Uraian</h3><p>${E(o.description)}</p><h3>Item & Service</h3>${itemTable(o)}`;
  if(completion&&o.closing){
    const c=o.closing;
    const photos=[['Sebelum',c.beforePhoto],['Sesudah',c.photo]].map(([label,f])=>
      safeAttachment(f)&&f.data.startsWith('data:image/')?`<figure><img src="${E(f.data)}" alt="${label}"><figcaption>${label}</figcaption></figure>`:'').join('');
    sheet.innerHTML=`<header><h1>Manhattan Condominium Medan</h1><p>LAPORAN PENUTUPAN · ${practiceMode?'MODE LATIHAN':'DEMO'}</p></header><h2>${E(o.id)}</h2><div class="form-grid">${detail('Unit',o.lot)+detail('Mulai kerja',c.startDate+' '+c.startTime)+detail('Penutupan',c.closeDate+' '+c.closeTime)+detail('Durasi',d.duration(o).text)+detail('Petugas',c.by)+detail('Tanda tangan',c.signedAt?c.by:'')}</div><h3>Tindakan</h3><p>${E(c.action)}</p><div class="print-photos">${photos||'<p>Bukti foto tidak tersedia.</p>'}</div>`;
  }
  showPrint(sheet);
}
function showPrint(sheet) {
  sheet.hidden=false;
  window.print();
  sheet.hidden=true;
}
function changePeriod(p){
  if(/^20\d\d-(0[1-9]|1[0-2])$/.test(p))period=p;
  message=''; render();
}
function openProfile(lot,rowId=lot){
  if(!canOpen(user?.role,'unit'))return;
  if(!db.units.some(u=>u.lot===lot))return;
  if(handoverGrid()||peopleDirectory()){
    const grid=document.querySelector('.grid-scroll');
    unitReturn={screen,filters,quick,selected:rowId,page,focusQueue,unitScope,tower,strFrom,strTo,period,
      left:grid?.scrollLeft||0,top:grid?.scrollTop||0,scroll:globalThis.scrollY||0};
  }else if(screen!=='unit')unitReturn=null;
  profileLot=lot;
  go('unit');
  if(typeof window!=='undefined')window.scrollTo(0,0);
}
function backToUnits(){
  const saved=unitReturn;
  if(!saved||!canOpen(user?.role,saved.screen))return go('str');
  unitReturn=null;
  ({screen,filters,quick,selected,page,focusQueue,unitScope,tower,strFrom,strTo,period}=saved);
  message='';render();
  const grid=document.querySelector('.grid-scroll');
  if(grid){grid.scrollLeft=saved.left;grid.scrollTop=saved.top;}
  if(typeof window!=='undefined')window.scrollTo(0,saved.scroll);
}
function searchProfile(){
  const field=document.getElementById('unit-find');
  if(!field)return;
  const q=field.value,rows=unitMatches(db,q);
  if(rows.length===1||rows.length&&operations.normalizeCode(rows[0].lot)===operations.normalizeCode(q))return openProfile(rows[0].lot);
  document.getElementById('unit-results').innerHTML=unitResults(db,q,user.role,E)||'<p>Masukkan nomor unit atau nama.</p>';
  field.focus();
}
function openMonth(lot){
  if(!canOpen(user?.role,'monthly'))return;
  go('monthly');
  if(lot){monthView.lot=lot;render();}
}
async function issueWhole(token){
  if(screen!=='monthly'||monthView.lot||!canOpen(user?.role,'monthly')||persisting)return;
  const original=db;
  const staged={...db,invoices:[...db.invoices],drafts:[...db.drafts],credits:db.credits.map(c=>({...c})),
    audit:[...db.audit],requests:db.requests.map(r=>r.autoCollection?{...r}:r)};
  const issued=issueBuilding(staged,period,token,user.name,user.role);
  for(const invoice of issued)invoicePrint(staged,invoice,E);
  db=staged;
  const oldView=monthView;
  monthView={lot:'',query:'',filter:'held'};
  try{
    await finish(issued.length+' invoice terbit · '+d.money(issued.reduce((n,i)=>n+i.total,0))+'. Pengiriman belum dicatat.');
  }catch(error){
    if(!error.refreshed)db=original;
    monthView=oldView;render();throw error;
  }
}
async function issueAndSave(row,print){
  if(screen!=='monthly'||monthView.lot!==row.lot||!canOpen(user?.role,'monthly')||persisting)return;
  const original=db;
  const staged={...db,invoices:[...db.invoices],drafts:[...db.drafts],credits:db.credits.map(c=>({...c})),
    audit:[...db.audit],requests:db.requests.map(r=>r.autoCollection?{...r}:r)};
  const issued=issueMonthly(staged,period,[row],user.name,user.role);
  const html=issued.map(i=>invoicePrint(staged,i,E)).join('');
  db=staged;
  try{await finish(issued.length+' invoice terbit untuk '+row.lot+'. Pengiriman belum dicatat.');}
  catch(error){if(!error.refreshed)db=original;render();throw error;}
  if(print)await printInvoice(issued[0],html);
}
async function quickFinance(action,id,bankId){
  if(screen!=='monthly'||!canOpen(user?.role,'monthly')||persisting)return;
  const original=db,actor=user.name,role=user.role;
  const invoice=db.invoices.find(i=>i.id===id&&!i.voided&&i.lot===monthView.lot&&i.period===period);
  if(!invoice)throw Error('Periksa kembali unit dan invoice.');
  const staged={...db,invoices:db.invoices.map(i=>i===invoice?{...i}:i),
    bankEntries:(db.bankEntries||[]).map(b=>b.id===bankId?{...b}:b),audit:[...db.audit],payments:[...db.payments],
    requests:db.requests.map(r=>r.autoCollection?{...r}:r)};
  const simulation=practiceMode&&db.practice?.normal&&period===db.practice.period;
  if(action!=='settle'&&!simulation)throw Error('Tindakan ini hanya untuk latihan.');
  let status;
  if(action==='send'){
    markDelivered(staged,id,{channel:'WhatsApp',reference:'SIM-KIRIM-'+id,recipient:invoice.recipient,confirmed:true},actor,role);
    status='Simulasi pengiriman tercatat. TR dapat melihat statusnya.';
  }else{
    if(action==='pay'){
      const [sim]=recordDeposits(staged,[{reference:'SIM-LUNAS-'+id,date:asOf(db),
        description:invoiceNumber(invoice),amount:operations.outstanding(invoice)}],actor,role);
      bankId=sim.id;
    }
    const plan=settleTransfer(staged,id,bankId,actor,role);
    status=invoice.lot+' · Invoice lunas '+d.money(plan.total)+'. Kuitansi siap dicetak.';
  }
  db=staged;
  try{await finish(status);}
  catch(error){if(!error.refreshed)db=original;render();throw error;}
}
function financeContext(){
  return {db,role:user.role,actor:user.name,E,period,modal,detail,dialog,input,textarea,select,file,dateField,field,finish,showPrint,download,
    bonView,mayEnter:['cs','hk'].includes(user.role),go,setReadingPeriod:p=>{period=p;},setBonPeriod:p=>{period=p;},
    printInvoice,preview:previewInvoice,monthView,issueWhole,issueAndSave,quickFinance,practiceMode,redraw:()=>{message='';render();},openComponent:(lot,scope)=>{
      go(scope==='we'?'we':'ipl','','',{scope,months:1});
      quick=selected=lot;render();
    },changePeriod,openCase:viewCase,openInvoice:id=>{
      const i=db.invoices.find(i=>i.id===id);
      if(!i)throw Error('Invoice tidak ditemukan.');
      period=i.period;go('debtor');quick=selected=i.id;render();
    }};
}
async function dispatchFinance(dataset){
  try{await (dataset.bon?bonAction:dataset.reading?meterAction:dataset.monthly?monthlyAction:financeAction)(dataset,financeContext());}
  catch(err){
    if(!dialog.open){modal('Periksa kembali','<p class="wide notice warn">'+E(err.message)+'</p>');return;}
    const el=dialog.querySelector('#form-error');el.textContent=err.message;el.hidden=false;
  }
}
function previewInvoice(i){
  modal('Pratinjau · '+invoiceNumber(i),'<div class="wide preview-paper">'+invoicePrint(db,i,E)+'</div><button type="button" class="button primary wide" id="print-now">Cetak / simpan PDF</button>');
  const paper=dialog.querySelector('.preview-paper');
  const page=paper.querySelector('.mc-paper');
  if(page&&typeof ResizeObserver==='function'){
    // Fit the Letter preview without affecting the separate unscaled print tree.
    const toggle=document.createElement('button');
    toggle.type='button'; toggle.className='button wide';
    let full=false;
    const fit=()=>{
      const reading=matchMedia('(max-width:760px)').matches;
      paper.classList.toggle('original-size',full);
      const css=getComputedStyle(paper);
      const available=paper.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
      if(!available)return;
      const ratio=Math.min(1,(available-2)/page.offsetWidth);
      paper.style.setProperty('--fit-bill',full?1:ratio);
      toggle.hidden=!reading&&ratio>=1;
      toggle.textContent=reading?(full?'Tampilan baca':'Lihat format cetak'):(full?'Sesuaikan lebar':'Perbesar invoice');
    };
    toggle.onclick=()=>{full=!full;fit();};
    paper.before(toggle);
    const observer=new ResizeObserver(fit);
    observer.observe(paper);
    dialog.addEventListener('close',()=>observer.disconnect(),{once:true});
    fit();
  }
  dialog.querySelector('#print-now').onclick=()=>{dialog.close();void printInvoice(i);};
}
async function printInvoice(i,html=invoicePrint(db,i,E)){
  const sheet=document.querySelector('#print-sheet');
  sheet.innerHTML=html;
  await Promise.all([...sheet.querySelectorAll('img')].map(img=>img.decode().catch(()=>{})));
  showPrint(sheet);
}
// Only a single explicitly selected, reviewed draft group can be posted here.
// Stage the mutation and validate every rendered total before committing any changes.
async function postPrint(row){
  if(!billingScreen()||row.state!=='Draf'||checkedLots.size>1||checkedLots.size&&!checkedLots.has(row.lot))
    throw Error('Pilih satu unit dengan draf yang sudah diperiksa. Gunakan Generate untuk membuat draf.');
  const original=db, staged={...db,drafts:db.drafts.map(x=>x.lot===row.lot?{...x}:x),
    invoices:[...db.invoices],audit:[...db.audit],credits:db.credits.map(c=>({...c})),requests:db.requests.map(r=>r.autoCollection?{...r}:r)};
  const issued=operations.postDraft(staged,period,[row.lot],user.name,batch);
  const html=issued.map(i=>invoicePrint(staged,i,E)).join('');
  db=staged;
  try{await finish(issued.length+' invoice terbit. Jika pencetakan dibatalkan, cetak ulang melalui Daftar Invoice.');}
  catch(error){if(!error.refreshed)db=original;render();throw error;}
  await printInvoice(issued[0],html);
}
function download(name,contents){
  const url=URL.createObjectURL(new Blob(['\uFEFF',contents],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const csvExtras = {
  report:[{label:'Total Item (Rp)',value:o=>o.lines.filter(l=>!l.removed).reduce((n,l)=>n+(l.total??l.qty*l.price),0)}],
  items:d.priceBands.map(band=>({label:'Tarif tipe '+d.priceBandLabels[band],value:i=>i.ratesByType?.[band]??''})),
};
function exportCsv(){
  const name=screen==='report'?'work-order-demo.csv':screen+'-demo.csv';
  const cols=[...sourceColumns(),...(csvExtras[screen]||[])];
  let records=filtered();
  if(unitDirectory()){
    const labels=new Set(cols.map(c=>c.label));
    for(const c of operationsScreens['lot-master'].columns){
      if(c.label==='Status')cols.push({...c,label:'Status unit'});
      else if(!labels.has(c.label))cols.push(c);
    }
    records=records.map(r=>({...r,rate:operations.rateFor(db,r.lot,period)}));
  }
  download((practiceMode?'latihan-':'')+name,stringifyCSV(csvRows(cols,records)));
}
function openUnitPerson({unitPerson:action,personId,lot}){
  if(screen!=='unit'||lot!==profileLot||!managesUnits()||!allows(action))return;
  const person=personId?db.people.find(p=>p.id===personId&&p.lot===lot):null;
  if(personId&&!person)return;
  if(!unitPersonActions(db,lot,user.role,person).some(([id])=>id===action))return;
  try{
    return handleOperation(action,person||{lot},{db,period,screen,actor:user.name,role:user.role,finish});
  }catch(error){message=error.message;isError=true;render();}
}
function openHandoverAction(button){
  if(!user||persisting||!canOpen(user.role,screen))return;
  const {strAction:action,strLot:lot}=button.dataset;
  const profile=screen==='unit'&&profileLot===lot;
  if(!profile&&!handoverGrid())return;
  const list=profile?operationsScreens.str.rows(db):filtered();
  const record=list.find(r=>r.lot===lot);
  if(!record||!allows(action))return;
  const origin=profile?'str':screen;
  const extra=profile&&unitHandoverActions(record,record.invitations.length,user.role).some(([a])=>action===a);
  if(action!=='handover-view'&&!extra&&!handoverActions(origin,record,user.role).some(([a])=>action===a))return;
  if(!profile){
    selected=tableId(record);
    app.querySelectorAll('tr[data-id]').forEach(el=>el.setAttribute('aria-selected',String(el.dataset.id===selected)));
  }
  try{
    if(['handover-view','print-handover','print-invite'].includes(action))
      return handleHandover(action,record,{E,detail,modal,filtered,showPrint,role:user.role,screen:origin});
    return handleOperation(action,record,{db,period,screen,actor:user.name,role:user.role,finish,practiceLot,visibleRows:list});
  }catch(err){
    if(dialog.open){const el=dialog.querySelector('#form-error');el.textContent=err.message;el.hidden=false;}
    else if(profile){message=err.message;isError=true;render();}
    else inform(err.message,true);
  }
}
const handleOperation = operationHandler({modal,input,dateField,select,options,textarea,lot,file,detail,field,E,today:tonight,dialog,
 focusHandover:lot=>{
   if(!handoverGrid())return;
   if(!focusQueue){
     const historical=!operations.lotOf(db,lot).tower;
     if(historical!==(unitScope==='sample'))unitScope=historical?'sample':'building';
   }
   const index=filtered().findIndex(r=>r.lot===lot);
   selected=lot;
   if(index>=0)page=1+Math.floor(index/size);
 },
 openDraft:r=>{const opts=draftOpts(r);period=r.period;go(opts.scope==='we'?'we':'ipl','','',opts);quick=selected=r.lot;render();},
 model:operations,currency:d.money,download,printInvoice,showPrint,
 openInvoice:i=>{dialog.close();period=i.period;go('debtor');quick=i.id;selected=i.id;render();},replaceState:v=>{db=v;}});

// A single expanded menu works for touch, keyboard and mouse. Measure after
// wrapping the navigation so the rightmost dropdown stays inside the viewport.
function closeMenus(){
  app.querySelectorAll('.menu-group > .menu-trigger[aria-expanded="true"]').forEach(b=>b.setAttribute('aria-expanded','false'));
}
function fitMenu(trigger){
  const list=trigger.nextElementSibling;
  list.classList.remove('align-end');
  if(list.getBoundingClientRect().right>document.documentElement.clientWidth-4)list.classList.add('align-end');
}
app.addEventListener('focusout',e=>{
  const group=e.target.closest('.menu-group');
  if(group&&e.relatedTarget&&!group.contains(e.relatedTarget))closeMenus();
});
app.addEventListener('click', async e=>{
  const trigger=e.target.closest('.menu-group > .menu-trigger');
  const expand=trigger?.getAttribute('aria-expanded')==='false';
  closeMenus();
  if(trigger){
    if(expand){trigger.setAttribute('aria-expanded','true');fitMenu(trigger);}
    return;
  }
  if(loadError){
    const id=e.target.closest('[data-action]')?.dataset.action;
    if(id==='open-device')rememberRoom('');
    if(id==='open-device'||id==='retry-storage')location.reload();
    return;
  }
  if(persisting)return;
  if(e.target.closest('[data-pick-lot]'))return;
  const strBtn=e.target.closest('[data-str-action]');
  if(strBtn)return openHandoverAction(strBtn);
  const start=e.target.closest('[data-building-start]');
  if(start&&!practiceMode)return chooseBuilding(start.dataset.buildingStart);
  const teamJump=e.target.closest('[data-building-role]');
  if(teamJump&&practiceMode&&user&&db.practice.building)return goBuildingRole(teamJump.dataset.buildingRole);
  const team=e.target.closest('[data-submit-team]');
  if(team&&user&&['bons','readings'].includes(screen)&&team.dataset.submitTeam===user.role)return submitDialog(financeContext(),team.dataset.submitTeam);
  const jumpRole=e.target.closest('[data-normal-role]');
  if(jumpRole&&practiceMode&&db.practice.normal&&user){
    const {normalRole:role,normalLot:lot}=jumpRole.dataset;
    if(!['cs','fin','hk','eng'].includes(role))return;
    storePractice({...db,practice:{...db.practice,role}});
    db.practice.role=role;user=practiceUsers.find(u=>u.role===role);period=db.practice.period;
    if(role==='hk')return go('bons');
    if(role==='eng')return go('readings');
    if(role==='cs')return openProfile(lot||db.practice.normal.lot);
    return openMonth(lot||'');
  }
  const unitBtn=e.target.closest('[data-unit-open],[data-unit-back],[data-unit-person],[data-unit-search],[data-unit-case],[data-unit-wo],[data-unit-intake]');
  if(unitBtn&&canOpen(user?.role,'unit')){
    const b=unitBtn.dataset;
    if(b.unitOpen)return openProfile(b.unitOpen,b.unitRow);
    if(b.unitBack!==undefined)return screen==='unit'?backToUnits():go('str');
    if(b.unitPerson)return openUnitPerson(b);
    if(b.unitCase)return viewCase(b.unitCase);
    if(b.unitWo)return openLinkedWO(b.unitWo);
    if(b.unitIntake)return newCase({lot:b.unitIntake,...(b.kind?{kind:b.kind,invoiceId:b.invoiceId}:{})});
    return searchProfile();
  }
  const financeButton=e.target.closest('[data-fin],[data-bank],[data-collect],[data-monthly],[data-bon],[data-reading]');
  if(user&&financeButton)return dispatchFinance(financeButton.dataset);
  const caseButton=e.target.closest('[data-case-filter],[data-case-id],[data-case-new],[data-case-page]');
  if(user&&caseButton){
    const {caseFilter,caseId,caseNew,casePage}=caseButton.dataset;
    if(caseNew!==undefined)return newCase();
    if(caseId)return viewCase(caseId);
    if(screen!=='cases')return go('cases','',caseFilter);
    if(caseFilter)casesView.filter=caseFilter;
    casesView.page=Number(casePage)||1;
    message='';
    render();
    return;
  }
  const linked=e.target.closest('[data-open-wo]');
  if(linked){openLinkedWO(linked.dataset.openWo);return;}
  const jump=e.target.closest('[data-practice-step]');
  if(jump&&practiceMode&&user){navigatePractice(jump.dataset.practiceStep);return;}
  const pickedUnit=e.target.closest('[data-home-lot]');
  if(pickedUnit){
    if(canOpen(user.role,'monthly'))return openMonth(pickedUnit.dataset.homeLot);
    go(unitScreen(user.role));quick=pickedUnit.dataset.homeLot;rows();
    const search=document.querySelector('#smart-search');
    if(search)search.value=quick;
    return;
  }
  const nav=e.target.closest('[data-screen]');
  const rowBtn=e.target.closest('button[data-row-id]');
  if(rowBtn){
    e.preventDefault();
    if(persisting) return;
    const {action,rowId}=rowBtn.dataset;
    if(screen==='open') requestRowAction(action,rowId);
    if(screen==='wo'){
      const order=pending().find(x=>x.id===rowId);
      if(!order||!action.startsWith('row-')||!allows(action.slice(4),order)) return;
      selected=rowId;
      if(action==='row-department') department(order);
      if(action==='row-assign') assign(order);
      if(action==='row-lines') lines(order);
    }
    return;
  }
  const action=e.target.closest('[data-action]')?.dataset.action;
  const row=e.target.closest('tr[data-id]');
  if(nav){
    go(nav.dataset.screen,nav.dataset.statusFilter,nav.dataset.queue);
    if(typeof window!=='undefined')window.scrollTo(0,0);
    return;
  }
  if(row){selectRow(row);return;}
  if(!action)return;
  if(persisting){inform('Sedang menyimpan ruang. Coba lagi sesaat.',true);return;}
  if(action==='menu-toggle'){
    const toggle=e.target.closest('.menu-toggle');
    toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')!=='true'));
    return;
  }
  if(action==='building-enter'&&user&&!practiceMode)return modal('Latihan antarbagian','<div class="wide">'+startBuildingOptions()+'</div>');
  if(action==='start-normal'&&!practiceMode&&!user){
    user=practiceUsers.find(u=>u.role==='fin');practicePrompt('practice-enter');return;
  }
  if(action==='advanced-enter'&&user&&!practiceMode){practicePrompt(action);return;}
  if(action==='start-case'&&!practiceMode&&!user){
    user=practiceUsers.find(u=>u.role==='cs');practicePrompt('advanced-enter');return;
  }
  if(action.startsWith('login-')&&(!user||practiceMode)){
    const role=action.slice(6);
    if(practiceMode){
      const next=practiceUsers.find(u=>u.role===role);
      if(!next) return;
      storePractice({...db,practice:{...db.practice,role}});
      db.practice.role=role; user=next;
      if(db.practice.building&&['hk','eng','fin'].includes(role))return goBuildingRole(role);
      go('practice');
    } else {user=chooseDemoUser(role);go('home');}
    return;
  }
  if(action==='practice-dispute'&&practiceMode&&user?.role==='cs'&&practiceBill()){
    const bill=practiceBill();
    return newCase({lot:bill.lot,invoiceId:bill.id,kind:'dispute',sample:bill});
  }
  if(action==='practice-guide'&&practiceMode){go('practice');return;}
  if(action==='practice-enter'&&user&&!practiceMode||
     action==='practice-reset'&&user&&practiceMode||action==='practice-exit'&&practiceMode){practicePrompt(action);return;}
  if(action==='open-room'&&user&&!practiceMode){roomDialog();return;}
  if(action==='logout'){
    if(practiceMode){
      storePractice({...db,practice:{...db.practice,role:''}});
      db.practice.role='';
    } else clearDemoUser();
    user=null;go('home');return;
  }
  if(action==='first'||action==='prev'||action==='next'||action==='last'){
    const pages=Math.max(1,Math.ceil(filtered().length/size));
    page=action==='first'?1:action==='last'?pages:page+(action==='prev'?-1:1);
    selected='';rows();return;
  }
  if(!allows(action)||!canOpen(user?.role,screen)) return;
  if(!toolbar().some(([id])=>id===action))return;
  if(screen==='meters'){
    const reading={'meter-add':'new','import-csv':'import','template-csv':'template'}[action];
    if(reading)return dispatchFinance({reading,key:reading==='new'?current()?.lot||practiceLot:''});
    if(action==='meter-edit'&&current()?.cycle)return dispatchFinance({reading:'edit',key:current().id});
  }
  if(['receipt','preview-print','post-print','print-invoice','delivery'].includes(action)){
    try{
      const row=current();
      if(!row)throw Error('Pilih satu baris terlebih dahulu.');
      if(action==='delivery')return dispatchFinance({monthly:'send',key:row.id,manual:true});
      if(action==='receipt')return dispatchFinance({bank:'receipt',bankId:row.id});
      if(action==='preview-print')return previewInvoice(row);
      if(action==='post-print')return await postPrint(row);
      return await printInvoice(row);
    }catch(err){inform(err.message,true);return;}
  }
  if(action==='item-add'){itemForm();return;}
  if(action==='request-add'){requestInput();return;}
  if(action==='wo-add'){orderForm();return;}
  if(action==='export'||action==='export-grid'){exportCsv();return;}
  if(!rowScreens.has(screen)||action==='import-csv'||action==='template-csv'){
    try {
      if(action==='enquiry-detail'||action==='utility-detail')return readOnlyDetail(screen,current(),{modal,detail,E});
      if(['handover-view','print-handover','print-invite','print-handover-report'].includes(action))
        return handleHandover(action,current(),{E,detail,modal,filtered,showPrint,role:user.role,screen});
      const visibleRows=filtered();
      const active=current();
      if(action==='view-month'&&!active){
        const values=checkedLots.size?visibleRows.filter(r=>checkedLots.has(r.lot)):visibleRows;
        if(!values.length)throw Error('Tidak ada unit yang sesuai dengan filter.');
        modal('View · '+operations.periodLabel(period)+' · '+batch.months+' bulan',
          '<div class="wide month-preview"><table class="invoice-lines"><thead><tr><th>Unit</th><th>Penerima</th><th>Status</th><th>Akan terbit</th></tr></thead><tbody>'+
          values.map(r=>'<tr><td><button type="button" class="button" data-bill-lot="'+E(r.lot)+'">'+E(r.lot)+'</button></td><td>'+E(r.recipient)+'</td><td>'+E(r.status)+'</td><td>'+E(r.state==='Siap'||r.state==='Draf'?d.money(r.issueTotal):'—')+'</td></tr>').join('')+
          '</tbody></table></div>');
        dialog.querySelectorAll('[data-bill-lot]').forEach(b=>b.onclick=()=>{
          selected=b.dataset.billLot;
          handleOperation(action,current(),{db,period,screen,batch,checkedLots,actor:user.name,role:user.role,finish,practiceLot,visibleRows});
        });
        return;
      }
      let record=active;
      if(action==='meter-photos'&&record?.photos){
        record={...record,photos:await Promise.all(record.photos.map(f=>isProof(f)?loadProof(f,room):f))};
      }
      handleOperation(action,record,{db,period,screen:operationScreen(action),batch,checkedLots,actor:user.name,role:user.role,finish,practiceLot,visibleRows});
    }
    catch(error){inform(error.message,true);}
    return;
  }
  const r=current();
  if(!r){inform('Pilih baris terlebih dahulu!',true);return;}
  const blocked=denial(user.role,action,{screen,order:isRequest()?null:r});
  if(blocked){inform(blocked,true);return;}
  switch(action){
    case 'item-edit':itemForm(r);break;
    case 'request-view':requestView(r);break;
    case 'resolve-referral':
      if(r.resolution){inform('Konfirmasi sudah tercatat.',true);break;}
      modal('Konfirmasi '+r.id,detail('Unit',r.lot)+detail('Pelapor',r.name)+dateField('date','Tanggal konfirmasi',tonight())+input('contact','PIC Developer/CR','',{required:true})+textarea('note','Catatan penerimaan','',true),v=>{
        d.resolveReferral(db,r.id,v,user.name);return finish(r.id+' sudah diterima Developer/CR.');
      });break;
    case 'review-wo':reviewResident(r);break;
    case 'verify':verify(r);break;
    case 'to-eng':route(r,'Engineering');break;
    case 'to-cs':route(r,'CS');break;
    case 'create-wo':openCreateWO(r);break;
    case 'wo-edit':orderForm(r);break;
    case 'wo-view':woView(r);break;
    case 'assign':assign(r);break;
    case 'reply':if(r.requestId)reply(r);else inform('Balasan hanya tersedia untuk WO yang memiliki No. Complain.',true);break;
    case 'lines':lines(r);break;
    case 'close':closing(r);break;
    case 'print':print(r);break;
    case 'print-completion':printCompletion(r);break;
  }
});
function selectRow(row){
  selected=row.dataset.id;message='';
  if(billingScreen()&&checkedLots.size){checkedLots.clear();rows();return;}
  app.querySelectorAll('[data-id]').forEach(el=>el.setAttribute('aria-selected',String(el===row)));
  document.querySelector('#message').hidden=true;
}
app.addEventListener('keydown',e=>{
  if(e.target.id==='smart-search'&&e.key==='Enter'&&handoverGrid()){
    e.preventDefault();
    const matches=filtered();
    if(matches.length===1){
      if(managesUnits())return openProfile(matches[0].lot);
      app.querySelector('.str-actions button')?.click();
    }
    return;
  }
  if(e.key==='Enter'&&e.target.id==='unit-find'){e.preventDefault();return searchProfile();}
  if(e.target.matches('[data-id]')&&['Enter',' '].includes(e.key)){e.preventDefault();selectRow(e.target);}
  if(e.key==='Escape'){
    const active=app.querySelector('.menu-group > .menu-trigger[aria-expanded="true"]');
    if(active){closeMenus();active.focus();return;}
    const toggle=app.querySelector('.menu-toggle[aria-expanded="true"]');
    if(toggle){toggle.setAttribute('aria-expanded','false');toggle.focus();}
  }
});
app.addEventListener('input',e=>{
  if(e.target.id==='unit-find'&&canOpen(user?.role,'unit')){
    document.getElementById('unit-results').innerHTML=unitResults(db,e.target.value,user.role,E);return;
  }
  if(screen==='bons'&&e.target.id==='bon-find')return dispatchFinance({bon:'filter'});
  if(e.target.id==='month-query'&&screen==='monthly'){
    if(usesReports(db)&&e.target.value&&monthView.filter==='held'&&!monthView.query){
      monthView.filter='all';document.getElementById('month-filter').value='all';
    }
    monthView.query=e.target.value;return refreshList(db,period,E,monthView);
  }
  if(e.target.id==='collect-query')return dispatchFinance({collect:'search'});
  if(e.target.id==='case-search'&&screen==='cases'){
    casesView.query=e.target.value;
    casesView.page=1;
    document.querySelector('#case-results').innerHTML=caseResults(db,user.role,E,casesView);
    return;
  }
  if(e.target.id==='smart-search'){checkedLots.clear();quick=e.target.value;page=1;practiceLot='';rows();return;}
  if(e.target.id==='home-search'){
    const q=e.target.value.trim();
    const hits=q?db.units.filter(u=>operations.unitSearch(u,q)||db.people.some(p=>p.lot===u.lot&&p.name.toLowerCase().includes(q.toLowerCase()))).slice(0,12):[];
    document.querySelector('#home-results').innerHTML=hits.map(u=>'<button type="button" data-home-lot="'+E(u.lot)+'">'+E(u.lot+(u.name?' · '+u.name:''))+'</button>').join('')||(q?'Unit belum ditemukan.':'');
    return;
  }
  if(e.target.hasAttribute('data-filter')){checkedLots.clear();filters[e.target.dataset.filter]=e.target.value;page=1;rows();}
});
app.addEventListener('change',e=>{
  if(e.target.id==='unit-scope'&&handoverGrid()){
    unitScope=e.target.value;page=1;selected=message='';
    if(screen==='handover-report'&&unitScope==='sample')tower='';
    render();return;
  }
  if(screen==='bons'&&['bon-month','bon-state'].includes(e.target.id))return dispatchFinance({bon:'filter'});
  if(e.target.id==='month-filter'&&screen==='monthly'){
    monthView.filter=e.target.value;return refreshList(db,period,E,monthView);
  }
  if(e.target.id==='fin-page'&&financePages.some(([id])=>id===e.target.value))return go(e.target.value);
  if(e.target.id==='fin-period')return changePeriod(e.target.value);
  if(e.target.id==='collect-filter')return dispatchFinance({collect:'search'});
  if(practiceMode&&e.target.hasAttribute('data-practice-check')){
    const id=e.target.dataset.practiceCheck;
    const checked={...db.practice.checked,[id]:e.target.checked};
    try{storePractice({...db,practice:{...db.practice,checked}});db.practice.checked=checked;render();}
    catch{e.target.checked=Boolean(db.practice.checked[id]);}
    return;
  }
  if(e.target.hasAttribute('data-pick-lot')){
    const lot=e.target.dataset.pickLot;
    if(e.target.checked)checkedLots.add(lot);else checkedLots.delete(lot);
    selected='';message='';rows();return;
  }
  if(e.target.id==='billing-scope'||e.target.id==='billing-months'){
    batch=e.target.id==='billing-scope'?{scope:e.target.value,months:1}:{...batch,months:Number(e.target.value)};
    filters={};checkedLots.clear();message=selected=focusQueue='';page=1;render();return;
  }
  if(e.target.id==='screen-period'){
    if(!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(e.target.value)||Number(e.target.value.slice(0,4))<1900||Number(e.target.value.slice(0,4))>9998){e.target.value=period;return;}
    period=e.target.value;checkedLots.clear();message=selected='';page=1;rows();
  }
  if(e.target.id==='size'){size=Number(e.target.value);page=1;selected='';rows();}
});
app.addEventListener('submit',e=>{
  if(e.target.id==='year-form'){
    e.preventDefault();
    year=e.target.elements.year.value;page=1;selected='';rows();
    return;
  }
  if(e.target.id==='str-form'){
    e.preventDefault();
    const f=new FormData(e.target), lo=d.dateKey(f.get('from')),hi=d.dateKey(f.get('until'));
    if((f.get('from')&&!lo)||(f.get('until')&&!hi)||(lo&&hi&&hi<lo)){inform('Periksa rentang tanggal STR.',true);return;}
    tower=f.get('tower');strFrom=lo;strTo=hi;page=1;message='';rows();return;
  }
  if(e.target.id!=='range-form')return;
  e.preventDefault();
  const params=new FormData(e.target), f=params.get('from').trim(), u=params.get('until').trim();
  const lo=d.dateKey(f), hi=d.dateKey(u);
  if((f&&!lo)||(u&&!hi)){inform('Gunakan tanggal yang valid dengan format dd/mm/yyyy.',true);return;}
  if(lo&&hi&&lo>hi){inform('Tanggal awal tidak boleh melebihi tanggal akhir.',true);return;}
  from=f;until=u;message='';page=1;selected='';rows();
});
dialog.addEventListener('cancel',e=>{if(dialog.querySelector('[aria-busy=true]'))e.preventDefault();});
dialog.addEventListener('click', async e=>{
  if(dialog.querySelector('[aria-busy=true]'))return;
  const strBtn=e.target.closest('[data-str-action]');
  if(strBtn)return openHandoverAction(strBtn);
  const start=e.target.closest('[data-building-start]');
  if(start&&!practiceMode)return chooseBuilding(start.dataset.buildingStart);
  const remind=e.target.closest('[data-collect]');
  if(remind&&user)return dispatchFinance(remind.dataset);
  const bill=e.target.closest('[data-bill-case]');
  if(bill&&screen==='enquiries'&&bill.dataset.kind==='collection'){
    const task=db.requests.find(r=>r.kind==='collection'&&r.invoiceId===bill.dataset.billCase&&!r.closedDate);
    if(task)return viewCase(task.id);
  }
  if(bill&&screen==='enquiries')return newCase({invoiceId:bill.dataset.billCase,lot:bill.dataset.lot,kind:bill.dataset.kind});
  const proof=e.target.closest('[data-proof]');
  if(proof){
    try{
      const f=await loadProof(JSON.parse(proof.dataset.proof),room);
      if(!safeAttachment(f))throw Error('Lampiran ini tidak dapat diunduh.');
      const link=document.createElement('a');link.download=f.name;link.href=f.data;link.click();
    }catch(error){const el=dialog.querySelector('#form-error');el.textContent=error.message;el.hidden=false;}
    return;
  }
  const linked=e.target.closest('[data-open-wo]');
  if(linked){openLinkedWO(linked.dataset.openWo);return;}
  if(e.target.closest('[data-dialog="cancel"]'))dialog.close();});
function maskDateInput(target) {
  const raw=target.value;
  const selStart=target.selectionStart ?? raw.length;
  const digitsBefore=raw.slice(0,selStart).replace(/\D/g,'').length;
  const digits=raw.replace(/\D/g,'').slice(0,8);
  let formatted='';
  for(let i=0;i<digits.length;i++){
    if(i===2||i===4) formatted+='/';
    formatted+=digits[i];
  }
  target.value=formatted;
  let caret=0, seen=0;
  for(let i=0;i<formatted.length;i++){
    if(/\d/.test(formatted[i])){
      seen++;
      caret=i+1;
      if(seen>=digitsBefore) break;
    }
  }
  if(digitsBefore>=digits.length) caret=formatted.length;
  target.setSelectionRange(caret,caret);
}
dialog.addEventListener('input', e=>{
  const target=e.target;
  if(target.hasAttribute('data-date')){maskDateInput(target);return;}
  if(!target.hasAttribute('data-money')) return;
  const {value,caret}=d.formatMoneyInput(target.value,target.selectionStart ?? undefined);
  target.value=value;
  target.setSelectionRange(caret,caret);
});
app.addEventListener('input', e=>{
  if(e.target.hasAttribute('data-date')) maskDateInput(e.target);
});
render();
if(typeof window!=='undefined'){
  // Keep native pickers and keyboard behavior. Mirror only the selected
  // values too long for one line, including dynamically loaded invoice names.
  const measure=document.createElement('canvas').getContext('2d');
  function fitChoices(){
    if(!dialog.open||!measure)return;
    for(const el of dialog.querySelectorAll('.field > select:not([multiple])')){
      const value=el.selectedOptions[0]?.label||'';
      const style=getComputedStyle(el);
      measure.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
      const width=measure.measureText(value).width+parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+24;
      let copy=el.nextElementSibling?.classList.contains('choice-value')?el.nextElementSibling:null;
      if(!el.clientWidth||width<=el.clientWidth){
        copy?.remove();
        continue;
      }
      if(!copy){
        copy=document.createElement('span');
        copy.className='choice-value';
        copy.setAttribute('aria-hidden','true');
        el.after(copy);
      }
      if(copy.textContent!==value)copy.textContent=value;
    }
  }
  dialog.addEventListener('change',fitChoices);
  dialog.addEventListener('input',e=>{if(e.target.matches('select'))fitChoices();});
  new MutationObserver(fitChoices).observe(dialog,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','open','selected']});
  window.addEventListener('resize',()=>{
    fitChoices();
    syncScrollHint();
    const active=app.querySelector('.menu-group > .menu-trigger[aria-expanded="true"]');
    if(active)fitMenu(active);
  });
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.menu-group'))closeMenus();});
  window.addEventListener('focus',()=>{void refreshRoom();});
  subscribeLocal(next=>{pendingDevice=Math.max(pendingDevice,next);void refreshRoom();});
  dialog.addEventListener('close',()=>{void refreshRoom();});
  setInterval(()=>{if(!document.hidden)void refreshRoom();},5000);
  void refreshRoom();
}
