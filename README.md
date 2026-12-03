# Manhattan PMS v2

**PMS2 adalah demo Tenant Request, Work Order, tenancy, serah terima, Housekeeping, meter dan penagihan bulanan Manhattan. Gunakan data fiktif.**

## Coba demo

Jalankan dengan Node.js 22 atau lebih baru. Tidak perlu paket tambahan, akun, atau basis data untuk menjalankan aplikasi.

```sh
npm start
```

Buka **http://127.0.0.1:4173/** dan pilih **CS**, **Engineering**, **Finance**, atau **Master**. Untuk mengganti peran, keluar lalu pilih profil demo lain. Server hanya mendengarkan di komputer lokal. Gunakan `PORT=4180 npm start` jika port bawaan sedang dipakai.

### Alur uji utama

1. Sebagai CS, buka **Customer Services → Tenant Request Belum Selesai**, lalu **Input**. Isi tanggal laporan, unit demo seperti A-0101, nama pelapor fiktif, status pelapor, kategori, dan kanal laporan.
2. Pilih baris laporan baru. Verifikasi, teruskan melalui **WO TO ENG** atau **WO TO CS**, lalu pilih **BUAT WO**.
3. Di **Work Order**, pilih WO eksternal tersebut. Coba edit, tambah petugas, balas laporan, serta tambahkan item atau jasa dari **Item Master File**. Untuk pekerjaan internal, buat WO dari **Work Order**.
4. Cetak WO lewat **Cetak WO**. Masukkan waktu kerja dan tindakan melalui **Tutup WO**, lalu centang tanda tangan. WO penghuni memerlukan foto demo sebelum dan sesudah. **Cetak Penutupan** menampilkan hasil dan foto.
5. Periksa **Tenant Request Selesai**, **Work Order Close** (filter tahun), dan **Work Order Report** (filter rentang tanggal WO). Kembali ke **Home** untuk memeriksa penghitung status.
6. Untuk mencoba di layar ponsel tanpa memublikasikan demo, gunakan tampilan perangkat seluler di alat pengembang browser. Geser tabel secara horizontal untuk kolom di luar layar.

## Tenancy, serah terima, dan Finance

- **Tenancy Management.** Gunakan Lot Master untuk mencari 308 kode unit Queen/Prince, mengisi pemilik demo, dan mencatat penghuni atau penyewa. Active Tenant menyediakan tindakan profil, keluarga, Terminate Lot dengan alasan, dan Handover. Form penyewa dapat menghitung akhir sewa dari jumlah bulan. Cari misalnya `Q 7A`, `Q-7A`, atau nomor lantai. Empat kode unit lama tetap tersedia untuk catatan demo yang sudah ada.
- **Serah Terima.** Pilih unit untuk mencatat hingga tiga undangan. Lengkapi checklist dan nama pemilik sebelum menyelesaikan STR.
- **Engineering.** Pilih Pembacaan Meter, masukkan periode, meter awal/akhir, dan foto demo jika tersedia. Gunakan Koreksi untuk periode yang sudah dicatat. Periksa penanda pemakaian sebelum Finance menerbitkan tagihan.
- **Finance.** Pilih periode Penagihan Bulanan, tinjau unit siap, terbitkan, lalu catat pembayaran melalui Debtor Account. Tagihan MC mengikuti penyewa yang berlaku untuk periode itu, IPL break dan kredit IPL. Invoice OT menagih pemilik berdasarkan katalog layanan. Bukti pembayaran dan data bank asli tidak digunakan dalam demo.
- **Master Data.** Master dapat menyimpan satu harga untuk semua unit atau lima harga menurut kelompok tipe. IPL & SF per Unit menampilkan 308 unit dengan filter dan perubahan tarif bertanggal efektif per unit atau untuk semua unit. Invoice terbit menyimpan nilai saat diterbitkan.
- **Housekeeping.** Kontrak memilih paket mingguan atau bulanan yang aktif dari Master Data. Kuota dan harga sesuai unit disalin ketika kontrak disimpan. Penagihan kontrak otomatis belum tersedia.
- **CSV.** Mulai dari Template CSV di Item Master, Lot Master, Active Tenant, atau Pembacaan Meter. Tinjau baris sebelum menerapkan impor. Unduh CSV mengikuti filter pada tabel.
- **Sinkronisasi.** Pilih Sinkronisasi untuk membuat ruang demo atau memasukkan kode yang sudah dibagikan. Peserta yang memegang kode dapat mengakses data ruang tersebut. Versi perubahan mencegah perangkat menimpa perubahan satu sama lain. Di server lokal ruang hanya bertahan selama proses server berjalan. Hosting menggunakan penyimpanan terpisah milik PMS2.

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
node test/gm-browser.mjs\nnode test/practice-browser.mjs
```

Tes browser memerlukan Playwright dan Chromium yang tersedia pada lingkungan pengujian; keduanya tidak diperlukan untuk menjalankan aplikasi.

## Batas demo

- Seluruh data awal fiktif. Jangan memasukkan data penghuni atau mengunggah dokumen asli. Data biasa tersimpan di browser. Ruang bersama adalah fitur opsional untuk data simulasi lintas perangkat.
- Profil CS, Engineering, Finance, dan Master adalah peran simulasi. Kode ruang mengontrol akses ke ruang bersama. Pemegang kode memiliki akses terhadap data simulasi.
- Fitur keuangan memakai aturan Manhattan yang dapat diverifikasi. Data produksi, pencocokan bank, dokumen identitas asli dan otorisasi operasional berada di luar demo. Rincian PR awal tersedia di [PR-DESCRIPTION](PR-DESCRIPTION.md).
