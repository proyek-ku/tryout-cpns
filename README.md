# Tryout CPNS (SKD)

Frontend statis di GitHub Pages, backend Google Apps Script, database Google Sheets, pembayaran Midtrans Snap.

## Struktur

```
tryout-cpns/
├── index.html              landing: kuis gratis, paket member, login, dashboard member
├── materi.html             materi dan rumus cepat SKD, bisa dibaca tanpa akun
├── ujian.html              antarmuka CAT, spesifikasi di docs/ujian.md
├── admin.html              panel admin + import soal massal
├── manifest.webmanifest    supaya bisa dipasang ke layar utama Android
├── assets/
│   ├── css/style.css
│   ├── img/                logo.svg, ikon.svg (satu set ikon), dan PNG untuk layar utama
│   └── js/
│       ├── config.js       URL Web App + Client Key Midtrans (boleh publik)
│       ├── api.js          satu pintu ke backend
│       ├── index.js
│       ├── ujian.js
│       ├── admin.js
│       ├── kkm.js          Passing Grade standar SKD dan peringatan paket
│       ├── baca-word.js    membaca soal dan gambar dari Word (.docx) atau .txt
│       └── parser-aiken.js parser format [TWK]/[TIU]/[TKP]
├── CLAUDE.md               catatan untuk Claude Code
├── docs/                   spesifikasi
├── apps-script/            disalin ke Apps Script, tidak dipakai GitHub Pages
│   ├── Code.gs
│   └── appsscript.json
└── tests/                  tes backend: node --test tests/*.test.js
                            coba lokal: node tests/server.js lalu buka http://localhost:8080
```

Jangan pernah menaruh Server Key Midtrans atau password admin di repo ini. Tempatnya di Script Properties.

Alamat halaman tidak memakai ekstensi: `./`, `./ujian`, dan `./admin`. Alamat lama berakhiran `.html` tetap bisa dibuka.

PNG di `assets/img/` dibuat dari `logo.svg` versi putih di atas `#1d4e9e`. Kalau logonya berubah, buat ulang ketiganya dengan ukuran yang sama. Di versi maskable, logo harus tetap di dalam lingkaran 80% dari lebar gambar.

## Jenis paket

| Jenis di admin | `tipe` | Harga | Keterangan |
|---|---|---|---|
| Kuis gratis (tamu) | `guest` | 0 | Berisi soal. Dikerjakan tanpa login, lalu muncul QRIS bayar seikhlasnya. |
| Ujian khusus member | `ujian` | 0 | Berisi soal. Tidak dijual sendiri, dibuka member dengan 1 kuota. |
| Paket kuota (member) | `member` | di atas 0 | Tidak berisi soal. Dibayar lewat Midtrans atau QRIS pemilik, menambah kuota. |

Paket kuota baru bisa dibeli kalau ada ujian khusus member yang aktif dan sudah punya soal. Kuis tamu lama yang masih berharga tidak tampil di halaman depan. Untuk membukanya, simpan ulang di panel admin sebagai kuis gratis atau ujian khusus member.

## Pasang backend

1. Buka project Apps Script, lalu Project Settings > Script Properties. Isi:
   - `MIDTRANS_SERVER_KEY`: Server Key Sandbox
   - `MIDTRANS_SIGNATURE_KEY`: Signature Secret Key Sandbox (halaman Access Keys yang sama)
   - `MIDTRANS_IS_PRODUCTION`: `false`
   - `ADMIN_USERNAME`
   - `ADMIN_PASSWORD`: minimal 10 karakter
2. Jalankan fungsi `setupDatabase`, setujui izin yang diminta: Sheets, koneksi keluar, dan Google Drive khusus berkas yang dibuat skrip ini (`drive.file`). Layanan lanjutan Drive API v3 sudah tercantum di `appsscript.json`. Opsional: jalankan `isiPaketContoh` untuk mengisi lima paket contoh. Soalnya dimasukkan sendiri lewat panel admin.
3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Salin URL yang berakhiran `/exec`.
4. Dashboard Midtrans (Sandbox) > Settings > Payment > Notification URL: tempel URL `/exec`.

## Cara bayar paket member

Dipilih di panel admin, tab Pembayaran.

- **Midtrans**: status lunas datang dari webhook, kuota bertambah otomatis.
- **QRIS saya**: pembeli membayar ke QRIS pemilik dengan nominal unik, lalu menekan "Saya sudah bayar". Kuota bertambah setelah admin menekan Setujui di tab Transaksi. Cocokkan nominal dengan uang yang benar-benar masuk, bukan dengan tangkapan layar. QRIS paket terpisah dari QRIS bayar ikhlas.

### ACC otomatis dari notifikasi HP

QRIS statis tidak punya webhook. Sebagai gantinya, HP Android yang menerima notifikasi uang masuk bisa meneruskannya ke backend, lalu pesanan dengan nominal unik yang sama langsung lunas.

1. Panel admin > Pembayaran > **Aktifkan ACC otomatis**. Kuncinya hanya tampil sekali.
2. Di HP, buat makro MacroDroid: pemicu notifikasi diterima dari aplikasi DANA, tindakan HTTP Request `POST` ke URL `/exec` dengan jenis konten `text/plain`:

   ```
   KABAR-HP <kunci>
   {not_title} {notification}
   ```

3. Tekan **Periksa sambungan** di panel admin.

Notifikasi dicatat di tab `Kabar`. Yang tidak cocok, memuat lebih dari satu nominal, atau bukan kalimat uang masuk tidak melunasi apa pun, dan tetap bisa disetujui manual. Kalau HP mati atau tidak ada internet, persetujuan manual tetap berlaku.

Pesanan yang sudah dibuat tetap memakai cara bayar semula walaupun pilihannya diganti.

Pembayaran lewat transfer atau tunai dicatat dengan tombol **Tambah pesanan manual** di tab Transaksi. Pesanannya langsung lunas dan kuota member bertambah, jadi catat hanya setelah uangnya diterima.

## Passing Grade

Standar SKD 2026 (KepmenPANRB 674/2026, kebutuhan umum): TWK 65, TIU 80, TKP 166 untuk 30/35/45 soal dalam 100 menit. Peserta lulus kalau ketiganya tercapai. Di formulir paket, tombol **Isi sesuai standar SKD** menghitung Passing Grade dari jumlah soal paket itu dengan proporsi yang sama, misalnya 15/15/30 untuk 6/6/8 soal.

Passing Grade dicatat di setiap hasil saat ujian selesai, jadi mengubah paket tidak mengubah hasil lama.

## Kelola data dari admin

| Data | Bisa | Yang perlu diketahui |
|---|---|---|
| Paket | tambah, ubah, hapus | Hanya paket nonaktif tanpa ujian berjalan yang bisa dihapus. Soal dan gambarnya ikut hilang. Barisnya tetap ada di tab `Packages` dengan status `dihapus`, jangan dihapus manual. |
| Soal | tambah, ubah, cari, hapus beberapa sekaligus | Nilai yang memuat soal terhapus tidak bisa dihitung ulang. |
| Kode promo | tambah, ubah, hapus | |
| Transaksi | pesanan manual, ubah data pembeli, hapus | Status Midtrans tidak bisa diubah. Menghapus transaksi tidak mengubah kuota. |
| Nilai | ubah nama dan skor, hitung ulang, hapus | Total dan status lulus dihitung server. Nilai yang diubah tangan ditandai, dan dilewati saat menghitung ulang satu paket. |
| Member | tambah, ubah, setel ulang password, hapus | Transaksi dan nilai member yang dihapus tetap tersimpan. |

## Gambar soal

Gambar yang diunggah dari panel admin disimpan privat di folder Drive "Gambar Soal Tryout CPNS". Folder dibuat otomatis saat gambar pertama diunggah, dan ID-nya dicatat di Script Property `FOLDER_GAMBAR_ID`. Jangan bagikan folder atau berkasnya. Peserta menerima gambar lewat server setelah token sesinya diperiksa. Kolom `gambar_url` berisi `drive:ID` untuk gambar ini, atau alamat `https://` untuk gambar lama. Gambar yang diganti atau soalnya dihapus dipindah ke sampah Drive.

## Grup, kocok, dan latihan khusus

- **Grup** adalah topik soal untuk admin, misalnya "Verbal Analogi". Diisi lewat baris `GRUP:` saat import, otomatis dari berkas paket tryout, atau dengan tombol **Atur grup** di tab Soal.
- **Kocok** diatur per paket di tab Paket dan harga: soal TWK, TIU, TKP, dan pilihan jawaban, masing-masing terpisah.
- **Salin ke kuis lain** membuat latihan khusus dari soal terpilih, misalnya semua soal satu grup. Kuis baru dibuat nonaktif.

## Import soal dari Word

Di tab Import soal, unggah `.docx` atau `.txt`. Dua susunan dikenali:

- **Format Aiken**: header `[TWK]`, `[TIU]`, atau `[TKP]`, pilihan A sampai E, lalu `ANSWER:` (TWK dan TIU) atau nilai `[1]` sampai `[5]` di akhir tiap pilihan (TKP), dan `PEMBAHASAN:`. Contohnya di `assets/contoh/contoh-soal.docx`.
- **Paket tryout**: soal bernomor per bagian, kunci dan pembahasan di belakang.

Gambar di dalam Word ikut terbaca, termasuk pilihan yang masing-masing berupa gambar: semuanya disatukan menjadi satu gambar soal berlabel A sampai E. Bentuk, SmartArt, dan gambar EMF/WMF tidak bisa dibaca, jadi ubah dulu menjadi PNG. Berkasnya dibaca di browser dan tidak diunggah ke mana pun. Yang disimpan hanya soal di pratinjau, dan soal selalu ditambahkan, tidak menggantikan yang lama.

Tanpa Word, soal figural bisa ditempel sebagai teks: tulis baris `GAMBAR: nama-berkas.png`, lalu pilih berkasnya di tab Import soal. Baris A sampai E boleh tidak ditulis karena pilihannya ada di gambar.

## Setelah mengubah Code.gs

1. Tempel isi `Code.gs` yang baru ke Apps Script, lalu simpan.
2. Kalau ada kolom baru di `SKEMA`, jalankan `setupDatabase` sekali. Data lama tidak ditimpa.
3. Deploy > Manage deployments > Edit > New version, supaya URL tetap sama.

Pasang backend dulu, baru gabungkan perubahan frontend ke `main`.
