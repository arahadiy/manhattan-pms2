// Department guards for the demo roles. Runs in the browser only: it keeps departments in their own
// lane during internal testing and is not an authorization boundary (see demo-login.mjs).
const everyone=['cs','eng','fin','master'];
const tenancy=['cs','master'];
const finance=['fin','master'];
const meters=['eng','master'];
const housekeeping=['cs','master','hk'];
const workOrders=['cs','eng','master'];
const master=['master'];

const table=groups=>Object.fromEntries(groups.flatMap(([roles,names])=>names.map(name=>[name,roles])));

const screenRoles=table([
  [[...everyone,'hk'],['home','practice','cases']],
  [everyone,['items','open','done','wo','closed','report']],
  [tenancy,['unit','referrals','lot-type','lot-master','active','inactive','owners','renters']],
  [['cs','fin','master'],['invite','str','invite3','checklist','handover-report']],
  [['eng'],['handover-list']],
  [['eng','fin','master'],['meters']],
  [finance,['monthly','finance','bank','collect','fees','reports','closing','accounts','debtor','ipl','we','approvals']],
  [tenancy,['enquiries']],
  [['eng','master'],['utilities']],
  [finance,['drafts','payments','credit-notes','charges','credits']],
  [['hk','cs','fin','master'],['bons']],
  [meters,['readings']],
  [housekeeping,['hk-contracts']],
  [master,['unit-rates','utility-rates']],
]);

const orderActions=['wo-edit','reply','assign','lines','close','department'];
const actionRoles=table([
  [[...everyone,'hk'],['export','export-grid']],
  [everyone,['request-view','wo-view','print','print-completion']],
  [tenancy,['resolve-referral','refer-old','add-handover','edit-handover','edit-invite','request-add','verify','to-eng','to-cs','create-wo']],
  [workOrders,['wo-add',...orderActions.filter(a=>a!=='department')]],
  [master,['department','approval-approve','approval-reject']],
  [tenancy,['review-wo','enquiry-detail']],
  [['eng','master'],['utility-detail']],
  [tenancy,['unit-edit','owner-add','person-add','renter-add','person-edit','person-end','member-add','person-details',
    'owner-handover','add-invite','check-handover','finish-handover']],
  [master,['item-add','item-edit','type-add','type-edit','type-archive','rate-save','rates-all','utility-save','utility-archive']],
  [meters,['meter-add','meter-edit','meter-confirm']],
  [['eng','fin','master'],['meter-photos']],
  [finance,['delivery','view-month','post-print','preview-print','receipt']],
  [['cs','master','fin','eng'],['handover-view']],
  [['cs','fin','master'],['handover-history','print-handover','print-invite','print-handover-report']],
  [finance,['view-statement','view-invoice','approval-view']],
  [finance,['open-draft','print-statement','account-va','undo-month','post-month','issue-month','service-add','print-invoice','pay-invoice']],
  [['fin'],['charge-void','break-save','credit-save','credit-void','verify-str','invoice-void','credit-note','credit-note-void','payment-reverse']],
  [housekeeping,['contract-add','contract-end','contract-void']],
]);
const importRoles={items:master,meters,'lot-master':tenancy,active:tenancy};

export const canOpen=(role,screen)=>Boolean(screenRoles[screen]?.includes(role));

// Why this role may not perform the action ('' when it may). Unknown actions are denied.
export function denial(role,action,{screen='',order=null}={}) {
  const roles=['import-csv','template-csv'].includes(action)?importRoles[screen]:actionRoles[action];
  if(!roles?.includes(role)) return 'Tindakan ini tidak tersedia untuk departemen Anda.';
  if(['export-grid','export'].includes(action)&&(!canOpen(role,screen)||['enquiries','utilities','approvals','cases'].includes(screen))) return 'Ekspor tidak tersedia untuk tampilan ini.';
  if(role==='cs'&&order&&orderActions.includes(action)&&order.dept!=='CS') {
    return 'WO '+order.id+' ditangani departemen '+order.dept+'. CS hanya mengubah WO CS.';
  }
  if(role==='eng'&&order&&orderActions.includes(action)&&order.dept!=='Engineering') {
    return 'WO '+order.id+' ditangani departemen '+order.dept+'. Engineering hanya mengubah WO Engineering.';
  }
  return '';
}
export const can=(role,action,context)=>!denial(role,action,context);

// Home search opens the unit in a screen the department already has in its menu.
export const unitScreen=role=>({cs:'unit',master:'unit',fin:'monthly',eng:'meters'})[role]||'';
