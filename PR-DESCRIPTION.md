## Ringkasan

Draf demo Manhattan PMS v2, tahap 1–2: mengikuti urutan kerja dari laporan penghuni sampai WO ditutup. Dibangun dari brief, tanpa menyalin kode, data, atau aset ICMAP. Terpisah dari Manhattan PMS yang digunakan saat ini.

### Layar dan alur yang dibangun

| Layar | Cakupan |
|---|---|
| Masuk demo | Pilih satu profil CS atau Engineering, tanpa sandi; keluar untuk mengganti profil. |
| Kerangka aplikasi | Header proyek dan pengguna, lencana WO Pending dan Complain; Penyewa Expired menampilkan “—” sampai modul Penyewa tersedia, menu horizontal dengan sub-menu; tanpa sidebar. Pencarian per kolom, pemilihan baris, toolbar, dialog, dan paginasi pada tabel yang berlaku. |
| Home | Jumlah unit sudah STR; jumlah laporan untuk Pesan Diterima, Dalam Pengecekan, Dalam Proses, dan Selesai. |
| Item Master File | Daftar kode, deskripsi, dan harga item/jasa; tambah dan ubah item yang digunakan pada WO. |
| Tenant Request Belum Selesai | Input laporan dan lampiran contoh, pilihan unit otomatis, verifikasi dengan petugas/tanggal, antrian WO TO ENG atau WO TO CS, dan BUAT WO eksternal. |
| Tenant Request Selesai | Riwayat laporan setelah WO ditutup, termasuk petugas yang menutup. |
| Work Order | Grid WO beserta filter kolom; buat WO internal, edit WO, balas laporan yang tertaut, tetapkan petugas, tambahkan item/jasa dan lihat total, tutup WO dengan rincian tindakan dan foto demo, serta tampilan cetak. |
| Work Order Close | Daftar WO tertutup dengan filter tahun. |
| Work Order Report | Daftar WO dengan filter tanggal awal dan akhir berdasarkan tanggal WO dan unduhan CSV dengan nominal angka tanpa format. |

Tanggal menggunakan format `dd/mm/yyyy` dan waktu Jakarta; nominal memakai rupiah tanpa desimal. Untuk layar sempit, tabel dirancang agar dapat digeser horizontal. Catatan operasional: CS menangani unit yang sudah STR; Developer/CR menangani unit yang belum STR. Ini adalah panduan pada footer, bukan pembatasan otomatis dalam demo.

### Yang belum dibuat

- **Tenancy Management:** Lot Type, Lot Master File, Active Tenant, Inactive Tenant, Ownership History, dan Penyewa.
- **Serah Terima Unit:** Handover Invitation, Serah Terima, Invitation 3x, Checklist Unit, dan Handover Report.
- **Debtor:** Debtor Account, virtual account bank, dan Statement of Account.
- **Account Receivable:** Generate Invoices IPL SF dan Generate Invoice WE, termasuk View, Generate, Undo Generate, dan Post.
- Tidak ada pemilih proyek (Manhattan saja). Tidak ada autentikasi produksi, otorisasi per peran, penyimpanan bersama, atau integrasi sistem produksi.

**Auth/login files changed: `demo-login.mjs` (profil dan sesi demo) dan `app.mjs` (tampilan serta pemanggilan masuk/keluar demo). Tidak ada autentikasi sungguhan.**

### Cara verifikasi

- Jalankan `npm test` dan `npm run test:e2e` (tes browser memerlukan Playwright dan Chromium).
- Untuk tinjauan manual, mulai dengan `npm start` dan ikuti alur di [README](README.md).

- `npm test`: 7 lulus, termasuk uji aturan bisnis dan uji awal aplikasi dari server lokal untuk kedua profil.
- `npm run test:e2e`: skenario tersedia, tetapi tidak dapat dijalankan di lingkungan ini karena Chromium tidak terpasang. Tata letak ponsel dan pratinjau cetak belum diverifikasi di browser.
