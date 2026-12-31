import {addDays,beforeHandover,channels,dateJakarta,dateKey,money} from './domain.mjs';
import {activePerson,normalizeCode,outstanding,peopleTypes,periodLabel} from './operations.mjs';
import {createCase,eligibleInvoices} from './cases.mjs';

const kinds=[
  ['technical','Masalah teknis'],['service','Layanan penghuni'],['cleaning','Kebersihan'],
  ['dispute','Keberatan tagihan'],['billing','Pertanyaan tagihan'],
  ['collection','Tindak lanjut tunggakan'],['other','Lainnya']
];
const destinations={
  technical:'Engineering',service:'CS',cleaning:'Housekeeping',
  dispute:'Finance',billing:'Finance',collection:'Finance'
};
const teams=[['CS','TR / CS'],'Housekeeping','Finance',['Security','Security (keamanan)'],['Management','Manajemen']];
const technical=[
  ['Mekanikal','AC, pompa atau mesin'],['Elektrikal','Listrik atau lampu'],['Plumbing','Air, pipa atau kebocoran']
];
const channelNames={Phone:'Telepon',Visit:'Kunjungan',Letter:'Surat','Social Media':'Media sosial','In Person Recording':'Tatap muka'};
const options=(items)=>[['','Pilih…'],...items];

function billLabel(i){
  const type=i.kind==='OT'?'Layanan':i.scope==='ipl'?'IPL/SF':i.scope==='we'?'Air & listrik':'Gabungan';
  const balance=outstanding(i);
  return [i.id,periodLabel(i.period),type,i.party,balance>0?'Sisa '+money(balance):'Lunas'].filter(Boolean).join(' · ');
}

export function caseIntake(db,{modal,dialog,E,field,input,select,lot,dateField,textarea,file,actor,role,onCreated},
  {lot:initialLot='',invoiceId='',kind='',sample=null}={}){
  const today=dateJakarta();
  const body=lot(initialLot)+select('kind','Jenis permintaan',options(kinds),kind||(invoiceId?'dispute':''))+
    '<div id="case-route" class="notice wide" role="status"></div>'+
    '<div class="wide" id="case-technical" hidden>'+select('category','Apa yang perlu diperiksa?',options(technical))+'</div>'+
    '<div class="wide" id="case-department" hidden>'+select('dept','Departemen tujuan',options(teams))+'</div>'+
    '<div class="wide" id="case-bills" hidden></div>'+
    select('reporter','Status penghuni',options(peopleTypes),sample?.party||'')+
    input('name','Nama penghuni',sample?.recipient||'',{required:true,attrs:'list="case-names" autocomplete="off" placeholder="Pilih atau ketik nama"'})+
    '<datalist id="case-names"></datalist>'+
    textarea('description','Apa yang perlu ditindaklanjuti?',sample?'Penghuni merasa sudah membayar. Mohon periksa sisa tagihan.':'',true)+
    select('via','Cara komunikasi',options(channels.map(c=>[c,channelNames[c]||c])),sample?'WhatsApp':'')+
    dateField('due','Target selesai',addDays(today,1))+
    '<details class="wide notice"><summary>Petugas, tanggal laporan dan lampiran</summary><div class="form-grid">'+
    input('pic','Penanggung jawab','',{attrs:'placeholder="Otomatis sesuai tim"'})+
    dateField('date','Tanggal laporan',today)+input('agent','Sales / agen')+
    field('letter','Ada surat','<input type="checkbox" name="letter">')+
    file('attachment','Lampiran')+'</div></details>';
  modal('Catat permintaan',body,v=>{
    const r=createCase(db,{...v,letter:!!v.letter},actor,role);
    return onCreated(r);
  },'Simpan permintaan');

  const form=dialog.querySelector('form');
  const control=name=>form.elements.namedItem(name);
  const show=(id,name,visible)=>{
    form.querySelector(id).hidden=!visible;
    control(name).disabled=!visible;
  };
  const bills=form.querySelector('#case-bills');
  const route=form.querySelector('#case-route');
  let lastBills, lastNames;
  function refresh(){
    const code=normalizeCode(control('lot').value);
    const unit=db.units.find(u=>normalizeCode(u.lot)===code);
    const date=control('date').value;
    const type=control('kind').value;
    const team=type==='other'?control('dept').value:destinations[type];
    const finance=team==='Finance';
    const early=unit&&dateKey(date)&&beforeHandover(unit,date);
    const referral=early&&!finance;
    show('#case-technical','category',type==='technical');
    show('#case-department','dept',type==='other');
    const reporter=control('reporter').value;
    const nameKey=[unit?.lot,reporter,date].join('|');
    if(nameKey!==lastNames){
      lastNames=nameKey;
      const names=new Set();
      if(unit&&reporter){
        if(reporter==='Pemilik'&&unit.name)names.add(unit.name);
        for(const p of db.people){
          if(p.lot===unit.lot&&p.kind===reporter&&activePerson(p,dateKey(date)))names.add(p.name);
        }
      }
      form.querySelector('#case-names').innerHTML=[...names].map(n=>'<option value="'+E(n)+'"></option>').join('');
    }

    const mustLink=type==='dispute'||type==='collection'||Boolean(early);
    const billKey=finance&&unit?[unit.lot,type,mustLink].join('|'):'';
    if(billKey!==lastBills){
      const selected=lastBills===undefined?invoiceId:control('invoiceId')?.value;
      lastBills=billKey;
      bills.hidden=!billKey;
      bills.innerHTML='';
      if(billKey){
        const matches=eligibleInvoices(db,unit.lot,type).sort((a,b)=>String(b.period).localeCompare(a.period)||b.id.localeCompare(a.id));
        if(matches.length){
          const choices=[['',mustLink?'Pilih tagihan…':'Tanpa nomor tagihan'],...matches.map(i=>[i.id,billLabel(i)])];
          bills.innerHTML=select('invoiceId','Tagihan unit '+unit.lot,choices,selected,mustLink);
        }else{
          const empty=type==='collection'?'Tidak ada sisa tagihan untuk unit ini.':'Belum ada tagihan yang dapat dipilih untuk unit ini.';
          bills.innerHTML='<p class="'+(mustLink?'inline-alert':'muted')+'">'+empty+
            (!mustLink?' Anda tetap bisa melanjutkan tanpa nomor tagihan.':!early?' Untuk pertanyaan umum, pilih Pertanyaan tagihan.':'')+'</p>';
        }
      }
    }
    const label=team==='CS'?'TR / CS':team;
    let hint='Pilih unit dan jenis permintaan untuk melihat tim yang menangani.';
    if(code&&!unit)hint='Pilih nomor unit yang terdaftar, misalnya Q8A.';
    else if(type==='other'&&!team)hint='Pilih departemen yang akan menindaklanjuti permintaan ini.';
    else if(referral)hint='Unit belum serah terima. Hubungi Developer/CR secara terpisah lalu catat jawabannya di sini.';
    else if(finance)hint='Finance akan memeriksa laporan ini. '+(early?'Unit belum serah terima, jadi pilih tagihan terkait. ':'')+'Saldo tidak berubah saat laporan disimpan.';
    else if(type==='technical')hint='Sistem akan membuat perintah kerja (WO) untuk Engineering. TR memantau sampai penghuni mengonfirmasi hasilnya.';
    else if(team)hint=['Security','Management'].includes(team)
      ?'TR perlu menghubungi '+label+' dan mencatat hasilnya di sini. Tidak ada pesan otomatis.'
      :label+' menangani permintaan ini. TR mengonfirmasi hasilnya dengan penghuni.';
    route.textContent=hint;
  }
  const change=e=>{
    if(['lot','kind','dept','date','reporter'].includes(e.target.name))refresh();
  };
  form.addEventListener('input',change);
  form.addEventListener('change',change);
  refresh();
}
