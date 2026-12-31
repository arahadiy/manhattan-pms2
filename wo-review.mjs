import {channels,dateTimeLabel,reviewWO,statuses} from './domain.mjs';

export function reviewForm(db,r,{modal,detail,select,input,textarea,finish,actor,role,attach}) {
  const order=db.orders.find(w=>w.id===r?.woId&&w.requestId===r.id);
  if(!order?.closing||!order.awaitingConfirmation||r.status!==statuses[4]){
    throw Error('Pilih laporan yang berstatus Menunggu Konfirmasi.');
  }
  const c=order.closing;
  const body=detail('No. laporan',r.id)+detail('No. WO',order.id)+
    detail('Unit',r.lot)+detail('Pelapor',r.name)+detail('Pekerjaan selesai',c.closeDate+' '+c.closeTime)+
    detail('Ditangani oleh',c.by)+detail('Tindakan',c.action)+detail('Petugas konfirmasi',actor)+
    (attach?'<div class="wide">Sebelum · '+attach(c.beforePhoto)+'<br>Sesudah · '+attach(c.photo)+'</div>':'')+
    '<p class="notice wide">Hubungi penghuni sebelum mencatat hasil. Jika belum ada jawaban, pilih Batal. Tagihan WO menunggu konfirmasi penghuni.</p>'+
    (r.escalated?'<p class="wide notice warn">Tunggu arahan GM sebelum menutup laporan. Jika perlu, WO tetap dapat dibuka ulang.</p>':'')+
    input('contact','Nama penghuni yang dihubungi','',{required:true})+
    select('via','Cara menghubungi',[['','Pilih…'],...channels])+
    select('decision','Hasil konfirmasi',[['','Pilih…'],...(r.escalated?[]:[['confirm','Sudah selesai · Tutup laporan']]),['reopen','Belum selesai · Buka ulang WO']])+
    textarea('note','Catatan penghuni atau alasan buka ulang','',true);
  return modal('Konfirmasi Penghuni · '+r.id,body,v=>{
    reviewWO(db,r.id,v,actor,role);
    return finish(v.decision==='confirm'
      ? 'Laporan '+r.id+' selesai. Biaya WO yang dapat ditagihkan tersedia bagi Finance.'
      : 'WO '+order.id+' dibuka kembali untuk '+order.dept+'. Riwayat pekerjaan sebelumnya tersimpan.');
  },'Simpan Hasil');
}

export function reviewHistory(r,{E,attach}) {
  if(!r?.reviews?.length)return '';
  return '<h3 class="wide">Riwayat konfirmasi penghuni</h3>'+r.reviews.map(review=>{
    const c=review.closing;
    const label=review.decision==='confirm'?'Dikonfirmasi selesai':'WO dibuka kembali';
    const previous=c?'<p>'+E(review.department)+' · '+E(c.by)+' · '+E(c.closeDate)+' '+E(c.closeTime)+
      '<br>'+E(c.action)+'</p>'+(attach?'Sebelum · '+attach(c.beforePhoto)+'<br>Sesudah · '+attach(c.photo):''):'';
    return '<div class="notice wide"><strong>'+label+' · '+E(dateTimeLabel(review.at))+'</strong><p>'+
      E(review.actor)+' · '+E(review.via)+' · '+E(review.contact)+'</p><p>'+E(review.note)+'</p>'+previous+'</div>';
  }).join('');
}
