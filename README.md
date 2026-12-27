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

Pesanan yang sudah dibuat tetap memakai cara bayar semula walaupun pilihannya diganti.

## Gambar soal

Gambar yang diunggah dari panel admin disimpan privat di folder Drive "Gambar Soal Tryout CPNS". Folder dibuat otomatis saat gambar pertama diunggah, dan ID-nya dicatat di Script Property `FOLDER_GAMBAR_ID`. Jangan bagikan folder atau berkasnya. Peserta menerima gambar lewat server setelah token sesinya diperiksa. Kolom `gambar_url` berisi `drive:ID` untuk gambar ini, atau alamat `https://` untuk gambar lama. Gambar yang diganti atau soalnya dihapus dipindah ke sampah Drive.

Import massal soal figural: tulis baris `GAMBAR: nama-berkas.png`, lalu pilih berkasnya di tab Import soal. Baris A sampai E boleh tidak ditulis karena pilihannya ada di gambar.

## Setelah mengubah Code.gs

Setiap kali `Code.gs` berubah: Deploy > Manage deployments > Edit > New version, supaya URL tetap sama.
