import * as d from './domain.mjs';
import * as operations from './operations.mjs';
import { createPractice, practiceGuide } from './practice.mjs';
import { operationsScreens, periodScreens, screenHints, caseSearch, operationHandler, stringifyCSV } from './operations-ui.mjs';
import { roomCode, validRoom, savedRoom, rememberRoom, syncRoom } from './sync.mjs';
import { demoUsers, getDemoUser, chooseDemoUser, clearDemoUser } from './demo-login.mjs';
const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const key = 'manhattan-pms2-demo-data-v1';
const practiceKey = 'manhattan-pms2-practice-v1';
function seedDemo() {
  const data=operations.upgrade(d.seed());
  const actor='QA Demo', period=operations.currentPeriod(), date=d.dateJakarta();
  operations.saveUnit(data,{lot:'Q8A',owner:'QA Pemilik Queen',status:'Standard ready'},actor);
  operations.saveUnit(data,{lot:'P8A',owner:'QA Pemilik Prince',status:'Furnished ready'},actor);
  const month=operations.monthBounds(period);
  operations.savePerson(data,{lot:'Q8A',kind:'Penyewa',name:'QA Penyewa Queen',start:month.start,end:month.end},actor);
  operations.saveMeter(data,{lot:'Q8A',period,date,e0:'1900',e1:'2140',w0:'60',w1:'67'},actor);
  operations.saveMeter(data,{lot:'P8A',period,date,e0:'600',e1:'3800',w0:'25',w1:'31'},actor);
  return data;
}
function read() {
  try {
    const saved=JSON.parse(localStorage.getItem(key));
    if(saved&&['units','requests','orders','items'].every(k=>Array.isArray(saved[k]))) return saved;
  } catch { /* Invalid local demo data falls back to the sample workspace. */ }
  return seedDemo();
}
const practiceUsers=[...demoUsers,{role:'hk',name:'QA Housekeeping',label:'Housekeeping'}];
function readPractice(){
  try{
    const saved=JSON.parse(sessionStorage.getItem(practiceKey));
    if(saved?.practice?.cases&&saved.practice.period&&Array.isArray(saved.units)) return saved;
  }catch{ /* Ordinary mode stays available if the training tab has no saved data. */ }
  return null;
}
const restoredPractice=readPractice();
let practiceMode=Boolean(restoredPractice), workspaceVersion=0, practiceLot='';
let db=restoredPractice||operations.upgrade(read());
let user=practiceMode?practiceUsers.find(u=>u.role===db.practice.role)||null:getDemoUser();
let screen=practiceMode?'practice':'home', selected='', page=1, size=25;
let filters = {}, quick = '', message = '', isError = false, period = db.practice?.period||operations.currentPeriod();
let room = savedRoom(), revision = 0, persisting = false, loadingRoom = false;
let year = d.dateJakarta().slice(-4), from = '', until = '';
const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const E = escape;
const tonight = () => d.dateJakarta();
const btn = (name, text, icon = '', extra = '') => `<button type="button" class="button ${extra}" data-action="${name}">${icon ? `<span aria-hidden="true">${icon}</span> ` : ''}${E(text)}</button>`;
const customer = [
  ['items','Item Master File'], ['open','Tenant Request Belum Selesai'], ['done','Tenant Request Selesai'],
  ['wo','Work Order'], ['closed','Work Order Close'], ['report','Work Order Report'],
];
const tenancy = [['lot-type','Lot Type'],['lot-master','Lot Master File'],['active','Active Tenant'],['inactive','Inactive Tenant'],['owners','Ownership History'],['renters','Penyewa']];
const handoverCs = [['invite','Handover Invitation'],['str','Serah Terima'],['invite3','Invitation 3x'],['checklist','Checklist Unit'],['handover-report','Handover Report']];
const handoverEng = [['handover-list','List Handover Unit']];
const hk=[['hk-contracts','Kontrak']];
const master=[['items','Katalog Barang & Jasa'],['unit-rates','IPL & SF per Unit']];
const tenancyStaff=()=>['cs','master'].includes(user?.role);
const housekeepingStaff=()=>tenancyStaff()||practiceMode&&user?.role==='hk';
const debtor = [['debtor','Debtor Account']];
const ar = [['meters','Pembacaan Meter'],['ipl','Penagihan Bulanan'],['we','Generate Invoice WE']];
const tableId = row => String(row.id ?? row.code ?? row.lot);
const titleFor = Object.fromEntries([['home','Home'],...customer,...tenancy,...handoverCs,...handoverEng,...debtor,...ar,...hk,['unit-rates','IPL & SF per Unit']]);
const group = (label, entries) => `<div class="menu-group"><button type="button" class="menu-trigger" aria-expanded="false">${E(label)} <span aria-hidden="true">▾</span></button><div class="dropdown">${entries.map(([id,title])=>`<button type="button" data-screen="${id}"${id===screen?' aria-current="page"':''}>${E(title)}</button>`).join('')}</div></div>`;
const counter = (screen, label, count) => `<button type="button" class="counter" data-screen="${screen}">${label} <span class="badge">${count ?? '—'}</span></button>`;
const pending = () => db.orders.filter(o=>!o.closing);
const requests = (done = false) => db.requests.filter(r=>(r.status===d.statuses[3])===done);
const current = () => getRows().find(r=>tableId(r)===selected);
const tone = status => ({ [d.statuses[0]]:'awaiting',[d.statuses[1]]:'review',[d.statuses[2]]:'progress',[d.statuses[3]]:'done',Pending:'review' }[status] || 'review');
const badge = status => `<span class="status ${tone(status)}">${E(status)}</span>`;
const safeAttachment = f => typeof f?.data === "string" && /^data:(?:image\/(?:png|jpeg|gif|webp)|application\/(?:pdf|octet-stream)|text\/plain);base64,[a-z0-9+/=]+$/i.test(f.data);
const attach = file => safeAttachment(file) ? `<a class="file-link" download="${E(file.name)}" href="${E(file.data)}">${E(file.name)}</a>` : E(file?.name || file || '—');
function shell(content) {
  const hkOnly=practiceMode&&user?.role==='hk';
  const practiceBanner=practiceMode?`<div class="practice-banner"><div><strong>MODE LATIHAN</strong><span>Data fiktif · ${E(db.practice.period)} · tersimpan di tab ini</span></div>
    <div class="practice-actions">${user?btn('practice-guide','Panduan Latihan','')+
      btn('practice-reset','Acak Ulang','↻'):''}${btn('practice-exit','Keluar Mode Latihan','↪')}</div></div>`:'';
  const navigation=user?`<nav class="menu" aria-label="Menu utama"><button type="button" class="menu-trigger" data-screen="home"${screen==='home'?' aria-current="page"':''}>Home</button>
    ${hkOnly?'':(tenancyStaff()?group('Tenancy Management',tenancy):'')+group('Customer Services',customer)+group('Serah Terima Unit',user.role==='eng'?handoverEng:handoverCs)}
    ${housekeepingStaff()?group('Housekeeping',hk):''}${user.role==='master'?group('Master Data',master):''}
    ${user.role==='eng'?group('Account Receivable',ar):['fin','master'].includes(user.role)?group('Debtor',debtor)+group('Account Receivable',ar):''}</nav>`:'';
  app.innerHTML = `<header class="site-header"><div class="brand"><div class="brand-mark" aria-hidden="true">M</div><div><div class="eyebrow">MANAJEMEN PROPERTI · DEMO</div><strong>Manhattan Condominium Medan</strong></div></div>${user ? `<div class="header-actions">${hkOnly?'':counter('wo','WO Pending',pending().length)}${user.role==='cs'?counter('open','Complain',requests().length)+counter('renters','Penyewa Expired',db.people.filter(r=>r.kind==='Penyewa'&&!r.inactive&&r.end<d.dateKey(tonight())).length):''}<span class="user-chip">${E(user.name)}</span>${practiceMode?'':btn('practice-enter','Mode Latihan','')+btn('open-room',room?'Ruang bersama':'Sinkronisasi','↔')}${btn('logout',practiceMode?'Ganti Peran':'Keluar','↪')}</div>` : ''}</header>${navigation}${practiceBanner}<main class="workspace">${content}</main><footer class="site-footer"><strong>Manhattan PMS v2 · Demo</strong><span>CS menangani laporan untuk unit yang sudah STR. Untuk unit yang belum STR: Developer/CR.</span></footer><section class="print-sheet" id="print-sheet" aria-label="Cetakan WO" hidden></section>`;
}
const col = (label, value, html) => ({ label, value, html });
const val = key => o => o[key];
const reqCols = [
  col('No. Complain',val('id')),col('Tgl Laporan',val('date')),col('No. Unit',val('lot')),col('Nama Pelapor',val('name')),
  col('Status Pelapor',val('reporter')),col('Sales / Agent',val('agent')),col('Kategori',val('category')),col('Pelaporan Via',val('via')),
  col('Isi Laporan',val('description')),col('Bersurat?',r=>r.letter?'Ya':'Tidak'),col('Lampiran',r=>r.attachment?.name),
  col('Tgl Verifikasi',val('verifiedDate')),col('Diverifikasi Oleh',val('verifiedBy')),col('Tujuan WO',val('dept')),
  col('Status',val('status'),r=>badge(r.status)),col('No. WO',val('woId')),col('Ditutup Oleh',val('closedBy')),col('Tgl Selesai',val('closedDate')),
];
const orderCols = [
  col('EX/IN',val('type')),col('No. Complain',val('requestId')),col('No. WO',val('id')),col('Jenis WO',val('category')),
  col('Sub Jenis WO',val('subCategory')),col('Tanggal',val('date')),col('Estimasi Selesai',val('estimated')),col('No. Unit',val('lot')),
  col('Nama',val('name')),col('Uraian',val('description')),col('Status',val('status'),o=>badge(o.status)),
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
  col('Harga',i=>i.ratesByType?'Per tipe unit':d.money(i.price)),col('Kelompok',i=>i.group||d.priceGroups[0]),
  col('Satuan',i=>i.quantityUnit||'kali'),col('Kuota',val('quota')),col('Status',i=>i.active===false?'Nonaktif':'Aktif')];
function getRows() {
  switch(screen) {
    case 'items': return db.items;
    case 'open': return requests();
    case 'done': return requests(true);
    case 'wo': return pending();
    case 'closed': return db.orders.filter(o=>o.closing?.closeDate?.slice(-4)===year);
    case 'report': {
      const low=d.dateKey(from), high=d.dateKey(until);
      return db.orders.filter(o=>(!low||d.dateKey(o.date)>=low)&&(!high||d.dateKey(o.date)<=high));
    }
    default: return operationsScreens[screen]?.rows(db,period) || [];
  }
}
const toolbarFor = {
  items:[['item-add','Tambah','＋'],['item-edit','Ubah','✎'],['import-csv','Impor CSV','↑'],['template-csv','Template CSV','↓']],
  open:[['request-add','Input','＋'],['request-view','Lihat','◉'],['verify','Verifikasi','✓'],['to-eng','WO TO ENG','↗'],['to-cs','WO TO CS','↗'],['create-wo','BUAT WO','＋']],
  done:[['request-view','Lihat','◉']],
  wo:[['wo-add','Tambah','＋'],['wo-edit','Ubah','✎'],['reply','Balas Request','↩'],['assign','Tugaskan Petugas','♙'],['lines','Item & Service','▤'],['close','Tutup WO','✓'],['print','Cetak WO','▧']],
  closed:[['wo-view','Lihat','◉'],['print','Cetak WO','▧'],['print-completion','Cetak Penutupan','▧']],
  report:[['wo-view','Lihat','◉'],['print','Cetak WO','▧'],['export','Unduh CSV','↓']],
};
const isRequest = () => ['open','done'].includes(screen);
const columns = () => operationsScreens[screen]?.columns || (screen==='items'?itemCols:isRequest()?reqCols:['closed','report'].includes(screen)?closeCols:orderCols);
const tenancyActions = ['unit-edit','owner-add','person-add','renter-add','person-edit','person-end','member-add','person-details','owner-handover','add-invite','check-handover','finish-handover'];
const catalogueActions = ['item-add','item-edit','type-add','type-edit','type-remove','rate-save','rates-all'];
const groupActions = new Set([...tenancyActions,...catalogueActions.filter(a=>!a.startsWith('item-')),
 'contract-add','contract-end','meter-add','meter-edit','meter-confirm','issue-month','service-add','break-save','credit-save','pay-invoice','view-invoice','import-csv','template-csv']);
const allows = action => {
 if(catalogueActions.includes(action)||screen==='items'&&action==='import-csv') return user?.role==='master';
 if (['meter-add','meter-edit','meter-confirm'].includes(action)||screen==='meters'&&action==='import-csv') return user?.role==='eng';
 if (['issue-month','service-add','break-save','credit-save','pay-invoice'].includes(action)) return ['fin','master'].includes(user?.role);
 if (['contract-add','contract-end'].includes(action)) return housekeepingStaff();
 if (tenancyActions.includes(action)||
    ['lot-master','active'].includes(screen)&&action==='import-csv') return tenancyStaff();
 return true;
};
const toolbar = () => [...(toolbarFor[screen]||operationsScreens[screen]?.toolbar||[]),...(['report'].includes(screen)?[]:[['export-grid','Unduh CSV','↓']])]
 .filter(([action])=>allows(action));
const screenIntro = {
  items:'Daftar harga barang dan jasa untuk Work Order.',open:'Catat, verifikasi, lalu arahkan laporan sebelum membuat WO.',
  done:'Riwayat Tenant Request yang WO-nya sudah ditutup.',wo:'Kelola WO eksternal dan internal hingga selesai.',
  closed:'Cari WO yang sudah ditutup berdasarkan tahun penutupan.',report:'Tampilkan WO berdasarkan tanggal pembuatan dan unduh sebagai CSV.',
};
function grid() {
  const reportFilter = periodScreens.includes(screen) ? '<label>Periode <input id="screen-period" type="month" value="'+E(period)+'"></label>' : screen==='report' ? `<form class="report-filter" id="range-form">${dateField('from','Dari tanggal',from,false)}${dateField('until','Sampai tanggal',until,false)}<button class="button primary">Tampilkan</button></form>` : screen==='closed' ? `<form class="report-filter" id="year-form"><label>Tahun penutupan <select id="year" name="year">${[...new Set([tonight().slice(-4),year,...db.orders.flatMap(o=>o.closing?[o.closing.closeDate.slice(-4)]:[])])].sort().reverse().map(y=>`<option${y===year?' selected':''}>${E(y)}</option>`).join('')}</select></label><button class="button primary">Tampilkan</button></form>` : '';
  const actionHead = inlineActions() ? '<th scope="col">Aksi</th>' : '';
  const pager = screen==='unit-rates' ? '' : pagerControls();
  const label = ['items','unit-rates'].includes(screen)?'MASTER DATA':screen==='hk-contracts'?'HOUSEKEEPING':
    tenancy.some(([id])=>id===screen)?'TENANCY MANAGEMENT':ar.some(([id])=>id===screen)||screen==='debtor'?'FINANCE':
    screen in operationsScreens?'SERAH TERIMA UNIT':'CUSTOMER SERVICES';
  return `<section class="panel"><div class="panel-title"><div><div class="section-kicker">${label}</div><h1>${titleFor[screen]}</h1><p>${screenIntro[screen]||screenHints[screen]||''}</p></div><span class="table-count" id="table-count"></span></div><div class="table-tools"><label>Cari <input type="search" id="smart-search" placeholder="Unit, nama, TR atau WO" value="${E(quick)}"></label>${reportFilter}</div><div class="inline-alert" id="message" role="status" hidden></div><div class="grid-scroll ${screen==='unit-rates'?'rates-scroll':''}" tabindex="0" aria-label="Tabel ${titleFor[screen]}"><table class="data-grid"><thead><tr>${columns().map(c=>`<th scope="col">${c.label}</th>`).join('')}${actionHead}</tr><tr class="filter-row">${columns().map((c,i)=>`<th><input aria-label="Filter ${c.label}" data-filter="${i}" placeholder="Filter…" value="${E(filters[i]??'')}"></th>`).join('')}${inlineActions()?'<th></th>':''}</tr></thead><tbody id="rows"></tbody></table></div><div class="grid-footer"><div class="toolbar">${toolbar().map(([id,label,icon],i)=>btn(id,label,icon,i===0?'primary':'')).join('')}</div>${pager}</div></section>`;
}
const pagerControls=()=>`<div class="pager"><label>Baris <select id="size" aria-label="Ukuran halaman">${[10,25,50,100,150,250].map(n=>`<option${n===size?' selected':''}>${n}</option>`).join('')}</select></label><button type="button" data-action="first" aria-label="Halaman pertama">«</button><button type="button" data-action="prev" aria-label="Halaman sebelumnya">‹</button><span id="page-info"></span><button type="button" data-action="next" aria-label="Halaman berikutnya">›</button><button type="button" data-action="last" aria-label="Halaman terakhir">»</button></div>`;
const filtered = () => getRows().filter(r=>searchRow(r)&&columns().every((c,i)=>String(c.value(r)??'').toLowerCase().includes((filters[i]??'').toLowerCase())));
function searchRow(row) {
 if (!quick) return true;
 if (screen==='lot-master'||screen.startsWith('handover')) return operations.unitSearch(row,quick);
 return caseSearch(row,columns(),db,quick);
}
const inlineActions=()=>screen==='open';
const workAction=(order,action,label)=>screen==='wo'
  ? `<button type="button" class="button row-action row-cell-button" data-action="row-${action}" data-row-id="${E(order.id)}">${E(label||'—')}</button>`
  : E(label||'—');
const rowActionButtons = r => [['to-eng','WO TO ENG'],['to-cs','WO TO CS'],['create-wo','BUAT WO']]
  .map(([id,label]) => `<button type="button" class="button row-action" data-action="${id}" data-row-id="${E(r.id)}">${E(label)}</button>`).join('');
function rows() {
  const target=document.querySelector('#rows');
  if (!target) return;
  const all=filtered(), pageSize=screen==='unit-rates'?Math.max(1,all.length):size, pages=Math.max(1,Math.ceil(all.length/pageSize));
  page=Math.min(page,pages);
  if(!all.some(r=>tableId(r)===selected)) selected='';
  target.innerHTML=all.slice((page-1)*pageSize,page*pageSize).map(r=>{
    const id=tableId(r);
    return `<tr data-id="${E(id)}" tabindex="0" aria-selected="${id===selected}">${columns().map(c=>`<td title="${E(c.value(r)??'')}">${c.html?c.html(r):E(c.value(r)??'—')}</td>`).join('')}${inlineActions()?`<td class="row-actions">${rowActionButtons(r)}</td>`:''}</tr>`;
  }).join('') || `<tr><td class="empty-table" colspan="${columns().length+(inlineActions()?1:0)}">Tidak ada data yang cocok.</td></tr>`;
  document.querySelector('#table-count').textContent=`${all.length} data`;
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
}
function practicePage(){
  const guide=practiceGuide(db,user.role);
  const completed=guide.steps.filter(s=>s.done||s.checked).length;
  return `<section class="panel"><div class="panel-title practice-heading"><div><div class="section-kicker">PANDUAN LATIHAN</div>
    <h1>${E(guide.title)}</h1><p>${E(guide.priority)}</p></div><span class="table-count">${completed} dari ${guide.steps.length} langkah</span></div>
    <div class="practice-intro"><p>Mulai dari langkah pertama atau pilih kasus yang ingin dicoba. Tugas yang tersimpan akan ditandai otomatis. Tandai sendiri langkah yang hanya perlu diperiksa.</p>
    <div class="practice-roles" aria-label="Peran latihan">${practiceUsers.map(u=>`<button type="button" class="button" data-action="login-${u.role}" aria-pressed="${user.role===u.role}">${E(u.label)}</button>`).join('')}</div></div>
    <ol class="practice-list">${guide.steps.map(s=>`<li><div><h2>${E(s.title)}</h2>
      ${s.query?`<p class="practice-ref">${E(s.query)}</p>`:''}<p>${E(s.detail)}</p></div>
      <div class="practice-step-actions"><button type="button" class="button primary" data-practice-step="${E(s.id)}">Buka ${E(titleFor[s.screen])}</button>
      ${s.done?'<span class="status done">✓ Selesai</span>':`<label class="check-option practice-check"><input type="checkbox" data-practice-check="${E(s.id)}" ${s.checked?'checked':''}> Tandai selesai</label>`}</div>
    </li>`).join('')}</ol></section>`;
}
function home() {
  if(practiceMode&&user.role==='hk') return practicePage();
  return `<section class="panel"><div class="panel-title"><div><div class="section-kicker">RINGKASAN PROYEK</div><h1>Home</h1><p>Manhattan Condominium Medan · data simulasi</p><label class="home-search">Cari Unit / Penghuni <input type="search" id="home-search" placeholder="Q 7A, Queen, atau nama"><span id="home-results" aria-live="polite"></span></label></div><span class="table-count">1 proyek</span></div><div class="stats-grid"><div class="stat"><span>Unit Sudah STR</span><strong>${db.units.filter(u=>u.str).length}</strong></div><div class="stat"><span>WO Pending</span><strong>${pending().length}</strong></div></div><div class="panel-title"><h2>Ringkasan Tenant Request</h2></div><div class="grid-scroll"><table class="data-grid"><thead><tr>${d.statuses.map(s=>`<th scope="col">${badge(s)}</th>`).join('')}</tr></thead><tbody><tr>${d.statuses.map(s=>`<td><button type="button" data-screen="${s===d.statuses[3]?'done':'open'}" data-status-filter="${E(s)}">${db.requests.filter(r=>r.status===s).length}</button></td>`).join('')}</tr></tbody></table></div></section>`;
}
function render() {
  if (!user) { shell(`<section class="login-panel"><div class="section-kicker">MANHATTAN PMS V2</div><h1>Masuk ke demo</h1><p>Pilih peran untuk mencoba alur kerja dengan data simulasi. Tidak memerlukan kata sandi.</p><div class="login-actions">${(practiceMode?practiceUsers:demoUsers).map(u=>btn('login-'+u.role,'Masuk sebagai '+u.label,'→',u.role==='cs'?'primary':'')).join('')}</div></section>`); return; }
  shell(screen==='practice'&&practiceMode?practicePage():screen==='home'?home():screen in toolbarFor||screen in operationsScreens?grid():`<section class="panel"><div class="panel-title"><h1>${E(titleFor[screen])}</h1></div><div class="notice"><strong>Belum tersedia dalam demo ini.</strong><p>Fokus draft ini adalah alur laporan penghuni sampai Work Order ditutup. Buka menu Customer Services untuk mencoba.</p></div></section>`);
  rows();
}
function go(id,status) {
  if(id==='practice'&&!(practiceMode&&user)) return;
  if(id!=='practice'&&!Object.hasOwn(titleFor,id)) return;
  if(id==='unit-rates'&&user?.role!=='master'||id==='hk-contracts'&&!housekeepingStaff()) return;
  if(user?.role==='hk'&&!['home','practice','hk-contracts'].includes(id)) return;
  screen=id; filters={}; quick=''; selected=''; message=''; page=1; practiceLot='';
  if(status) filters[14]=status;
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
  const form=dialog.querySelector('form');
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(!submit) return;
    const button=form.querySelector('[type=submit]');
    if(persisting)return;
    button.disabled=true;
    const snapshot=JSON.stringify(db);
    try {
      const f=new FormData(form), values=Object.fromEntries(f.entries());
      for(const name of Object.keys(values)){
        if(name!=='csv'&&values[name] instanceof File){
          const f=values[name];
          if(!f.size){values[name]=null;continue;}
          if(['photo','beforePhoto'].includes(name)&&!f.type.startsWith('image/')) throw new Error('Foto penutupan harus berupa gambar.');
          const shrunk=f.type.startsWith('image/')?await shrinkImage(f):null;
          if(shrunk){values[name]=shrunk;continue;}
          if(f.size>750*1024)throw new Error('Berkas terlalu besar. Batas unggahan demo 750 KB.');
          const data=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=fail;r.readAsDataURL(f);});
          values[name]={name:f.name,data};
        }
      }
      await submit(values,f);
    }catch(err){
      if(err.status!==409) db=operations.upgrade(JSON.parse(snapshot));
      const el=dialog.querySelector('#form-error');
      if(el){el.textContent=err.name==='QuotaExceededError'?'Penyimpanan demo penuh. Gunakan berkas lebih kecil.':err.message;el.hidden=false;}
    }finally{button.disabled=false;}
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
function enterPractice(role){
  const next=createPractice(crypto.getRandomValues(new Uint32Array(1))[0]);
  next.practice.role=role;
  storePractice(next);
  workspaceVersion++; practiceMode=true; db=next; period=next.practice.period;
  dialog.close(); go('practice');
}
function exitPractice(){
  sessionStorage.removeItem(practiceKey);
  workspaceVersion++; practiceMode=false;
  db=operations.upgrade(read()); revision=0; period=operations.currentPeriod();
  user=getDemoUser(); dialog.close(); go('home'); void refreshRoom();
}
function practicePrompt(action){
  const reset=action==='practice-reset';
  if(action==='practice-enter'){
    try{enterPractice(user.role);}catch(e){
      modal('Mode Latihan',detail('Penyimpanan','Tab ini tidak dapat menyimpan latihan. '+e.message));
    }
    return;
  }
  modal(reset?'Acak ulang data latihan?':'Keluar dari Mode Latihan?',
    detail('Data latihan',reset?'Kasus baru menggantikan latihan dan progres dalam tab ini.':'Data dan progres latihan dalam tab ini akan dihapus.'),
    ()=>reset?enterPractice(user.role):exitPractice(),reset?'Acak ulang':'Keluar dari latihan');
}
function navigatePractice(id){
  const step=practiceGuide(db,user.role).steps.find(s=>s.id===id);
  if(!step) return;
  period=step.period;
  go(step.screen);
  quick=step.query;
  practiceLot=db.units.some(u=>u.lot===quick)?quick:'';
  if(document.querySelector('#smart-search')) document.querySelector('#smart-search').value=quick;
  rows();
}
async function saveChanges(){
  if(practiceMode){storePractice(db);return;}
  if(!room){localStorage.setItem(key,JSON.stringify(db));return;}
  if(!revision) throw Error('Muat ruang bersama sebelum menyimpan perubahan.');
  persisting=true;
  try {
    const saved=await syncRoom(room,'PUT',{state:db,revision});
    revision=saved.revision;
  } catch(error) {
    if(error.status===409){
      let latest;
      try{latest=await syncRoom(room);}catch{error.status=503;throw error;}
      db=operations.upgrade(latest.state);
      revision=latest.revision;
    }
    throw error;
  } finally {persisting=false;}
}
async function finish(text) {
  await saveChanges();
  dialog.close(); message=text;isError=false;render();
}
async function refreshRoom(){
  if(practiceMode||!room||persisting||loadingRoom||dialog.open) return;
  loadingRoom=true;
  const code=room, version=workspaceVersion;
  try {
    const fresh=await syncRoom(code);
    if(!practiceMode&&version===workspaceVersion&&room===code&&fresh.revision>revision&&!persisting&&!dialog.open){
      db=operations.upgrade(fresh.state);
      revision=fresh.revision;
      render();
    }
  } catch { /* The existing screen remains usable during a failed background refresh. */ }
  finally{loadingRoom=false;}
}
function roomDialog(){
  if(room){
    modal('Ruang Demo Bersama',input('share','Kode ruang',room,{attrs:'readonly'} )+
      '<p class="wide muted">Bagikan kode hanya kepada peserta demo. Perubahan ruang terlihat di perangkat lain yang menggunakan kode ini.</p>'+
      '<button type="button" class="button wide" data-leave-room>Keluar dari ruang</button>',null);
    dialog.querySelector('[data-leave-room]').addEventListener('click',()=>{
      room='';revision=0;rememberRoom('');db=operations.upgrade(read());dialog.close();render();
    });
    return;
  }
  modal('Sinkronisasi Demo',input('code','Kode ruang (kosong untuk membuat ruang baru)','',{attrs:'autocomplete="off" spellcheck="false"'})+
    '<p class="wide muted">Gunakan hanya data simulasi. Buat kode ruang untuk menyinkronkan perangkat, atau masukkan kode yang dibagikan kepada Anda.</p>',
    async v=>{
      const code=v.code.trim().toLowerCase()||roomCode();
      if(!validRoom(code))throw Error('Kode ruang tidak valid.');
      if(v.code.trim()){
        const remote=await syncRoom(code);
        db=operations.upgrade(remote.state);revision=remote.revision;
      }else{
        const created=await syncRoom(code,'POST',{state:db,revision:0});
        revision=created.revision;
      }
      room=code;rememberRoom(room);dialog.close();render();roomDialog();
    },'Buka Ruang');
}

function requestInput() {
  modal('Input Tenant Request',dateField('date','Tgl Laporan',tonight())+lot()+input('name','Nama Pelapor','',{required:true})+
    select('reporter','Status Pelapor',options(['Pemilik','Penyewa']))+input('agent','Nama Sales / Agent')+
    select('category','Kategori Laporan',options(d.categories.map(c=>c.name)))+select('via','Pelaporan Via',options(d.channels))+
    textarea('description','Isi Laporan')+field('letter','Bersurat?','<input type="checkbox" name="letter">')+file('attachment','Lampiran'),v=>{
      v.lot=v.lot.toUpperCase().trim();v.letter=!!v.letter;
      const r=d.addRequest(db,v);selected=r.id;return finish(`Laporan ${r.id} tercatat sebagai Pesan Diterima.`);
  });
}
const detail = (label,val) => `<div class="field"><span>${E(label)}</span><div>${E(val==null||val===''?'—':val)}</div></div>`;
function requestView(r) {
  modal(`Tenant Request ${r.id}`,reqCols.map(c=>detail(c.label,c.value(r))).join('')+
    `<div class="field wide"><span>Unduh lampiran</span><div>${attach(r.attachment)}</div></div>`);
}
function verify(r){
  modal(`Verifikasi ${r.id}`,dateField('date','Tgl Verifikasi',tonight())+input('by','Diverifikasi Oleh',user.name,{attrs:'readonly'}),v=>{
    d.verifyRequest(db,r.id,v);return finish(`${r.id} sudah diverifikasi: Dalam Pengecekan.`);
  });
}
async function route(r,dept) {
  const before=structuredClone(db);
  try {
    d.routeRequest(db,r.id,dept);
    await finish(`${r.id} diteruskan ke ${dept}: Dalam Proses.`);
  } catch (err) {
    if(err.status!==409) db=before;
    inform(err.message,true);
  }
}
async function requestRowAction(action,id) {
  const r=db.requests.find(x=>x.id===id);
  if(!r) return;
  selected=id;
  if(action==='create-wo'){openCreateWO(r);return;}
  const before=structuredClone(db);
  try {
    d.routeRequest(db,id,action==='to-eng'?'Engineering':'CS');
    await finish(`${id} diteruskan ke ${action==='to-eng'?'Engineering':'CS'}: Dalam Proses.`);
  } catch (err) {
    if(err.status!==409) db=before;
    inform(err.message,true);
  }
}
function openCreateWO(r){
  const blocker=d.woBlocker(r);
  if(blocker){inform(blocker,true);return;}
  message='';rows();orderForm(null,r);
}
function orderForm(existing=null,request=null){
  const editing=!!existing, o=existing||request||{};
  const defaultDate=editing?o.date:tonight();
  const categoryChoices=d.categories.map(c=>[c.name,`${c.name} (${c.dept})`]);
  const initialCategory=o.category || '';
  const fields=request ? detail('No. Complain',request.id)+detail('No. Unit',request.lot)+detail('Uraian',request.description) :
    (editing?select('type','Tipe WO',[[o.type,o.type==='EX'?'Eksternal':'Internal']],o.type):detail('Tipe WO','Internal')+`<input type="hidden" name="type" value="IN">`)+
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
      const result=request?d.createWO(db,request.id,v):editing?d.editWO(db,o.id,v):d.addWO(db,v);
      if(!request)selected=result.id;
      return finish(`WO ${result.id} ${editing?'diperbarui':'dibuat'}.`);
    });
  const form=dialog.querySelector('form');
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
    v=>{ d.assignDepartment(db,o.id,v.dept);return finish('Departemen WO diperbarui.'); });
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
  const rows=active.map(l=>`<tr><td>${E(l.code)}</td><td>${E(l.description)}</td><td>${l.qty}</td><td>${d.money(l.price)}</td><td>${E(l.note||'—')}</td><td>${d.money(l.total??l.qty*l.price)}</td>${removable?`<td><button type="button" class="button danger" data-remove="${E(l.id)}">Hapus</button></td>`:''}</tr>`).join('');
  return `<div class="grid-scroll wide"><table class="data-grid small-grid"><thead><tr><th>Kode</th><th>Deskripsi</th><th>Jml</th><th>Harga</th><th>Catatan</th><th>Subtotal</th>${removable?'<th>Aksi</th>':''}</tr></thead><tbody>${rows||`<tr><td colspan="${removable?7:6}">Belum ada barang/jasa.</td></tr>`}</tbody><tfoot><tr><th colspan="5">Total</th><td>${d.money(active.reduce((n,l)=>n+(l.total??l.qty*l.price),0))}</td>${removable?'<td></td>':''}</tr></tfoot></table></div>`;
}
function lines(o) {
  // A failed save restores db from a copy, so always work on the order as it is in db now.
  o=db.orders.find(x=>x.id===o.id)||o;
  const unit=operations.lotOf(db,o.lot);
  const items=db.items.filter(i=>i.active!==false&&!d.isPackage(i)&&d.itemRate(i,unit)!=null);
  modal(`Item & Service · ${o.id}`,itemTable(o,true)+select('code','Pilih Item',options(items.map(i=>[i.code,`${i.description} · ${d.money(d.itemRate(i,unit))}`])))+
    input('qty','Jumlah','1',{attrs:'inputmode="decimal"',required:true})+input('note','Catatan','',{wide:true})+
    '<p class="wide" id="line-hint">Pilih item untuk melihat subtotal.</p>',async v=>{
      d.addLine(db,o.id,{...v,qty:Number(v.qty.replace(',','.'))});await saveChanges();rows();lines(o);
    },'Tambah Item');
  const form=dialog.querySelector('form');
  form.querySelector('[data-dialog="cancel"]:not([aria-label])').textContent='Tutup';
  form.addEventListener('input',()=>{
    const item=items.find(i=>i.code===form.elements.code.value), price=d.itemRate(item,unit);
    document.querySelector('#line-hint').textContent=item?`Harga ${d.money(price)} / ${item.quantityUnit||'kali'} · Subtotal ${d.money(price*(Number(form.elements.qty.value.replace(',','.'))||0))}`:'Pilih item untuk melihat subtotal.';
  });
  form.addEventListener('click',async e=>{
    const id=e.target.closest('[data-remove]')?.dataset.remove;
    if(!id||persisting)return;
    const snapshot=JSON.stringify(db);
    try{d.removeLine(db,o.id,id);await saveChanges();rows();lines(o);}
    catch(err){if(err.status!==409)db=operations.upgrade(JSON.parse(snapshot));const target=form.querySelector('#form-error');target.hidden=false;target.textContent=err.message;}
  });
}
function closing(o) {
  modal(`Tutup Work Order · ${o.id}`,detail('No. WO',o.id)+detail('Tanggal WO',o.date)+
    dateField('startDate','Tgl Mulai',o.date)+input('startTime','Jam Mulai','08:00',{type:'time',required:true})+
    dateField('closeDate','Tgl Penutupan',tonight())+input('closeTime','Jam Penutupan',d.timeJakarta(),{type:'time',required:true})+
    input('by','Ditangani Oleh',user.name,{attrs:'readonly'})+textarea('action','Tindakan yang Dilakukan','',true)+file('beforePhoto','Foto sebelum pekerjaan','image/*')+
    file('photo','Foto setelah pekerjaan','image/*')+
    '<label class="check-option wide"><input type="checkbox" name="signed" required> Saya memeriksa pekerjaan dan menandatangani penutupan.</label>',v=>{
      if(o.type==='EX'&&(!v.beforePhoto||!v.photo)) throw Error('Lengkapi foto sebelum dan sesudah untuk WO penghuni.');
    d.closeWO(db,o.id,v);selected='';return finish(`WO ${o.id} ditutup.${o.requestId?` Laporan ${o.requestId} berstatus Selesai.`:''}`);
    });
}
function woView(o) {
  const closing=o.closing;
  modal(`Rincian Work Order · ${o.id}`,
    orderCols.map(c=>detail(c.label,c.value(o))).join('')+itemTable(o)+
    (closing?detail('Mulai',`${closing.startDate} ${closing.startTime}`)+detail('Penutupan',`${closing.closeDate} ${closing.closeTime}`)+detail('Ditutup Oleh',closing.by)+detail('Tindakan',closing.action)+detail('Tanda tangan',closing.signedAt?closing.by:'')+`<div class="field wide"><span>Foto pekerjaan</span><div>Sebelum · ${attach(closing.beforePhoto)}</div><div>Sesudah · ${attach(closing.photo)}</div></div>`:'')+
    (o.replies?.length?`<div class="field wide"><span>Riwayat Tanggapan</span>${o.replies.map(r=>`<div class="notice"><strong>${E(r.by)} · ${E(r.date)}</strong><p>${E(r.text)}</p>${attach(r.attachment)}</div>`).join('')}</div>`:''));
}
function print(o,completion=false) {
  const sheet=document.querySelector('#print-sheet');
  sheet.innerHTML=`<header><h1>Manhattan Condominium Medan</h1><p>WORK ORDER · ${practiceMode?'MODE LATIHAN':'DOKUMEN DEMO'}</p></header><h2>${E(o.id)}</h2><div class="form-grid">${detail('No. Unit',o.lot)+detail('Nama',o.name)+detail('Tanggal',o.date)+detail('Diminta Oleh',o.requestBy)}</div><h3>Uraian</h3><p>${E(o.description)}</p><h3>Item & Service</h3>${itemTable(o)}`;
  if(completion&&o.closing){
    const c=o.closing;
    const photos=[['Sebelum',c.beforePhoto],['Sesudah',c.photo]].map(([label,f])=>
      safeAttachment(f)&&f.data.startsWith('data:image/')?`<figure><img src="${E(f.data)}" alt="${label}"><figcaption>${label}</figcaption></figure>`:'').join('');
    sheet.innerHTML=`<header><h1>Manhattan Condominium Medan</h1><p>LAPORAN PENUTUPAN · ${practiceMode?'MODE LATIHAN':'DEMO'}</p></header><h2>${E(o.id)}</h2><div class="form-grid">${detail('Unit',o.lot)+detail('Mulai kerja',c.startDate+' '+c.startTime)+detail('Penutupan',c.closeDate+' '+c.closeTime)+detail('Durasi',d.duration(o).text)+detail('Petugas',c.by)+detail('Tanda tangan',c.signedAt?c.by:'')}</div><h3>Tindakan</h3><p>${E(c.action)}</p><div class="print-photos">${photos}</div>`;
  }
  sheet.hidden=false;
  window.print();
  sheet.hidden=true;
}
function download(name,contents){
  const url=URL.createObjectURL(new Blob(['\uFEFF',contents],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportCsv(){
  const cols=columns(), report=screen==='report';
  const head=[...cols.map(c=>c.label),...(report?['Total Item (Rp)']:[])];
  const values=filtered().map(row=>[...cols.map(c=>c.value(row)),...(report?[row.lines.filter(l=>!l.removed).reduce((n,l)=>n+(l.total??l.qty*l.price),0)]:[])]);
  download((practiceMode?'latihan-':'')+(report?'work-order-demo.csv':screen+'-demo.csv'),stringifyCSV([head,...values]));
}
const handleOperation = operationHandler({modal,input,dateField,select,options,textarea,lot,file,detail,field,E,today:tonight,dialog,
 model:operations,currency:d.money,download,replaceState:v=>{db=v;}});

app.addEventListener('click', e=>{
  const jump=e.target.closest('[data-practice-step]');
  if(jump&&practiceMode&&user){navigatePractice(jump.dataset.practiceStep);return;}
  const pickedUnit=e.target.closest('[data-home-lot]');
  if(pickedUnit){
    go('lot-master');quick=pickedUnit.dataset.homeLot;rows();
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
      if(!order) return;
      selected=rowId;
      if(action==='row-department') department(order);
      if(action==='row-assign') assign(order);
      if(action==='row-lines') lines(order);
    }
    return;
  }
  const action=e.target.closest('[data-action]')?.dataset.action;
  const row=e.target.closest('tr[data-id]');
  const trigger=e.target.closest('.menu-group > .menu-trigger');
  if(trigger) {
    const next=trigger.getAttribute('aria-expanded')!=='true';
    app.querySelectorAll('.menu-group > .menu-trigger').forEach(b=>b.setAttribute('aria-expanded','false'));
    trigger.setAttribute('aria-expanded',String(next));
    return;
  }
  app.querySelectorAll('.menu-group > .menu-trigger').forEach(b=>b.setAttribute('aria-expanded','false'));
  if(nav){go(nav.dataset.screen,nav.dataset.statusFilter);return;}
  if(row){selectRow(row);return;}
  if(!action)return;
  if(persisting){inform('Sedang menyimpan ruang. Coba lagi sesaat.',true);return;}
  if(action.startsWith('login-')){
    const role=action.slice(6);
    if(practiceMode){
      const next=practiceUsers.find(u=>u.role===role);
      if(!next) return;
      storePractice({...db,practice:{...db.practice,role}});
      db.practice.role=role; user=next; go('practice');
    } else {user=chooseDemoUser(role);go('home');}
    return;
  }
  if(action==='practice-guide'&&practiceMode){go('practice');return;}
  if(action==='practice-enter'&&user&&!practiceMode||
     action==='practice-reset'&&user&&practiceMode||action==='practice-exit'&&practiceMode){practicePrompt(action);return;}
  if(action==='open-room'&&!practiceMode){roomDialog();return;}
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
  if(!allows(action)) return;
  if(action==='item-add'){itemForm();return;}
  if(action==='request-add'){requestInput();return;}
  if(action==='wo-add'){orderForm();return;}
  if(action==='export'||action==='export-grid'){exportCsv();return;}
  if(groupActions.has(action)){
    if(!allows(action)) return;
    try {handleOperation(action,current(),{db,period,screen,actor:user.name,finish,practiceLot});}
    catch(error){inform(error.message,true);}
    return;
  }
  const r=current();
  if(!r){inform('Pilih baris terlebih dahulu!',true);return;}
  switch(action){
    case 'item-edit':itemForm(r);break;
    case 'request-view':requestView(r);break;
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
    case 'print-completion':print(r,true);break;
  }
});
function selectRow(row){
  selected=row.dataset.id;message='';
  app.querySelectorAll('[data-id]').forEach(el=>el.setAttribute('aria-selected',String(el===row)));
  document.querySelector('#message').hidden=true;
}
app.addEventListener('keydown',e=>{
  if(e.target.matches('[data-id]')&&['Enter',' '].includes(e.key)){e.preventDefault();selectRow(e.target);}
  if(e.key==='Escape')app.querySelectorAll('.menu-group > .menu-trigger').forEach(b=>b.setAttribute('aria-expanded','false'));
});
app.addEventListener('input',e=>{
  if(e.target.id==='smart-search'){quick=e.target.value;page=1;practiceLot='';rows();return;}
  if(e.target.id==='home-search'){
    const q=e.target.value.trim();
    const hits=q?db.units.filter(u=>operations.unitSearch(u,q)||db.people.some(p=>p.lot===u.lot&&p.name.toLowerCase().includes(q.toLowerCase()))).slice(0,12):[];
    document.querySelector('#home-results').innerHTML=hits.map(u=>'<button type="button" data-home-lot="'+E(u.lot)+'">'+E(u.lot+(u.name?' · '+u.name:''))+'</button>').join('')||(q?'Unit belum ditemukan.':'');
    return;
  }
  if(e.target.hasAttribute('data-filter')){filters[e.target.dataset.filter]=e.target.value;page=1;rows();}
});
app.addEventListener('change',e=>{
  if(practiceMode&&e.target.hasAttribute('data-practice-check')){
    const id=e.target.dataset.practiceCheck;
    const checked={...db.practice.checked,[id]:e.target.checked};
    try{storePractice({...db,practice:{...db.practice,checked}});db.practice.checked=checked;render();}
    catch{e.target.checked=Boolean(db.practice.checked[id]);}
    return;
  }
  if(e.target.id==='screen-period'&&e.target.value){period=e.target.value;selected='';page=1;rows();}
  if(e.target.id==='size'){size=Number(e.target.value);page=1;selected='';rows();}
});
app.addEventListener('submit',e=>{
  if(e.target.id==='year-form'){
    e.preventDefault();
    year=e.target.elements.year.value;page=1;selected='';rows();
    return;
  }
  if(e.target.id!=='range-form')return;
  e.preventDefault();
  const params=new FormData(e.target), f=params.get('from').trim(), u=params.get('until').trim();
  const lo=d.dateKey(f), hi=d.dateKey(u);
  if((f&&!lo)||(u&&!hi)){inform('Gunakan tanggal yang valid dengan format dd/mm/yyyy.',true);return;}
  if(lo&&hi&&lo>hi){inform('Tanggal awal tidak boleh melebihi tanggal akhir.',true);return;}
  from=f;until=u;message='';page=1;selected='';rows();
});
dialog.addEventListener('click', e=>{if(e.target.closest('[data-dialog="cancel"]'))dialog.close();});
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
  const digits=target.value.replace(/[^0-9]/g,'').slice(0,15);
  let after=target.value.slice(target.selectionStart ?? target.value.length).replace(/[^0-9]/g,'').length;
  target.value=d.money(Number(digits)||0);
  let caret=target.value.length;
  while(after>0 && caret>3) {
    caret--;
    if(/[0-9]/.test(target.value[caret])) after--;
  }
  target.setSelectionRange(caret,caret);
});
app.addEventListener('input', e=>{
  if(e.target.hasAttribute('data-date')) maskDateInput(e.target);
});
render();
if(typeof window!=='undefined'){
  window.addEventListener('focus',()=>{void refreshRoom();});
  window.addEventListener('storage',event=>{
    if(!practiceMode&&!room&&event.key===key&&!dialog.open&&!persisting){db=operations.upgrade(read());render();}
  });
  setInterval(()=>{if(!document.hidden)void refreshRoom();},5000);
  void refreshRoom();
}
