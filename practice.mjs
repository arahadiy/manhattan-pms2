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
  ['Layanan Penghuni','Akses','Sidik jari tidak terbaca di lobi.'],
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
  // The old invoices need a real, effective practice rate of their own.
  if(!o.utilityRateFor(db,agedMonth)){
    o.saveUtilityRate(db,{period:agedMonth,electricity:1870,water:7150,ppn:0},actor);
  }
  const anchor=o.lotOf(db,'Q7A');
  const picked=[anchor,...sample(db.units.filter(u=>u.tower==='Queen'&&u!==anchor),9,random),
    ...sample(db.units.filter(u=>u.tower==='Prince'),10,random)];
  const name=()=>'Latihan '+given[random(given.length)]+' '+family[random(family.length)];
  const dayOffset=(min,spread)=>d.addDays(today,-(min+random(spread)));
  for (const [i,unit] of picked.entries()) {
    o.saveUnit(db,{lot:unit.lot,owner:name(),status:i%3===0?'Furnished ready':'Standard ready',legal:i%4===0?'AJB':'PPJB'},actor);
    o.savePerson(db,{lot:unit.lot,kind:'Pemilik',name:unit.name,start:agedMonth+'-01'},actor);
    if(i!==1&&i!==14){
      o.saveHandover(db,{lot:unit.lot,checks:o.handoverChecks,complete:true,completed:dayOffset(15,15),...(i===15?{paidDate:d.addDays(today,-1),paidPeriod:billPeriod,advanceMonths:3}:{})},actor);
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

  const claim=picked[15];
  cases.prepaid=claim.lot;
  cases.prepaidAmount=Math.round(claim.area*o.rateFor(db,claim.lot,billPeriod).ipl)*3;
  const catalogue=[
    {code:'SIM-LAUNDRY',description:'Laundry (latihan)',price:10000+random(6)*1000,quantityUnit:'kg'},
    {code:'SIM-CLEAN',description:'Cleaning unit (latihan)',price:90000+random(8)*5000,quantityUnit:'kali',group:'Cleaning'},
    {code:'SIM-AC',description:'Perbaikan AC (latihan)',price:180000+random(10)*10000,quantityUnit:'kali'},
    {code:'SIM-PARKIR',description:'Parkir tambahan (latihan)',price:250000+random(5)*25000,quantityUnit:'kendaraan'},
    {code:'SIM-GALON',description:'Aqua galon (latihan)',price:20000+random(5)*1000,quantityUnit:'galon'},
  ];
  for (const item of catalogue) d.saveItem(db,item);
  d.saveItem(db,{code:'SIM-WASTAFEL',description:'Perbaikan wastafel (latihan)',price:45000,quantityUnit:'kali'});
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
      o.addCharge(db,{lot:unit.lot,period:billPeriod,code:item.code,qty,reference:'SIM-LAY-'+i},actor,{sample:true});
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
    const [category,subCategory,description]=examples[i===0?0:random(examples.length)];
    const day=dayOffset(1,12);
    const req=d.addRequest(db,{date:day,lot:unit.lot,name:unit.name,reporter:'Pemilik',category,
      description,via:i===0?'WhatsApp':d.channels[random(d.channels.length)]});
    if(req.id.startsWith('CR')){if(i===1) cases.referral=req.id;continue;}
    if(i===0) cases.request=req.id;
    if(i===4) cases.otherRequest=req.id;
    if(i===0||i===4||i===14) continue;
    d.verifyRequest(db,req.id,{date:day,by:actor});
    if(i===6) continue;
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
        by:person.name,action:'Pemeriksaan dan perbaikan selesai. Contoh riwayat latihan.',signed:true,
        beforePhoto:{name:'Simulasi sebelum pekerjaan'},photo:{name:'Simulasi sesudah pekerjaan'}},dept==='Engineering'?'eng':'cs');
      d.reviewWO(db,req.id,{decision:'confirm',contact:req.name,via:'Phone',note:'Penghuni mengonfirmasi perbaikan.'},'QA CS','cs');
    }
  }
  db.practice={seed,period:billPeriod,agedPeriod:agedMonth,cases,checked:{}};
  return db;
}

const departments={
  cs:{title:'Tenant Relations / Customer Service',priority:'Pastikan unit, identitas pelapor, status STR dan tindak lanjut tercatat. Keluhan untuk Engineering diteruskan setelah verifikasi.'},
  eng:{title:'Engineering / SPV',priority:'Cocokkan meter awal dan akhir dengan foto, satuan, dan periode. Selesaikan catatan meter paling lambat tanggal 20. Simpan bukti sebelum dan sesudah pekerjaan.'},
  fin:{title:'Finance',priority:'Periksa draf sebelum Post. Tahan meter janggal untuk SPV. Catat pembayaran setelah transfer diverifikasi. Patokan pembukuan: layanan tanggal 20, parkir tanggal 1, kirim invoice tanggal 3, jatuh tempo tanggal 20.'},
  hk:{title:'Housekeeping',priority:'Cocokkan unit, masa kontrak, kuota dan harga paket. Pilih paket aktif dari Master Data. Catatan layanan diselesaikan paling lambat tanggal 20.'},
  master:{title:'Master',priority:'Periksa dampak perubahan harga, periode tarif dan status penyelesaian. Pastikan tarif baru berlaku pada periode yang benar dan tagihan terbit tetap sesuai catatannya.'},
};

// Follow the actual TR → WO → charge → posted invoice. A different bill on
// Q7A, an unrelated payment, or a voided document must not advance this case.
function linkedGuide(db,role) {
  const {cases:c,period}=db.practice;
  const tr=db.requests.find(r=>r.id===c.request);
  if(!tr||!['cs','eng','fin','master'].includes(role)) return [];
  const lot=tr.lot;
  const wo=db.orders.find(w=>w.id===tr.woId&&w.requestId===tr.id&&w.lot===lot);
  const closed=wo?.closing;
  const confirmed=!!closed&&!wo.awaitingConfirmation&&tr.status===d.statuses[3];
  const routeOk=wo?.dept==='Engineering';
  const orderScreen=closed?'closed':'wo';
  const repair=wo?.lines.find(l=>!l.removed&&!l.waived&&d.isBillable(wo,l)&&l.code==='SIM-WASTAFEL');
  const sequence=closed?d.dateKey(closed.closeDate).slice(0,7):period;
  const charge=closed&&repair&&o.chargeRows(db,sequence,lot).find(r=>r.id===wo.id+'-'+repair.id&&!r.voided);
  const bill=charge&&db.invoices.find(i=>!i.voided&&i.lot===lot&&i.id===charge.invoice&&i.charges?.some(c=>c.id===charge.id));
  const paid=bill&&db.payments.some(p=>!p.voided&&p.invoice===bill.id);
  const preview=charge&&!bill?o.billingPreview(db,lot,sequence):null;
  const waiting=!wo?'Di Panduan Latihan, pilih Customer Service. Teruskan '+tr.id+' ke Engineering dan buat WO.':
    !routeOk?'Minta Master memindahkan '+wo.id+' ke Engineering.':
    !closed?'Pilih Engineering. Tambahkan biaya perbaikan dan tutup '+wo.id+'.':
    !confirmed?'Pilih Customer Service. Hubungi penghuni, lalu pilih Konfirmasi Penghuni untuk '+tr.id+'.':
    !charge?'Tidak ada biaya perbaikan wastafel aktif pada WO ini. Pilih Acak Ulang untuk mengulang simulasi.':'';
  const title=label=>lot+' · '+label;
  if(role==='cs') return [
    ['alur-unit',title('Periksa data unit'),'lot-master',lot,'Pemilik melaporkan kebocoran wastafel lewat WhatsApp. Cocokkan nama dan status STR, lalu kembali ke Panduan Latihan.',!!tr.verifiedDate],
    ['alur-laporan',title('Buat WO kebocoran'),confirmed?'done':'open',tr.id,
      !wo?'Pilih laporan, lalu Verifikasi → WO TO ENG → BUAT WO. Kembali ke Panduan Latihan dan pilih Engineering.':
        !routeOk?waiting:'WO '+wo.id+' terhubung. '+(closed?'Periksa bukti penutupan.':'Lanjutkan sebagai Engineering melalui Panduan Latihan.'),routeOk],
    ['alur-konfirmasi',title('Konfirmasi hasil dengan penghuni'),confirmed?'done':'open',tr.id,
      confirmed?'Laporan selesai. Lanjutkan sebagai Finance.':closed?'Pilih Konfirmasi Penghuni. Catat tanggapan, lalu tutup laporan atau buka ulang WO yang sama. Jika selesai, lanjutkan sebagai Finance.':'Tunggu Engineering menyelesaikan pekerjaan.',confirmed,sequence,!closed],
  ];
  if(role==='eng') return [
    ['alur-petugas',title('Tugaskan teknisi'),orderScreen,wo?.id||tr.id,
      routeOk?'Cocokkan nomor laporan '+tr.id+', lalu pilih petugas Engineering.':waiting,wo?.staff.length,sequence,!routeOk],
    ['alur-biaya',title('Catat biaya perbaikan'),orderScreen,wo?.id||tr.id,
      !routeOk||closed&&!repair?waiting:repair?'Biaya '+d.money(repair.total)+' tercatat pada '+wo.id+'.':'Pada Item & Service, tambahkan Perbaikan wastafel (latihan) satu kali seharga '+d.money(45000)+'. Centang Tagihkan ke pemilik.',repair,sequence,!routeOk],
    ['alur-tutup',title('Tutup WO dengan bukti'),orderScreen,wo?.id||tr.id,
      !routeOk||closed&&!confirmed?waiting:closed&&charge?'Biaya masuk ke layanan tambahan. Pilih Finance di Panduan Latihan.':
      'Pastikan petugas dan biaya sudah tercatat. Isi tindakan, gunakan bukti simulasi atau unggah dua foto uji, tanda tangani, lalu kembali ke Customer Service untuk konfirmasi penghuni.',
      closed?.signedAt&&repair,sequence,!routeOk||!wo.staff.length||!repair],
  ];
  const balance=['alur-saldo',title('Cocokkan saldo pemilik'),'accounts',lot,
    bill?'Buka rincian rekening. Cocokkan '+bill.id+' dengan referensi transfer dan sisa piutang unit.':'Tagihan perbaikan belum terbit. Buka Panduan Latihan dan lanjutkan sebagai Finance.',false,sequence,!bill];
  if(role==='master') return [balance];
  return [
    ['alur-terbit',title('Periksa dan terbitkan tagihan OT'),'ipl',lot,waiting||
      (bill?'Tagihan '+bill.id+' sudah terbit. Lanjutkan ke pembayaran.':
        preview?.stale?'Draf sudah berubah. Pilih Undo Generate dan buat ulang setelah memeriksa biaya WO.':
        'Pilih '+lot+' dan klik View. Cocokkan biaya '+d.money(charge.total)+' dari '+wo.id+'. '+(preview?.draftId?'Periksa draf dan lakukan Post.':'Lakukan Generate, periksa draf, lalu Post.')),
      bill,sequence,!charge],
    ['alur-bayar',title('Catat pembayaran perbaikan'),'debtor',bill?.id||lot,
      bill?'Pilih invoice '+bill.id+'. Catat pembayaran simulasi dengan referensi transfer fiktif, lalu periksa saldo.':'Selesaikan penerbitan invoice OT lebih dahulu.',paid,sequence,!bill],
    balance,
  ];
}

export function practiceGuide(db,role) {
  const {cases:c,period,agedPeriod,checked}=db.practice;
  const meter=lot=>db.meters.find(r=>r.lot===lot&&r.period===period);
  const order=db.orders.find(r=>r.id===c.order);
  const request=db.requests.find(r=>r.id===(c.otherRequest||c.request));
  const paid=db.payments.some(r=>!r.voided&&r.invoice===c.payment);
  const match=(lot,sequence)=>db.invoices.filter(i=>!i.voided&&i.lot===lot&&i.period===sequence);
  const steps={
    cs:[
      ['saldo','Periksa saldo tanpa mengubah tagihan','enquiries',c.overdue?db.invoices.find(i=>i.id===c.overdue)?.lot:'','Pilih nama dan Rincian saldo. Cocokkan sisa dan tanggal jatuh tempo.'],
      ['search','Cari unit dan cek penghuni','lot-master',c.rented,'Cocokkan kode tower, lantai dan tipe. Periksa pemilik dan status STR.'],
      ['route','Verifikasi laporan lain',request?.closedBy?'done':'open',request?.id,'Baca laporan, verifikasi, pilih WO TO ENG atau WO TO CS, lalu pilih BUAT WO.',request?.woId],
      ['family','Catat anggota keluarga','active',c.intake,'Pilih profil pemilik unit dan tambah satu anggota keluarga fiktif. Periksa profilnya.',db.people.some(p=>p.lot===c.intake&&p.members?.length)],
      ...(c.referral?[['cr','Cek rujukan sebelum STR','referrals',c.referral,'Laporan sebelum STR masuk ke Developer/CR. Catat PIC dan konfirmasi simulasi. Tidak ada pengiriman pesan.',db.referrals?.find(r=>r.id===c.referral)?.resolution]]:[]),
      ['handover','Selesaikan latihan STR','str',c.invite,'Pilih unit yang sudah diundang. Lengkapi checklist dan jumlah kunci. Centang sidik jari atau wajah bila sudah terdaftar.',db.units.find(u=>u.lot===c.invite)?.str],
    ],
    eng:[
      ['meter-start','Catat meter yang belum masuk','meters',c.missing,'Pilih Tambah Meter. Mulai dari listrik '+c.missingStart[0]+' kWh dan air '+c.missingStart[1]+' m³. Coba tambah 240 kWh dan 9 m³. Unggah foto uji bila tersedia.',meter(c.missing)],
      ['meter-recheck','Periksa lonjakan 3.200 kWh','meters',c.flagged,'Bukti simulasi menunjukkan pemakaian 320 kWh. Pilih Koreksi dan isi meter akhir listrik '+c.correctedElectric+' kWh. Periksa catatan koreksi sebelum memberi kabar ke Finance.',meter(c.flagged)?.history?.length&&!meter(c.flagged)?.flags.length],
      ['assign','Tetapkan petugas WO','wo',c.order,'Di kolom Petugas, pilih satu petugas Engineering. Cek unit dan ringkasan keluhan.',order?.staff.length],
      ['close','Tutup WO dengan bukti','wo',c.order,'Masukkan waktu mulai dan selesai, unggah dua foto uji, catat tindakan, lalu centang tanda tangan.',order?.closing?.signedAt],
    ],
    fin:[
      ...(c.prepaid?[['cek-str','Rekonsiliasi STR · prabayar tiga bulan','ipl',c.prepaid,
        'Bukti latihan SIM-STR-03 mencatat pembayaran IPL '+d.money(c.prepaidAmount)+' untuk tiga bulan. Coba Generate sebelum verifikasi. Ajukan Prabayar IPL/SF sesuai bukti dan minta persetujuan GM. Pilih Rekonsiliasi STR, hubungkan prabayar IPL yang disetujui, pilih tanpa prabayar SF, lalu ajukan ke GM. Periksa potongan lewat View setelah disetujui.',
        !o.strHold(db,c.prepaid)&&db.handover.find(h=>h.lot===c.prepaid)?.reconciliations?.at(-1)?.creditId!=='none']]:[]),
      ['split-ipl','Tagih IPL/SF tanpa menunggu meter','ipl',c.missing,'Pilih 3 bulan, lalu View. Coba Generate dan Undo Generate sebelum Post. Meter dan utilitas tetap terpisah.',match(c.missing,period).some(i=>i.scope==='ipl')],
      ['split-we','Periksa WE secara terpisah','we',c.missing,'Setelah Engineering mencatat meter periode ini, buka View dan cocokkan pemakaian. Generate dan Post hanya untuk WE.',match(c.missing,period).some(i=>i.scope==='we')],
      ['review','Pisahkan unit siap dan tahanan','ipl','', 'Cari '+c.ready+' untuk contoh siap dan '+c.flagged+' untuk pemakaian listrik 3.200 kWh. Minta SPV memeriksa bukti jika masih berstatus Tinjau SPV.'],
      ['recipient','Periksa penerima dan potongan','ipl',c.rented,'Bandingkan penerima penyewa di '+c.rented+', IPL break di '+c.promo+', dan kredit IPL di '+c.credit+'.'],
      ['issue','Terbitkan invoice yang siap','ipl',c.ready,'Pilih unit, lakukan Generate, periksa nilai IPL, utilitas, dan layanan, lalu Post.',match(c.ready,period).some(i=>i.kind==='MC')],
      ['payments','Catat pembayaran terverifikasi','debtor',c.payment,'Catat pembayaran fiktif dengan nominal dan referensi transfer. Pastikan saldo piutang berkurang.',paid],
      ['fin-correction','Ajukan koreksi pembayaran','payments','SIM-TRANSFER-AWAL','Pilih pembayaran simulasi. Klik Batalkan Pembayaran dan masukkan alasan. Beralih ke Master untuk memeriksa Persetujuan GM.',db.approvals?.some(r=>r.action==='payment-reverse')],
      ['age','Periksa tagihan lama','debtor',c.overdue,'Periksa tanggal jatuh tempo, pembayaran sebagian, dan saldo yang perlu ditindaklanjuti.',false,agedPeriod],
    ],
    hk:[
      ['packages','Baca contoh kontrak','hk-contracts','', 'Bandingkan paket mingguan dan bulanan, kuota, tarif, dan masa berlakunya.'],
      ['contract','Tambahkan kontrak dari katalog','hk-contracts',c.hk,'Pilih Tambah Kontrak dan pilih paket aktif. Isi masa kontrak satu bulan. Pastikan tarif dan kuota sesuai sebelum menyimpan.',db.contracts.some(h=>h.lot===c.hk)],
      ['contract-check','Tinjau perubahan kontrak','hk-contracts',c.hk,'Setelah kontrak tersimpan, coba Akhiri Lebih Awal. Tulis alasan dan periksa tanggal akhirnya.',db.contracts.some(h=>h.lot===c.hk&&h.originalEnd)],
    ],
    master:[
      ['gm-check','Tinjau pengajuan Finance','approvals','','Periksa nominal dan alasan Finance. Setujui untuk menerapkan atau tolak dengan alasan.',db.approvals?.some(r=>r.status!=='Menunggu')],
      ['rates','Atur tarif efektif per unit','unit-rates',c.rate,'Pilih unit, isi IPL atau SF, lalu tentukan bulan mulai. Bandingkan nilai sebelum dan sesudah periode berlaku.',db.rates.some(r=>r.lot===c.rate)],
      ['catalogue','Uji harga tunggal greasetrap','items','HK-GREASE','Ubah harga katalog. Coba simpan satu harga untuk semua tipe. Buka kembali dan verifikasi nilainya.',db.items.some(i=>i.code==='HK-GREASE'&&i.price!==20000)],
      ['check-close','Tinjau penutupan WO','closed','', 'Pilih WO yang sudah selesai. Periksa jam kerja, tindakan, petugas, tanda tangan dan lampiran, lalu buka Cetak Penutupan.'],
      ['check-money','Periksa tagihan dan pembayaran','debtor',c.payment,'Lihat penerima, jatuh tempo, total dan status pembayaran. Cocokkan dengan rincian invoice.'],
    ],
  };
  return {...departments[role],steps:[...linkedGuide(db,role),...(steps[role]||[])].map(([id,title,screen,query,detail,done,when,blocked])=>({
    id,title,screen,query,detail,done:Boolean(done),checked:Boolean(!blocked&&checked[id]),period:when||period,blocked:Boolean(blocked),
  }))};
}
