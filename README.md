# Manhattan PMS v2

Demo lokal alur layanan penghuni untuk Manhattan Condominium Medan, dibuat terpisah dari Manhattan PMS yang berjalan. Draf ini mencakup tahap 1–2, dari penerimaan laporan hingga penutupan dan pelaporan Work Order (WO).

## Coba demo

Jalankan dengan Node.js 22 atau lebih baru. Tidak perlu paket tambahan, akun, atau basis data untuk menjalankan aplikasi.

```sh
npm start
```

Buka **http://127.0.0.1:4173/** dan pilih **CS** atau **Engineering**. Untuk mengganti peran, keluar lalu pilih profil demo lain. Server hanya mendengarkan di komputer lokal. Gunakan `PORT=4180 npm start` jika port bawaan sedang dipakai.

### Alur uji utama

1. Sebagai CS, buka **Customer Services → Tenant Request Belum Selesai**, lalu **Input**. Isi tanggal laporan, unit demo seperti A-0101, nama pelapor fiktif, status pelapor, kategori, dan kanal laporan.
2. Pilih baris laporan baru. Verifikasi, teruskan melalui **WO TO ENG** atau **WO TO CS**, lalu pilih **BUAT WO**.
3. Di **Work Order**, pilih WO eksternal tersebut. Coba edit, tambah petugas, balas laporan, serta tambahkan item atau jasa dari **Item Master File**. Untuk pekerjaan internal, buat WO dari **Work Order**.
4. Cetak WO lewat **Cetak WO**. Masukkan waktu mulai dan tutup, tindakan yang diambil, dan foto contoh melalui **Tutup WO**.
5. Periksa **Tenant Request Selesai**, **Work Order Close** (filter tahun), dan **Work Order Report** (filter rentang tanggal WO). Kembali ke **Home** untuk memeriksa penghitung status.
6. Untuk mencoba di layar ponsel tanpa memublikasikan demo, gunakan tampilan perangkat seluler di alat pengembang browser. Geser tabel secara horizontal untuk kolom di luar layar.

## Pengujian

```sh
npm test
npm run test:e2e
```

Tes browser memerlukan Playwright dan Chromium yang tersedia pada lingkungan pengujian; keduanya tidak diperlukan untuk menjalankan aplikasi.

## Batas demo

- Seluruh data awal fiktif. Jangan memasukkan data penghuni atau mengunggah dokumen asli. Data dan lampiran demo bersifat lokal di browser, tidak tersinkron antar perangkat, dan bukan cadangan operasional.
- Profil CS dan Engineering hanya mengubah pengalaman demo, bukan autentikasi atau pembatasan akses. Tidak ada sandi, integrasi ICMAP, server data, atau pengiriman balasan ke luar aplikasi.
- Belum ada modul **Tenancy Management**, **Serah Terima Unit**, **Debtor Account**, atau **Account Receivable**. Lihat [rincian draf](PR-DESCRIPTION.md) untuk daftar layar.
