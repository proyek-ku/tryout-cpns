# Tryout CPNS (SKD)

Frontend statis di GitHub Pages, backend Google Apps Script, database Google Sheets, pembayaran Midtrans Snap.

## Struktur

```
tryout-cpns/
├── index.html              landing: kuis tamu, paket member, login, dashboard member
├── ujian.html              antarmuka CAT (belum dibuat, lihat docs/ujian.md)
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

## Pasang backend

1. Buka project Apps Script, lalu Project Settings > Script Properties. Isi:
   - `MIDTRANS_SERVER_KEY`: Server Key Sandbox
   - `MIDTRANS_SIGNATURE_KEY`: Signature Secret Key Sandbox (halaman Access Keys yang sama)
   - `MIDTRANS_IS_PRODUCTION`: `false`
   - `ADMIN_USERNAME`
   - `ADMIN_PASSWORD`: minimal 10 karakter
2. Jalankan fungsi `setupDatabase`, setujui izin yang diminta. Opsional: jalankan `isiPaketContoh`.
3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Salin URL yang berakhiran `/exec`.
4. Dashboard Midtrans (Sandbox) > Settings > Payment > Notification URL: tempel URL `/exec`.

Setiap kali `Code.gs` berubah: Deploy > Manage deployments > Edit > New version, supaya URL tetap sama.
