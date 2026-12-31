# Manhattan PMS v2.12.1

Di ponsel, ketuk **Menu** untuk membuka daftar halaman. Pilih **Menu Finance** untuk berpindah halaman keuangan. Geser tabel lebar ke samping untuk melihat kolom lainnya. Invoice otomatis dibuka dalam tampilan baca. Pilih **Lihat format cetak** untuk memeriksa tata letak sebelum mencetak.

## Satu halaman untuk unit dan serah terima

1. Masuk sebagai TR atau Master. Pilih **Unit & STR**. Cari nomor unit, pemilik, penghuni, penyewa atau anggota keluarga aktif. Klik nomor unit atau tekan Enter jika hanya satu hasil. Dari Home, kolom **Ringkasan unit** membuka halaman yang sama.
2. Pilih **Ubah unit** untuk mengisi pemilik, NOP, kesiapan, PPJB, AJB dan sertifikat. Hanya Master yang bisa mengubah luas. Pilih **Koreksi nama** untuk mempertahankan profil atau **Pergantian pemilik** untuk mengarsipkannya. Cantumkan alasan.
3. Di **Nama terdaftar saat ini**, lengkapi profil pemilik, tambahkan penyewa, penghuni atau keluarga dan catat kepindahan. Nomor unit mengikuti halaman yang sedang dibuka.
4. Pilih **Proses STR** atau **Ubah STR**. Untuk perubahan STR, tulis alasan koreksi. Tanggal dan pembayaran yang terikat transaksi Finance tetap dilindungi. Buka **Data unit, tarif dan riwayat STR** untuk checklist bertahap, undangan, riwayat dan cetak.
5. Gunakan **Catat permintaan** untuk laporan baru. Pantau keluhan, WO, sisa tagihan, pengiriman invoice dan tindak lanjut Finance di halaman yang sama. Pilih **← Daftar unit** untuk kembali ke pencarian sebelumnya.

Daftar utama mencakup 308 unit Queen dan Prince. Empat unit contoh lama tersedia di **Daftar → Contoh lama**. **Unduh CSV** menyertakan data unit dan STR sesuai filter. Untuk pembaruan massal, gunakan **Template unit** dan **Impor unit**. Finance dan Engineering tetap mengikuti hak akses masing-masing.

## Pemeriksaan buku bon

- Di **Housekeeping → Bon layanan**, pilih bulan invoice. PMS mengurutkan setiap seri berdasarkan nomor di semua unit, termasuk bon dari TR. Satu bon dengan beberapa layanan dihitung sekali. Contohnya, jika 000123/HK dan 000125/HK sudah masuk, cari 000124/HK di buku fisik.
- Pilih **Atur rentang** untuk memasukkan nomor pertama dan terakhir yang dipakai, termasuk lembar batal. Ini membantu menemukan lembar yang hilang di awal atau akhir. Rentang yang sudah disimpan bisa diperluas. Jika seri berlanjut, pengecekan juga dimulai dari nomor terakhir periode sebelumnya. Gunakan penanda seri yang tercetak bila buku berganti. Periksa nomor tanpa urutan angka secara manual.
- Bila lembar kosong rusak atau batal, HK memilih **Catat bon batal** dan memasukkan nomor asli, tanggal dan alasan. Unit boleh kosong. Riwayat mencatat petugas dan waktu. Nomor tetap terpakai dengan nilai Rp0. Jika sudah ada biaya, Finance mengajukan koreksi dengan alasan untuk disetujui GM.
- Nomor yang belum jelas menahan penyerahan HK dan penerbitan tagihan bulanan. Finance bisa membuka **Periksa urutan bon**. Setelah buku berubah, serahkan ulang. Di latihan, tiga bon yang sudah diketahui unitnya hanya menahan unit terkait. Ada satu contoh lembar rusak di riwayat.

Jika ada salah ketik pada bon aktif yang belum ditagih atau pada batas buku, Finance bisa mengajukan koreksi dari Bon layanan. GM memeriksa nomor lama, nomor baru, dan alasan di Persetujuan GM. Data berubah hanya setelah disetujui. Koreksi batas tidak bisa mengeluarkan bon yang sudah tercatat, termasuk bon batal.

## Data unit

Di Unit & STR, centang PPJB dan AJB secara terpisah. Tanggal boleh kosong. Tidak diperlukan nomor dokumen. Catat ID Provider bila ada. Sidik jari dan wajah hanya menandai status pendaftaran tanpa menyimpan data biometrik.

## Latihan 308 unit

Pilih Housekeeping, Engineering atau Finance di bagian **Latihan 308 unit**. Mulai dari peran mana saja, lalu pindah lewat tombol di atas tanpa keluar dari latihan. Ada 305 unit dengan meter lengkap dan tiga unit untuk dilatih. Angka, tanggal dan nomor bon contoh berubah saat **Acak Ulang**. Data latihan hanya tersimpan di tab itu.

1. **HK** memilih tiga bon fisik dalam urutan bebas. Salin nomor, pilih layanan dan isi jumlah. Tanggal mengikuti bon. Klik **Serahkan ke Finance**, masukkan jumlah nomor bon aktif yang diserahkan, termasuk input TR, dan centang konfirmasi. Unit tanpa layanan tidak perlu diisi satu per satu. Catat pengecualian bila ada unit yang belum selesai.
2. **Engineering** menyalin dua angka akhir dari catatan lapangan setiap unit. Angka awal diambil dari bulan sebelumnya. Pilih **Serahkan ke Finance**. Unit dengan data kosong atau anomali menunggu pemeriksaan.
3. **Finance → Tagihan bulanan** menunjukkan petugas, waktu penyerahan, unit siap, unit yang menunggu tim, unit yang perlu diperiksa dan unit selesai. Daftar awal hanya menampilkan pengecualian. Tekan **Terbitkan semua … invoice siap** satu kali. Tidak ada pesan yang dikirim. Setelah kekurangan dilengkapi, tim terkait menyerahkan ulang. Penerbitan berikutnya hanya memproses unit siap yang belum terbit.
4. Untuk langsung menguji penerbitan penuh dari halaman masuk, pilih **Coba Finance dengan 308 unit siap**. Setelah terbit, **Cetak … invoice / PDF** membuka dialog cetak untuk seluruh unit selesai.

Di luar latihan, gunakan kode ruang bersama yang sama di semua perangkat uji. Serah data dibuka mulai tanggal 20 sesuai periode sumber. TR dapat membantu mencatat bon, tetapi HK yang menyerahkan rekap. Setiap perubahan bon atau meter setelah penyerahan menahan unit terkait hingga tim bersangkutan menyerahkan ulang. Verifikasi jumlah dan kecocokan bon fisik tetap tanggung jawab HK. Latihan Q7A dan latihan lanjutan tetap terpisah untuk menguji alur khusus.

## Latihan bulanan

Pilih **Latihan bulanan Q7A** lalu **Buka tagihan Q7A**. Bulan lalu sudah lunas. Periksa IPL, listrik, PPJU, air, paket kebersihan, Aqua, gas dan laundry. Buka **Periksa sumber biaya** untuk melihat atau menambah bon sebagai HK dan memeriksa angka Engineering. WO lampu balkon masih berjalan sehingga belum ditagih.

1. Pilih **Terbitkan & cetak / PDF** lalu pilih printer atau Simpan sebagai PDF. Untuk menerbitkan tanpa mencetak, pilih **Terbitkan saja**. Mencetak tidak mengubah status kirim.
2. Pilih **Simulasikan pengiriman**. Buka **Lihat sebagai TR** untuk memeriksa pengiriman, penghuni, pekerjaan dan sisa tagihan.
3. Pilih **Kembali ke Finance**, lalu **Simulasikan lunas** untuk mencocokkan satu transfer contoh. Lihat kuitansi dan cek saldo nol sebagai TR.
4. Di **Semua unit** periksa total dan terbitkan sisa unit siap sekaligus. **Latihan lanjutan** dari halaman masuk tetap tersedia untuk kasus di luar rutinitas.

Tanggal tagihan latihan mengikuti tanggal hari ini atau tanggal 10, mana yang lebih awal, agar pembayaran normal tetap tepat waktu. Kasus Engineering mengikuti tanggal aktual. Data latihan hanya tersimpan di tab latihan.

## Sumber biaya dan tanggal tagihan

- **Housekeeping → Bon layanan** bisa diisi HK dan TR. Salin nomor bon fisik persis, termasuk nol di depan. Masukkan unit, tanggal, layanan dan jumlah. Pakai Tambah layanan bila satu bon berisi beberapa jenis barang. Nomor yang sudah dipakai atau dibatalkan diblokir di semua unit. Finance dan GM dapat memeriksa riwayat. Verifikasi fisik tetap dilakukan petugas.
- **Engineering → Catat meter** menerima angka langsung atau CSV. Angka akhir sebelumnya menjadi awal. Hasil tidak wajar perlu ditinjau oleh petugas lain. Meter yang telah ditagih terkunci.
- **Master Data → Katalog Barang & Jasa** mengatur tarif contoh. Perubahan tarif berlaku pada bon berikutnya. Untuk layanan baru yang hanya boleh lewat bon, pakai kode berawalan BON-. **Finance → Tagihan bulanan** menampilkan semua biaya yang siap ditagih tanpa mengetik ulang. Bon yang dicatat setelah penerbitan tetap terlihat sebagai layanan susulan. Bon yang belum ditagih menghambat tutup buku.
- Periode di PMS2 adalah bulan invoice. Target tanggal 20 dari PMS1 digunakan sebagai batas otomatis. Contoh invoice Januari 2027 mencakup bon dan meter 21 November–20 Desember 2026, parkir tambahan 2 Desember–1 Januari, pengiriman paling lambat 3 Januari dan jatuh tempo 20 Januari. Input lama tetap pada periode asal. Kontrak dan WO mengikuti jadwal yang berlaku di PMS2.
- Gunakan satu **Ruang bersama** untuk mencoba antarperangkat dengan data fiktif. Pilihan peran pada demo ini hanya untuk simulasi. Latihan bulanan tetap terpisah di tab sendiri.

## Penagihan rutin

- **Finance → Tagihan bulanan** menghitung biaya otomatis per unit. Jika penanggung sama, layanan tercatat, paket aktif dan WO berbayar yang selesai serta dikonfirmasi ikut dalam satu invoice. Layanan lama yang belum ditagih dari periode terbuka dapat ikut bila pemilik terverifikasi. Bila ada masalah, periksa bulan asal.
- Tinjau unit dengan pergantian penghuni atau penanggung terpisah satu per satu. Tombol penerbitan gedung mencakup seluruh unit siap dari 308 unit, meski daftar sedang difilter. Empat akun contoh lama tetap bisa dibuka terpisah. Periksa nominal sebelum menerbitkan. Invoice yang terbit dapat dicetak ulang.
- Saldo terdahulu yang memenuhi syarat ditampilkan saat terbit untuk penanggung yang sama. Piutang tetap ada di invoice asal. Pakai **Rekonsiliasi bank** untuk satu pembayaran atas beberapa tagihan.
- Kirim di luar aplikasi, lalu pilih **Catat pengiriman** dan cantumkan referensi bukti kirim. Status ini berdasarkan konfirmasi petugas. Hanya Master dapat mengoreksi catatan kirim dengan alasan. Situs demo hanya untuk data fiktif.
- **Cocokkan & lunasi** tersedia jika satu mutasi impor memiliki keterangan persis nomor invoice, jumlahnya sama dengan sisa tagihan dan alokasi ke invoice itu valid. Periksa mutasi dahulu. **Catat pelunasan** dipakai untuk pembayaran yang belum diimpor.
- Di Home TR, ketik unit atau nama terdaftar. Pilih hasil untuk melihat penghuni, keluhan, pekerjaan, riwayat pembayaran, pengiriman serta tindak lanjut. Gunakan **Tanya Finance** untuk menghubungkan pertanyaan ke invoice yang sesuai. Di perangkat berbeda gunakan ruang bersama yang sama di luar latihan.

## Penagihan khusus dan laporan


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

**Latihan keberatan tagihan**. Pilih **Latihan lanjutan · keluhan dan koreksi** lalu **Coba keberatan tagihan**. Simpan contoh dengan invoice fiktif. Buka **Panduan Latihan**, ganti ke **Finance**, buka keberatan dan laporkan hasil. Kembali sebagai TR untuk konfirmasi. Untuk menguji eskalasi, gunakan **Master** dalam latihan yang sama. Data latihan hanya di tab itu. Untuk pengujian bersama di beberapa perangkat, gunakan **Sinkronisasi** dan kode ruang yang sama di luar mode latihan.

Alur WO manual sebelumnya tetap tersedia di Customer Services. Semua permintaan tampil bersama di **Permintaan penghuni**. Muat ulang seluruh tab lama saat berganti versi.


Pilih **Latihan lanjutan · keluhan dan koreksi**. Ikuti laporan CS, kembali ke Panduan Latihan untuk berganti ke Engineering lalu kembali ke CS untuk konfirmasi penghuni sebelum melanjutkan ke Finance. Pilih **Master → Home** untuk memeriksa antrean dan piutang. Semua bukti hanya untuk simulasi. Jangan gunakan data pribadi, nomor rekening atau dokumen asli.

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
3. Di **Work Order**, pilih WO eksternal tersebut. Coba edit, tambah petugas, balas laporan, serta tambahkan item atau jasa dari **Katalog Barang & Jasa**. Untuk pekerjaan internal, buat WO dari **Work Order**.
4. Cetak WO lewat **Cetak WO**. Masukkan waktu kerja dan tindakan melalui **Tutup WO**, lalu centang tanda tangan. WO penghuni memerlukan foto demo sebelum dan sesudah. **Cetak Penutupan** menampilkan hasil dan foto.
5. Kembali ke CS. Di **Tenant Request Belum Selesai**, pilih **Konfirmasi Penghuni**. Catat nama, kanal dan hasil. Jika keluhan belum selesai, buka ulang WO yang sama. Jika tidak ada jawaban, biarkan menunggu. Biaya WO baru tersedia setelah konfirmasi selesai. Periksa **Tenant Request Selesai**, **Work Order Close** (filter tahun), dan **Work Order Report** (filter rentang tanggal WO). Kembali ke **Home** untuk memeriksa penghitung status.
6. Untuk mencoba di layar ponsel tanpa memublikasikan demo, gunakan tampilan perangkat seluler di alat pengembang browser. Geser tabel secara horizontal untuk kolom di luar layar.

## Tenancy, serah terima, dan Finance

- **Tenancy Management.** Daftar penghuni aktif, riwayat pemilik dan daftar penyewa lintas unit tetap tersedia. Untuk mengelola satu unit gunakan **Unit & STR**. Form penyewa dapat menghitung tanggal akhir sewa dari jumlah bulan.
- **Serah Terima.** Pilih unit untuk mencatat hingga tiga undangan. Lengkapi checklist dan nama pemilik sebelum menyelesaikan STR.
- **Engineering.** Pilih Pembacaan Meter, masukkan periode, meter awal/akhir, dan foto demo jika tersedia. Gunakan Koreksi untuk periode yang sudah dicatat. Periksa penanda pemakaian sebelum Finance menerbitkan tagihan.
- **Finance.** Di Generate Invoices IPL SF atau Generate Invoice WE, gunakan View, Generate, Undo Generate bila perlu, lalu Post. Catat pembayaran di Daftar Invoice. Buka Debtor Account untuk mutasi lintas bulan. Tagihan MC mengikuti penyewa yang berlaku untuk periode itu, IPL break dan kredit IPL. Invoice OT menagih pemilik berdasarkan katalog layanan. Bukti pembayaran dan data bank asli tidak digunakan dalam demo.
- **Master Data.** Master dapat menyimpan satu harga untuk semua unit atau lima harga menurut kelompok tipe. IPL & SF per Unit menampilkan 308 unit dengan filter dan perubahan tarif bertanggal efektif per unit atau untuk semua unit. Invoice terbit menyimpan nilai saat diterbitkan.
- **Housekeeping.** Kontrak memilih paket mingguan atau bulanan yang aktif dari Master Data. Kuota dan harga sesuai unit disalin ketika kontrak disimpan. Siklus kontrak menghasilkan biaya OT saat penagihan.
- **CSV.** Pilih Template unit di Unit & STR atau Template CSV di Item Master, Active Tenant atau Pembacaan Meter. Tinjau baris sebelum menerapkan impor. Unduh CSV mengikuti filter pada tabel.
- **Sinkronisasi.** Pilih Sinkronisasi untuk membuat ruang demo atau memasukkan kode yang sudah dibagikan. Peserta yang memegang kode dapat mengakses data ruang tersebut. Versi perubahan mencegah perangkat menimpa perubahan satu sama lain. Di server lokal ruang hanya bertahan selama proses server berjalan. Hosting menggunakan penyimpanan terpisah milik PMS2.

## Penyimpanan dan kapasitas

- **Perangkat ini** menggunakan IndexedDB. Saat pertama dibuka, data lokal v2.5.1 disalin tanpa menghapus salinan lama. Kuota mengikuti browser dan perangkat. Menghapus data situs akan menghapus data lokal.
- **Ruang bersama** menggunakan blok terkompresi di D1. Kosongkan kode saat pertama membuat ruang untuk menyalin data perangkat. Simpan kodenya. Buka ruang yang sama di perangkat kedua untuk melihat perubahan. Data ruang lama beralih ke format baru saat perubahan berikutnya berhasil disimpan. Muat ulang seluruh tab lama sebelum menyunting.
- Setiap penyimpanan mengirim blok yang berubah. Versi baru tersedia setelah semua blok diterima dan revisi diperiksa. Jika perangkat lain lebih dahulu menyimpan, muat ulang dan periksa hasilnya sebelum mengulang. Lampiran disimpan terpisah di perangkat atau R2 dan dibuka sesuai kebutuhan.
- Pilih **Ruang bersama** untuk memeriksa jumlah invoice, pembayaran dan kapasitas. Batas demo per ruang adalah 64 MiB untuk data terkompresi yang dikodekan atau 4.096 blok, mana yang tercapai lebih dahulu. Peringatan muncul di dialog pada 80%. Data tetap dimuat ke memori perangkat saat ruang dibuka. Uji kapasitas lokal memakai riwayat fiktif 308 unit selama 120 bulan tanpa foto. Hasil bergantung pada isi transaksi dan perangkat.
- Demo ini belum menyediakan akun operasional, manajemen hak akses produksi, atau prosedur pencadangan dan pemulihan untuk data asli.

## Mode Latihan

- Masuk sebagai salah satu peran demo, lalu pilih **Latihan lanjutan**. Panduan berisi kasus untuk Tenant Relations, Engineering, Finance, Housekeeping, dan Master.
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
