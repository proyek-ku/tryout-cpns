# Tryout CPNS (SKD)

Frontend statis di GitHub Pages, backend Google Apps Script, database Google Sheets, pembayaran Midtrans Snap.

## Struktur

```
tryout-cpns/
├── index.html              landing: kuis gratis, paket member, login, dashboard member
├── ujian.html              antarmuka CAT, spesifikasi di docs/ujian.md
├── admin.html              panel admin + import soal massal
├── assets/
│   ├── css/style.css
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
└── tests/                  tes backend: node --test tests/backend.test.js tests/parser.test.js
                            coba lokal: node tests/server.js lalu buka http://localhost:8080
```

Jangan pernah menaruh Server Key Midtrans atau password admin di repo ini. Tempatnya di Script Properties.

## Jenis paket

| Jenis di admin | `tipe` | Harga | Keterangan |
|---|---|---|---|
| Kuis gratis (tamu) | `guest` | 0 | Berisi soal. Dikerjakan tanpa login, lalu muncul QRIS bayar seikhlasnya. |
| Ujian khusus member | `ujian` | 0 | Berisi soal. Tidak dijual sendiri, dibuka member dengan 1 kuota. |
| Paket kuota (member) | `member` | di atas 0 | Tidak berisi soal. Dibayar lewat Midtrans, menambah kuota. |

Paket kuota baru bisa dibeli kalau ada ujian khusus member yang aktif dan sudah punya soal. Kuis tamu lama yang masih berharga tidak tampil di halaman depan. Untuk membukanya, simpan ulang di panel admin sebagai kuis gratis atau ujian khusus member.

## Pasang backend

1. Buka project Apps Script, lalu Project Settings > Script Properties. Isi:
   - `MIDTRANS_SERVER_KEY`: Server Key Sandbox
   - `MIDTRANS_SIGNATURE_KEY`: Signature Secret Key Sandbox (halaman Access Keys yang sama)
   - `MIDTRANS_IS_PRODUCTION`: `false`
   - `ADMIN_USERNAME`
   - `ADMIN_PASSWORD`: minimal 10 karakter
2. Jalankan fungsi `setupDatabase`, setujui izin yang diminta. Opsional: jalankan `isiPaketContoh` untuk mengisi lima paket contoh. Soalnya dimasukkan sendiri lewat panel admin.
3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Salin URL yang berakhiran `/exec`.
4. Dashboard Midtrans (Sandbox) > Settings > Payment > Notification URL: tempel URL `/exec`.

Setiap kali `Code.gs` berubah: Deploy > Manage deployments > Edit > New version, supaya URL tetap sama.
