import * as d from './domain.mjs';
import * as o from './operations.mjs';

const actor='Tim Latihan';
const given=['Alya','Andi','Bima','Dewi','Farah','Gita','Hana','Indra','Maya','Raka','Sari','Tari'];
const family=['Angkasa','Bintang','Cakrawala','Danau','Embun','Fajar','Langit','Mentari','Samudra','Senja','Surya','Taman'];
const examples=[
  ['Plumbing','Kebocoran','Air rembes di bawah wastafel.'],
  ['Mekanikal','Pendingin udara','AC menyala tetapi suhu tetap panas.'],
  ['Elektrikal','Pencahayaan','Lampu dapur berkedip setelah dinyalakan.'],
  ['Kebersihan','Unit','Sisa debu setelah pembersihan unit.'],
  ['Plumbing','Saluran air','Aliran air di kamar mandi lambat.'],
  ['Layanan Penghuni','Akses','Kartu akses tidak terbaca di lobi.'],
];

function practiceRandom(seed) {
  let state=seed>>>0||1;
  return max=>{
    state^=state<<13;
    state^=state>>>17;
    state^=state<<5;
    return (state>>>0)%max;
  };
}
function sample(rows,count,random) {
  const pool=[...rows];
  return Array.from({length:count},()=>pool.splice(random(pool.length),1)[0]);
}
function shiftMonth(key,n) {
  const [y,m]=key.split('-').map(Number);
  return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7);
}

export function createPractice(seed,now=new Date()) {
  const random=practiceRandom(seed);
  const today=d.dateJakarta(now);
  const billPeriod=d.dateKey(today).slice(0,7);
  const beforeMonth=shiftMonth(billPeriod,-1);
  const agedMonth=shiftMonth(billPeriod,-2);
  const month=o.monthBounds(billPeriod);
  const db=o.upgrade({units:[],requests:[],orders:[],items:[]});
  const picked=['Queen','Prince'].flatMap(tower=>sample(db.units.filter(u=>u.tower===tower),10,random));
  const name=()=>'Latihan '+given[random(given.length)]+' '+family[random(family.length)];
  const dayOffset=(min,spread)=>d.addDays(today,-(min+random(spread)));
  for (const [i,unit] of picked.entries()) {
    o.saveUnit(db,{lot:unit.lot,owner:name(),status:i%3===0?'Furnished ready':'Standard ready',legal:i%4===0?'AJB':'PPJB'},actor);
    o.savePerson(db,{lot:unit.lot,kind:'Pemilik',name:unit.name,start:agedMonth+'-01'},actor);
    if(i!==1&&i!==14){
      o.saveHandover(db,{lot:unit.lot,checks:o.handoverChecks,complete:true,completed:dayOffset(15,15)},actor);
    }
  }
  const cases={
    intake:picked[0].lot,invite:picked[1].lot,missing:picked[2].lot,flagged:picked[3].lot,ready:picked[4].lot,
    rented:picked[10].lot,promo:picked[11].lot,credit:picked[12].lot,collections:picked[13].lot,
    hk:picked[14].lot,history:picked[15].lot,rate:picked[16].lot,
  };
  for (const u of [picked[5],picked[6],picked[10],picked[17]]) {
    o.savePerson(db,{lot:u.lot,kind:'Penyewa',name:name(),start:beforeMonth+'-01',end:month.end},actor);
  }
  o.savePerson(db,{lot:cases.history,kind:'Penyewa',name:name(),start:agedMonth+'-01',end:o.monthBounds(beforeMonth).end},actor);
  o.saveHandover(db,{lot:cases.invite,invite:true,invited:dayOffset(1,4)},actor);
  o.saveBreak(db,{lot:cases.promo,from:month.start,until:billPeriod+'-12'},actor);
  o.saveCredit(db,{lot:cases.credit,start:billPeriod,end:shiftMonth(billPeriod,2),amount:450000+random(20)*10000,reference:'SIM-IPL-001'},actor);

  const catalogue=[
    {code:'SIM-LAUNDRY',description:'Laundry (latihan)',price:10000+random(6)*1000,quantityUnit:'kg'},
    {code:'SIM-CLEAN',description:'Cleaning unit (latihan)',price:90000+random(8)*5000,quantityUnit:'kali',group:'Cleaning'},
    {code:'SIM-AC',description:'Perbaikan AC (latihan)',price:180000+random(10)*10000,quantityUnit:'kali'},
    {code:'SIM-PARKIR',description:'Parkir tambahan (latihan)',price:250000+random(5)*25000,quantityUnit:'kendaraan'},
    {code:'SIM-GALON',description:'Aqua galon (latihan)',price:20000+random(5)*1000,quantityUnit:'galon'},
  ];
  for (const item of catalogue) d.saveItem(db,item);
  for(const unit of [picked[8],picked[19]]){
    o.saveContract(db,{lot:unit.lot,code:unit.tower==='Queen'?'HK-MINGGU':'HK-BULAN',start:beforeMonth+'-01',end:o.monthBounds(shiftMonth(billPeriod,1)).end},actor);
  }
  for(const [i,unit] of picked.entries()){
    const e0=900+random(7000),w0=80+random(950);
    const priorE=i===3?230+random(110):110+random(280);
    const priorW=5+random(11);
    const previous=i===2||i===3||i===13?beforeMonth:agedMonth;
    o.saveMeter(db,{lot:unit.lot,period:previous,date:previous+'-19',e0,w0,e1:e0+priorE,w1:w0+priorW},actor);
    if(i!==2&&i!==14&&i!==18){
      const realE=priorE-15+random(32);
      const realW=priorW-2+random(5);
      o.saveMeter(db,{lot:unit.lot,period:billPeriod,date:today,e0:e0+priorE,w0:w0+priorW,
        e1:e0+priorE+(i===3?3200:realE),w1:w0+priorW+realW},actor);
      if(i===3) cases.correctedElectric=e0+priorE+320;
    } else if(i===2){
      cases.missingStart=[e0+priorE,w0+priorW];
    }
    if(i%4===0&&i!==0||[4,10,12,13,16,17].includes(i)){
      const item=catalogue[random(catalogue.length)];
      const qty=item.quantityUnit==='kg'?(2+random(10))+0.5:1+random(3);
      o.addCharge(db,{lot:unit.lot,period:billPeriod,code:item.code,qty,reference:'SIM-LAY-'+i},actor);
    }
  }
  for(const [i,unit] of [picked[7],picked[9]].entries()){
    const [bill]=o.issueMonth(db,agedMonth,[unit.lot],actor);
    if(i===0) {
      o.pay(db,{invoice:bill.id,date:beforeMonth+'-07',amount:500000,reference:'SIM-TRANSFER-AWAL'},actor);
      cases.overdue=bill.id;
    }
  }
  const [existingBill]=o.issueMonth(db,billPeriod,[cases.collections],actor);
  cases.payment=existingBill.id;

  for(const [i,unit] of picked.slice(0,15).entries()){
    const [category,subCategory,description]=examples[random(examples.length)];
    const day=dayOffset(1,12);
    const req=d.addRequest(db,{date:day,lot:unit.lot,name:unit.name,reporter:'Pemilik',category,
      description,via:d.channels[random(d.channels.length)]});
    if(i===0) cases.request=req.id;
    if(i===0||i===4||i===14) continue;
    d.verifyRequest(db,req.id,{date:day,by:actor});
    if(i===1||i===6) continue;
    const dept=i===3?'Engineering':d.categories.find(c=>c.name===category).dept;
    d.routeRequest(db,req.id,dept);
    const wo=d.createWO(db,req.id,{date:day,subCategory});
    if(i===3){
      cases.order=wo.id;
      continue;
    }
    if(i%2===0){
      const person=d.staff.find(s=>s.dept===dept);
      d.assignStaff(db,wo.id,[person.name]);
      d.closeWO(db,wo.id,{startDate:day,startTime:'10:00',closeDate:day,closeTime:'11:30',
        by:person.name,action:'Pemeriksaan dan perbaikan selesai. Contoh riwayat latihan.',signed:true});
    }
  }
  db.practice={seed,period:billPeriod,agedPeriod:agedMonth,cases,checked:{}};
  return db;
}

const departments={
  cs:{title:'Tenant Relations / Customer Service',priority:'Pastikan unit, identitas pelapor, status STR dan tindak lanjut tercatat. Keluhan untuk Engineering diteruskan setelah verifikasi.'},
  eng:{title:'Engineering / SPV',priority:'Cocokkan meter awal dan akhir dengan foto, satuan, dan periode. Selesaikan catatan meter paling lambat tanggal 20. Simpan bukti sebelum dan sesudah pekerjaan.'},
  fin:{title:'Finance',priority:'Terbitkan unit siap. Tahan meter janggal untuk SPV. Catat pembayaran setelah transfer diverifikasi. Patokan pembukuan: layanan tanggal 20, parkir tanggal 1, kirim invoice tanggal 3, jatuh tempo tanggal 20.'},
  hk:{title:'Housekeeping',priority:'Cocokkan unit, masa kontrak, kuota dan harga paket. Pilih paket aktif dari Master Data. Catatan layanan diselesaikan paling lambat tanggal 20.'},
  master:{title:'Master',priority:'Periksa dampak perubahan harga, periode tarif dan status penyelesaian. Pastikan tarif baru berlaku pada periode yang benar dan tagihan terbit tetap sesuai catatannya.'},
};

export function practiceGuide(db,role) {
  const {cases:c,period,agedPeriod,checked}=db.practice;
  const meter=lot=>db.meters.find(r=>r.lot===lot&&r.period===period);
  const order=db.orders.find(r=>r.id===c.order);
  const request=db.requests.find(r=>r.id===c.request);
  const paid=db.payments.some(r=>r.invoice===c.payment);
  const match=(lot,sequence)=>db.invoices.filter(i=>i.lot===lot&&i.period===sequence);
  const steps={
    cs:[
      ['search','Cari unit dan cek penghuni','lot-master',c.rented,'Cocokkan kode tower, lantai dan tipe. Periksa pemilik dan status STR.'],
      ['route','Verifikasi dan teruskan laporan','open',c.request,'Baca laporan, verifikasi, pilih WO TO ENG atau WO TO CS, lalu pilih BUAT WO.',request?.woId],
      ['family','Catat anggota keluarga','active',c.intake,'Pilih profil pemilik unit dan tambah satu anggota keluarga fiktif. Periksa profilnya.',db.people.some(p=>p.lot===c.intake&&p.members?.length)],
      ['handover','Selesaikan latihan STR','str',c.invite,'Pilih unit yang sudah diundang. Isi checklist, petugas, dan jumlah kunci serta kartu akses.',db.units.find(u=>u.lot===c.invite)?.str],
    ],
    eng:[
      ['meter-start','Catat meter yang belum masuk','meters',c.missing,'Pilih Tambah Meter. Mulai dari listrik '+c.missingStart[0]+' kWh dan air '+c.missingStart[1]+' m³. Coba tambah 240 kWh dan 9 m³. Unggah foto uji bila tersedia.',meter(c.missing)],
      ['meter-recheck','Periksa lonjakan 3.200 kWh','meters',c.flagged,'Bukti simulasi menunjukkan pemakaian 320 kWh. Pilih Koreksi dan isi meter akhir listrik '+c.correctedElectric+' kWh. Periksa catatan koreksi sebelum memberi kabar ke Finance.',meter(c.flagged)?.history?.length&&!meter(c.flagged)?.flags.length],
      ['assign','Tetapkan petugas WO','wo',c.order,'Di kolom Petugas, pilih satu petugas Engineering. Cek unit dan ringkasan keluhan.',order?.staff.length],
      ['close','Tutup WO dengan bukti','wo',c.order,'Masukkan waktu mulai dan selesai, unggah dua foto uji, catat tindakan, lalu centang tanda tangan.',order?.closing?.signedAt],
    ],
    fin:[
      ['review','Pisahkan unit siap dan tahanan','ipl','', 'Cari '+c.ready+' untuk contoh siap dan '+c.flagged+' untuk pemakaian listrik 3.200 kWh. Minta SPV memeriksa bukti jika masih berstatus Tinjau SPV.'],
      ['recipient','Periksa penerima dan potongan','ipl',c.rented,'Bandingkan penerima penyewa di '+c.rented+', IPL break di '+c.promo+', dan kredit IPL di '+c.credit+'.'],
      ['issue','Terbitkan invoice yang siap','ipl',c.ready,'Buka Terbitkan yang siap. Pilih beberapa unit bersih dan periksa nilai IPL, utilitas, dan layanan.',match(c.ready,period).some(i=>i.kind==='MC')],
      ['payments','Catat pembayaran terverifikasi','debtor',c.payment,'Catat pembayaran fiktif dengan nominal dan referensi transfer. Pastikan saldo piutang berkurang.',paid],
      ['age','Periksa tagihan lama','debtor',c.overdue,'Periksa tanggal jatuh tempo, pembayaran sebagian, dan saldo yang perlu ditindaklanjuti.',false,agedPeriod],
    ],
    hk:[
      ['packages','Baca contoh kontrak','hk-contracts','', 'Bandingkan paket mingguan dan bulanan, kuota, tarif, dan masa berlakunya.'],
      ['contract','Tambahkan kontrak dari katalog','hk-contracts',c.hk,'Pilih Tambah Kontrak dan pilih paket aktif. Isi masa kontrak satu bulan. Pastikan tarif dan kuota sesuai sebelum menyimpan.',db.contracts.some(h=>h.lot===c.hk)],
      ['contract-check','Tinjau perubahan kontrak','hk-contracts',c.hk,'Setelah kontrak tersimpan, coba Akhiri Lebih Awal. Tulis alasan dan periksa tanggal akhirnya.',db.contracts.some(h=>h.lot===c.hk&&h.originalEnd)],
    ],
    master:[
      ['rates','Atur tarif efektif per unit','unit-rates',c.rate,'Pilih unit, isi IPL atau SF, lalu tentukan bulan mulai. Bandingkan nilai sebelum dan sesudah periode berlaku.',db.rates.some(r=>r.lot===c.rate)],
      ['catalogue','Uji harga tunggal greasetrap','items','HK-GREASE','Ubah harga katalog. Coba simpan satu harga untuk semua tipe. Buka kembali dan verifikasi nilainya.',db.items.some(i=>i.code==='HK-GREASE'&&i.price!==20000)],
      ['check-close','Tinjau penutupan WO','closed','', 'Pilih WO yang sudah selesai. Periksa jam kerja, tindakan, petugas, tanda tangan dan lampiran, lalu buka Cetak Penutupan.'],
      ['check-money','Periksa tagihan dan pembayaran','debtor',c.payment,'Lihat penerima, jatuh tempo, total dan status pembayaran. Cocokkan dengan rincian invoice.'],
    ],
  };
  return {...departments[role],steps:(steps[role]||[]).map(([id,title,screen,query,detail,done,when])=>({
    id,title,screen,query,detail,done:Boolean(done),checked:Boolean(checked[id]),period:when||period,
  }))};
}
