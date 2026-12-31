# Manhattan PMS v2.6.0

## Mulai sebagai Finance

1. Buka **Ringkasan Finance** untuk melihat tagihan, transfer, tunggakan, penerimaan, pengajuan ke GM dan tutup buku. Di Home, pilih unit siap tagih atau periksa meter dan STR terlebih dahulu.
2. Pilih **Denda & invoice → Lihat contoh invoice** untuk melihat format cetak. Untuk menerbitkan, pilih unit dan periode, tekan **Generate**, periksa satu draf, lalu **Terbitkan & cetak**. Gunakan kertas Letter dan matikan header serta footer browser. Jika dialog cetak dibatalkan, invoice tetap terbit. Gunakan **Daftar Invoice → Cetak Invoice** untuk salinan.
3. Di **Rekonsiliasi bank**, masukkan transfer fiktif atau impor CSV. Periksa penerima dan pembagian antar-invoice sebelum menyimpan. Sisa dana tetap milik debitur yang sama. Cetak kuitansi dari riwayat pembayaran.
4. Buka **Tunggakan** untuk memeriksa umur piutang dan janji bayar. Koordinasikan dengan TR, catat hasilnya dan eskalasikan ke GM bila perlu. Kirim pengingat secara manual. Demo tidak terhubung ke bank atau WhatsApp.
5. Periksa **Laporan bulanan** lalu **Tutup buku** setelah bulan berakhir. Selesaikan daftar kendala. Untuk membuka kembali, Finance mengajukan alasan dan GM memutuskan. Pembayaran baru untuk piutang lama tetap bisa dicatat di bulan terbuka.

**Denda** awalnya hanya simulasi 5% dari sisa IPL. Setelah dasar, tahap dan cara hitung dikonfirmasi, Master dapat membuka **Finance → Denda & invoice → Atur denda**. Tahap pertama dihitung pada bulan setelah bulan jatuh tempo, atas sisa yang belum dibayar saat proses penagihan. Denda tidak berbunga. Periksa sengketa, koreksi dan saldo transfer sebelum menerbitkan. Gunakan tagihan susulan jika IPL sudah terbit. Periksa kembali draf lama saat berganti versi.

**Format demo** memakai data fiktif dan kolom tanda tangan kosong. Tagihan bulanan baru jatuh tempo tanggal 20 pada bulan tagihan. Tagihan yang sudah terbit mempertahankan tanggalnya. PPJU persentase dihitung dari listrik dan tidak boleh dipakai bersamaan dengan PJU tetap. Tarif lama tetap berlaku sampai diubah.

## Permintaan penghuni

1. Masuk sebagai **Customer Service (TR)**. Pilih **Catat permintaan** di Home. Isi unit, jenis, pelapor, uraian dan cara komunikasi. Periksa tim tujuan dan target. Target awal besok dapat diubah. Jika belum ada nama petugas, tim tujuan bertanggung jawab.
2. Buka **Permintaan penghuni**. Cari unit, nomor laporan, nama, departemen atau invoice. Pilih **Lewat batas** untuk mengejar pekerjaan terlambat. Catat telepon, pesan, janji bayar atau perkembangan di laporan yang sama.
3. Engineering menerima WO otomatis untuk masalah teknis. Housekeeping melaporkan hasil kebersihan. Finance memeriksa tagihan. TR mencatat layanan sendiri serta hasil koordinasi dengan Security, Management atau Developer/CR. Hubungi mereka dan penghuni secara terpisah. Demo tidak mengirim pesan.
4. Pilih **Eskalasi ke GM** jika perlu arahan. Master membuka **Menunggu GM** dan memilih **Beri arahan GM**. Arahan tidak mengubah saldo. Koreksi keuangan memerlukan pengajuan Finance dan persetujuan GM tersendiri.
5. Setelah petugas melaporkan hasil, TR membuka **Konfirmasi penghuni**. Hubungi penghuni dan catat tanggapan. Jika masalah berlanjut, kembalikan ke petugas dengan nomor yang sama. Jika penghuni belum menjawab, catat upaya menghubungi dan biarkan terbuka.

**Latihan keberatan tagihan**. Pilih **Mulai latihan Q7A** lalu **Coba keberatan tagihan**. Simpan contoh dengan invoice fiktif. Buka **Panduan Latihan**, ganti ke **Finance**, buka keberatan dan laporkan hasil. Kembali sebagai TR untuk konfirmasi. Untuk menguji eskalasi, gunakan **Master** dalam latihan yang sama. Data latihan hanya di tab itu. Untuk pengujian bersama di beberapa perangkat, gunakan **Sinkronisasi** dan kode ruang yang sama di luar mode latihan.

Alur WO manual sebelumnya tetap tersedia di Customer Services. Semua permintaan tampil bersama di **Permintaan penghuni**. Muat ulang seluruh tab lama saat berganti versi.


Pilih **Mulai latihan Q7A**. Ikuti laporan CS, kembali ke Panduan Latihan untuk berganti ke Engineering lalu kembali ke CS untuk konfirmasi penghuni sebelum melanjutkan ke Finance. Pilih **Master → Home** untuk memeriksa antrean dan piutang. Semua bukti hanya untuk simulasi. Jangan gunakan data pribadi, nomor rekening atau dokumen asli.

- **Finance** dapat menerbitkan IPL/SF untuk 1–12 bulan per unit tanpa menunggu meter. Pilih **Generate Invoice WE** untuk air dan listrik. Opsi **Gabungan** tetap tersedia untuk satu bulan. Layanan dapat diproses melalui pilihan **OT**. Hindari data asli di situs publik ini.
- **Daftar Draf** membuka kembali jenis dan rentang asli. Satu bulan menghasilkan satu tagihan per penerima dan kelompok biaya. Sistem menolak komponen yang sudah terbit. Jika data berubah, tarik draf dengan **Undo Generate** lalu periksa dan buat ulang.
- **Rekonsiliasi STR** mencocokkan referensi dan nilai IPL serta SF secara terpisah sebelum tagihan terkait dapat diterbitkan. Beban tetap dan PJU berupa nominal bulanan opsional, awal Rp0.
- **CS** mencatat rujukan sebelum STR dalam **Rujukan Developer/CR**. Hubungi PIC di luar aplikasi dan catat konfirmasinya di sini. Laporan setelah STR dapat dibuatkan WO melalui **BUAT WO** atau **Work Order → Tambah → Eksternal** setelah verifikasi dan penentuan tujuan.
- **Serah Terima** menerima input berdasarkan nomor unit. Koreksi undangan dan STR menyimpan petugas, waktu, alasan dan perubahan nilai. Riwayat penyewa juga menyimpan masa sewa, tanggal kontrak dan perubahan profil.
- **Engineering** dapat melihat pemakaian, tarif dan komponen tagihan utilitas melalui **Account Receivable → Tagihan Utilitas**. Rincian tagihan lain, saldo debitur dan pembayaran tidak tersedia untuk peran ini.
- Statement of Account mengelompokkan invoice lintas periode berdasarkan unit, nama debitur dan peran. Virtual Account hanya untuk latihan. Hasil cetak masih contoh.

**PMS2 adalah demo Tenant Request, Work Order, tenancy, serah terima, Housekeeping, meter dan penagihan bulanan Manhattan. Gunakan data fiktif.**

## Pengujian persetujuan dan akses v2.5.3

1. Dalam latihan, pilih **Finance → Ajukan koreksi pembayaran → Buka Riwayat Pembayaran**. Pilih pembayaran contoh lalu **Batalkan Pembayaran**. Masukkan alasan dan pilih **Ajukan ke GM**. Pembayaran masih tercatat.
2. Beralih ke **Master → Tinjau pengajuan Finance → Buka Persetujuan GM** atau buka **Debtor → Persetujuan GM**. Pilih satu baris, periksa dokumen dan nilai, lalu setujui atau tolak. Penolakan memerlukan alasan. Jika data berubah, tolak pengajuan dan minta Finance memeriksanya kembali. Riwayat menyimpan waktu, petugas dan keputusan.
3. Kembali ke **Customer Service → Debtor → Saldo Penghuni** untuk memeriksa saldo, tagihan terbuka dan jatuh tempo. Data hanya dapat dilihat. Nomor rekening dan referensi transfer tidak ditampilkan.
4. Pembatalan invoice, pembatalan pembayaran, pembuatan dan pembatalan nota kredit, pembatalan layanan, perubahan IPL break, pencatatan dan pembatalan prabayar serta rekonsiliasi STR memerlukan persetujuan GM. Ajukan kredit prabayar sebelum menghubungkannya ke STR. Penagihan dan pencatatan pembayaran biasa tetap berjalan seperti sebelumnya.
5. CS tidak dapat menyelesaikan pekerjaan Engineering. Hanya Master yang dapat memindahkan departemen WO. WO internal baru tidak membebankan biaya kepada penghuni. Riwayat lama dipertahankan. Perubahan luas unit memerlukan Master. CS dan HK hanya dapat membatalkan siklus kontrak yang belum dimulai. Siklus yang sudah ditagihkan harus diselesaikan melalui Finance.

Muat ulang tab lama sebelum bekerja. Ini simulasi peran di browser. Siapa pun yang dapat membuka demo bisa memilih Master. Hak akses server dan autentikasi pegawai belum tersedia. Gunakan data fiktif saja.

## Coba demo

Jalankan dengan Node.js 22 atau lebih baru. Tidak perlu paket tambahan, akun, atau basis data untuk menjalankan aplikasi.

```sh
npm start
```

Buka **http://127.0.0.1:4173/** dan pilih **Customer Service (TR)**, **Engineering**, **Housekeeping**, **Finance**, atau **Master**. Untuk mengganti peran, keluar lalu pilih profil demo lain. Server hanya mendengarkan di komputer lokal. Gunakan `PORT=4180 npm start` jika port bawaan sedang dipakai.

### Alur uji utama

1. Sebagai CS, buka **Customer Services → Tenant Request Belum Selesai**, lalu **Input**. Isi tanggal laporan, unit demo seperti A-0101, nama pelapor fiktif, status pelapor, kategori, dan kanal laporan.
2. Pilih baris laporan baru. Verifikasi, teruskan melalui **WO TO ENG** atau **WO TO CS**, lalu pilih **BUAT WO**.
3. Di **Work Order**, pilih WO eksternal tersebut. Coba edit, tambah petugas, balas laporan, serta tambahkan item atau jasa dari **Item Master File**. Untuk pekerjaan internal, buat WO dari **Work Order**.
4. Cetak WO lewat **Cetak WO**. Masukkan waktu kerja dan tindakan melalui **Tutup WO**, lalu centang tanda tangan. WO penghuni memerlukan foto demo sebelum dan sesudah. **Cetak Penutupan** menampilkan hasil dan foto.
5. Kembali ke CS. Di **Tenant Request Belum Selesai**, pilih **Konfirmasi Penghuni**. Catat nama, kanal dan hasil. Jika keluhan belum selesai, buka ulang WO yang sama. Jika tidak ada jawaban, biarkan menunggu. Biaya WO baru tersedia setelah konfirmasi selesai. Periksa **Tenant Request Selesai**, **Work Order Close** (filter tahun), dan **Work Order Report** (filter rentang tanggal WO). Kembali ke **Home** untuk memeriksa penghitung status.
6. Untuk mencoba di layar ponsel tanpa memublikasikan demo, gunakan tampilan perangkat seluler di alat pengembang browser. Geser tabel secara horizontal untuk kolom di luar layar.

## Tenancy, serah terima, dan Finance

- **Tenancy Management.** Gunakan Lot Master untuk mencari 308 kode unit Queen/Prince, mengisi pemilik demo, dan mencatat penghuni atau penyewa. Active Tenant menyediakan tindakan profil, keluarga, Terminate Lot dengan alasan, dan Handover. Form penyewa dapat menghitung akhir sewa dari jumlah bulan. Cari misalnya `Q 7A`, `Q-7A`, atau nomor lantai. Empat kode unit lama tetap tersedia untuk catatan demo yang sudah ada.
- **Serah Terima.** Pilih unit untuk mencatat hingga tiga undangan. Lengkapi checklist dan nama pemilik sebelum menyelesaikan STR.
- **Engineering.** Pilih Pembacaan Meter, masukkan periode, meter awal/akhir, dan foto demo jika tersedia. Gunakan Koreksi untuk periode yang sudah dicatat. Periksa penanda pemakaian sebelum Finance menerbitkan tagihan.
- **Finance.** Di Generate Invoices IPL SF atau Generate Invoice WE, gunakan View, Generate, Undo Generate bila perlu, lalu Post. Catat pembayaran di Daftar Invoice. Buka Debtor Account untuk mutasi lintas bulan. Tagihan MC mengikuti penyewa yang berlaku untuk periode itu, IPL break dan kredit IPL. Invoice OT menagih pemilik berdasarkan katalog layanan. Bukti pembayaran dan data bank asli tidak digunakan dalam demo.
- **Master Data.** Master dapat menyimpan satu harga untuk semua unit atau lima harga menurut kelompok tipe. IPL & SF per Unit menampilkan 308 unit dengan filter dan perubahan tarif bertanggal efektif per unit atau untuk semua unit. Invoice terbit menyimpan nilai saat diterbitkan.
- **Housekeeping.** Kontrak memilih paket mingguan atau bulanan yang aktif dari Master Data. Kuota dan harga sesuai unit disalin ketika kontrak disimpan. Siklus kontrak menghasilkan biaya OT saat penagihan.
- **CSV.** Mulai dari Template CSV di Item Master, Lot Master, Active Tenant, atau Pembacaan Meter. Tinjau baris sebelum menerapkan impor. Unduh CSV mengikuti filter pada tabel.
- **Sinkronisasi.** Pilih Sinkronisasi untuk membuat ruang demo atau memasukkan kode yang sudah dibagikan. Peserta yang memegang kode dapat mengakses data ruang tersebut. Versi perubahan mencegah perangkat menimpa perubahan satu sama lain. Di server lokal ruang hanya bertahan selama proses server berjalan. Hosting menggunakan penyimpanan terpisah milik PMS2.

## Penyimpanan dan kapasitas

- **Perangkat ini** menggunakan IndexedDB. Saat pertama dibuka, data lokal v2.5.1 disalin tanpa menghapus salinan lama. Kuota mengikuti browser dan perangkat. Menghapus data situs akan menghapus data lokal.
- **Ruang bersama** menggunakan blok terkompresi di D1. Kosongkan kode saat pertama membuat ruang untuk menyalin data perangkat. Simpan kodenya. Buka ruang yang sama di perangkat kedua untuk melihat perubahan. Data ruang lama beralih ke format baru saat perubahan berikutnya berhasil disimpan. Muat ulang seluruh tab lama sebelum menyunting.
- Setiap penyimpanan mengirim blok yang berubah. Versi baru tersedia setelah semua blok diterima dan revisi diperiksa. Jika perangkat lain lebih dahulu menyimpan, muat ulang dan periksa hasilnya sebelum mengulang. Lampiran disimpan terpisah di perangkat atau R2 dan dibuka sesuai kebutuhan.
- Pilih **Ruang bersama** untuk memeriksa jumlah invoice, pembayaran dan kapasitas. Batas demo per ruang adalah 64 MiB untuk data terkompresi yang dikodekan atau 4.096 blok, mana yang tercapai lebih dahulu. Peringatan muncul di dialog pada 80%. Data tetap dimuat ke memori perangkat saat ruang dibuka. Uji kapasitas lokal memakai riwayat fiktif 308 unit selama 120 bulan tanpa foto. Hasil bergantung pada isi transaksi dan perangkat.
- Demo ini belum menyediakan akun operasional, manajemen hak akses produksi, atau prosedur pencadangan dan pemulihan untuk data asli.

## Mode Latihan

- Masuk sebagai salah satu peran demo, lalu pilih **Mode Latihan**. Panduan berisi kasus untuk Tenant Relations, Engineering, Finance, Housekeeping, dan Master.
- Gunakan **Buka** pada langkah untuk masuk ke layar kerja dengan pencarian dan periode yang sesuai. Ganti peran melalui panduan untuk mengikuti satu kasus lintas departemen.
- Data latihan fiktif tersimpan dalam tab browser. Perubahan latihan tidak disinkronkan ke ruang demo biasa. **Acak Ulang** mengganti kasus dan progres. **Keluar Mode Latihan** menghapus latihan di tab tersebut.
- Housekeeping tersedia sebagai peran khusus latihan. Alurnya mencakup kontrak dan paket dalam aplikasi.

## Pengujian

```sh
npm test
npm run test:e2e
node test/operations-browser.mjs
node test/gm-browser.mjs
node test/practice-browser.mjs
node scripts/test-capacity.mjs 10
node scripts/test-capacity.mjs 10 split
```

Tes browser memerlukan Playwright dan Chromium yang tersedia pada lingkungan pengujian; keduanya tidak diperlukan untuk menjalankan aplikasi.

## Batas demo

- Seluruh data awal fiktif. Jangan memasukkan data penghuni atau mengunggah dokumen asli. Data biasa tersimpan di browser. Ruang bersama adalah fitur opsional untuk data simulasi lintas perangkat.
- Profil CS, Engineering, Finance, dan Master adalah peran simulasi. Kode ruang mengontrol akses ke ruang bersama. Pemegang kode memiliki akses terhadap data simulasi.
- Fitur keuangan memakai aturan Manhattan yang dapat diverifikasi. Data produksi, pencocokan bank, dokumen identitas asli dan otorisasi operasional berada di luar demo. Rincian PR awal tersedia di [PR-DESCRIPTION](PR-DESCRIPTION.md).
