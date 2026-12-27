# Tryout CPNS (SKD)

Web tryout SKD berbayar. Pemilik: Andre. Balas dalam Bahasa Indonesia santai, langsung kerjakan sampai jadi, jangan cuma memberi langkah-langkah.

Repo ini **publik** dan branch `main` langsung tayang di https://trycpns.bang-andre.my.id/ (1-2 menit setelah push). Alamat lama https://proyek-ku.github.io/tryout-cpns/ dialihkan GitHub ke sana.

Domain `bang-andre.my.id` ada di DomaiNesia: catatan DNS `CNAME trycpns -> proyek-ku.github.io`. Berkas `CNAME` di root repo jangan dihapus atau diubah, situsnya akan lepas dari domain itu.

## Arsitektur

- Frontend: HTML + Bootstrap 5.3.3 + JavaScript biasa, tanpa build step. GitHub Pages dari root `main`.
- Backend: `apps-script/Code.gs`, satu Web App Google Apps Script. Semua permintaan POST JSON `{action, ...}`.
- Database: Google Sheets, tab `Users Packages Questions Transactions Results Sessions Settings Kabar Reset Promos`. Kolom baru selalu ditambahkan di akhir `SKEMA`; `setupDatabase` menambahkannya ke tab lama.
- Pembayaran paket member: dipilih admin di tab Pembayaran (`metode_bayar` di `Settings`). `midtrans` = Snap, masih **Sandbox**, menunggu akun Production disetujui. `qris` = QRIS milik Andre dengan nominal unik, disetujui manual di tab Transaksi. Selain itu admin bisa mencatat pesanan `manual` (transfer atau tunai) kapan saja.

Tipe paket (kolom `tipe` di `Packages`):

| Tipe | Isi | Harga | Cara membuka |
|---|---|---|---|
| `guest` | soal | selalu 0 | siapa saja tanpa login, QRIS bayar seikhlasnya di layar hasil |
| `ujian` | soal | selalu 0, tidak dijual sendiri | member login, memotong 1 kuota |
| `member` | kuota, tanpa soal | wajib di atas 0 | member login, bayar lewat Midtrans atau QRIS |

KKM (nilai ambang batas, kolom `passing_*` di `Packages`) mengikuti KepmenPANRB 674/2026: TWK 65, TIU 80, TKP 166 untuk 30/35/45 soal, 100 menit. Angka dan rumus untuk paket kecil ada di `assets/js/kkm.js`. Di layar peserta dan admin istilahnya "Passing Grade" (permintaan Andre, 28 Desember 2026). Kata KKM hanya tersisa di nama kode dan dokumen ini.

`README.md` berisi struktur file dan cara pasang backend.

## Status

- [x] Backend online, webhook Midtrans terpasang
- [x] `index.html`: landing, kuis gratis, paket member, login, dashboard member
- [x] `materi.html`: materi dan rumus cepat SKD dari dokumen Andre, publik, tanpa JavaScript khusus
- [x] `admin.html`: paket, soal, import massal, transaksi, nilai
- [x] `ujian.html`: layar CAT. Spesifikasi di `docs/ujian.md`. `UJIAN_SIAP` di `assets/js/config.js` sudah `true`; ubah ke `false` untuk mengunci tombol beli.
- [x] Kode promo (tab `Promos`, hanya paket `member`): persen atau rupiah, satu kali per akun, pembeli selalu membayar minimal `KONFIG.MIN_BAYAR` (potongan yang lebih besar dipangkas, bukan ditolak). Potongan dihitung ulang di server di dalam kunci saat checkout.
- [x] Admin bisa menghapus data tamu kuis gratis yang lama (`adminHapusTamu`, lewat `tabel_().saring()`).
- [x] Bayar paket lewat QRIS pemilik, sebagai jembatan sampai Midtrans Production disetujui.
- [x] KKM per hasil, dan kelola semua data dari admin: paket, soal, promo, transaksi, nilai, member. Tesnya di `tests/kelola.test.js`.
- [x] QRIS bernominal: total pesanan (setelah promo dan kode unik) sudah tertanam di QR. Terbukti dengan pembayaran asli 27 Desember 2026.
- [x] ACC otomatis pesanan QRIS dari notifikasi HP pemilik (`kabarHp_`, tab `Kabar`). Notifikasi DANA Bisnis berjudul "Pembayaran Masuk" dan berisi "Rp1.406 diterima di NAMA USAHA". Bentuk itu sudah dikenali dan ada tesnya, dan HP pemilik sudah tersambung per 28 Desember 2026, tetapi pelunasan otomatis dengan pembayaran asli belum terbukti. Tiga pembayaran asli lewat QRIS bernominal sudah lunas (disetujui manual). Sebab kiriman ditolak tampil di tab Pembayaran (`kabarGagal_`).
- [x] Import soal dari Word dan `.txt`, termasuk gambar (`assets/js/baca-word.js`).
- [x] Grup soal, kocok per paket (`kocok` di `Packages`: `TWK TIU TKP OPSI`), dan salin soal ke kuis lain. Tesnya di `tests/kelola.test.js`.
- [x] Riwayat pembelian di dashboard member (`riwayatBeli_`), termasuk melanjutkan pembayaran yang belum selesai.
- [x] Kontak admin (WhatsApp dan TikTok) untuk pembayaran yang belum terverifikasi: `kontak_`, diisi Andre di tab Pembayaran, dikirim ke member yang sudah masuk dan saat formulir lupa kata sandi dibuka (`kontakAdmin`). Jangan menulis nomornya di repo atau di halaman.
- [x] Profil: member mengubah data, kata sandi, dan menghapus akunnya sendiri (`simpanProfil_`, `gantiSandi_`, `hapusAkun_`). Admin mengganti username dan password lewat tombol Akun admin (`adminSimpanProfil_`, tetap di Script Properties). Kata sandi yang salah memakai kode `SANDI`, bukan `LOGIN`, supaya sesinya tidak berakhir.
- [x] Lupa kata sandi: peserta chat admin langsung dari formulirnya, yang sekaligus mencatat permintaan (`ajukanReset_`, tab `Reset`), admin membuat link sekali pakai di tab Member (`adminLinkReset_`), peserta membuat kata sandinya sendiri (`resetSandi_`).
- [x] Admin menghapus data ujian yang selesai secara massal di tab Nilai peserta (`adminHapusUjian_`): per kuis, member atau tamu, dan umur. Transaksi kuis gratis harus ikut terhapus bersama sesinya, karena transaksi tanpa sesi membuka ujian baru.
- [ ] Tes bayar sungguhan di Sandbox. Server Key sudah terbukti (tagihan bisa dibuat). Belum pernah dibuktikan: kecocokan `MIDTRANS_SIGNATURE_KEY` dengan webhook asli.
- [ ] Midtrans Production: akun sedang ditinjau per 27 Desember 2026. Notification URL Production sudah diisi. Sisanya: buat Server Key, isi Script Properties, ganti `SNAP_JS` dan Client Key di `config.js`, lalu pilih Midtrans di tab Pembayaran.

## Aturan yang tidak boleh dilanggar

1. Jangan menaruh Server Key, Signature Secret Key, password admin, atau bank soal di repo. Rahasia hanya di Script Properties. Client Key dan alamat Web App boleh publik.
2. Harga selalu dibaca dari sheet `Packages`. Frontend hanya mengirim `package_id`. Pengecualian: nominal pesanan `manual` diisi admin, karena itu catatan uang yang sudah diterima.
3. `muatUjian` tidak boleh mengirim poin, kunci, atau pembahasan. Skor dihitung di server.
4. Status lunas hanya dari webhook atau cek ke Midtrans, tidak pernah dari callback browser. Pengecualian: kuis tamu langsung `paid` karena tidak ada tagihan, pesanan `metode` = `qris` lunas hanya lewat `adminPutuskanQris` dengan token admin atau `kabarHp_` dengan `KUNCI_HP` yang benar dan nominal yang cocok dengan tepat satu pesanan, dan pesanan `metode` = `manual` langsung lunas lewat `adminPesananManual` dengan token admin karena uangnya sudah diterima. Status transaksi Midtrans tidak pernah bisa diubah dari admin. Tombol "Saya sudah bayar" (`konfirmasiQris`) hanya menandai untuk diperiksa. QRIS bayar ikhlas di layar hasil tidak dicek dan tidak pernah membuka akses.
5. Tulis sheet hanya lewat `tabel_()`, dan `ubah()`/`hapus()` hanya di dalam `denganKunci_()`. Jangan memanggil `UrlFetchApp` di dalam kunci.
6. Tamu tidak pernah lewat Midtrans, dan kuota tidak pernah terpakai di kuis `guest`. Kuis `guest` lama yang harganya bukan 0 ditolak `checkoutGuest` sampai admin menyimpannya dengan harga 0, jangan digratiskan otomatis.
7. Total dan status lulus hanya ditentukan `kolomNilai_` di server, dari KKM yang tercatat di hasilnya (`kkm_*` di `Results`). Hasil lama tanpa kolom itu memakai passing paketnya.
8. Hash password tidak pernah dikirim ke browser, juga tidak ke admin.
9. Teks dari data ditampilkan lewat `el()` / `textContent`, jangan `innerHTML`.

## Hal yang mudah salah

- Signature webhook memakai **Signature Secret Key**, bukan Server Key (Midtrans memisahkannya sejak 28 Oktober 2026).
- Balasan webhook memakai `HtmlService`. `ContentService` membalas 302, yang oleh Midtrans dianggap gagal.
- Fetch ke Apps Script harus `Content-Type: text/plain`. Header lain memicu preflight yang tidak bisa dijawab.
- Mengubah `Code.gs` di repo **tidak** mengubah backend. Andre harus menempelnya ke Apps Script, lalu Deploy > Manage deployments > Edit > New version supaya URL tetap. Beri tahu dia setiap kali ini perlu.
- File di `assets/` dipanggil dengan `?v=N`. Naikkan N di keempat HTML dan di `ikon()` (`api.js`) setiap kali JS, CSS, atau SVG berubah. Tanpa itu, HTML baru bisa memakai JS lama dari cache dan halaman tampil kosong.
- Cabang `guest` di `terapkanStatus_` dan `pantau()` (`index.js`) dipertahankan untuk order kuis tamu berbayar dari versi lama. `mulaiUjianMember_` juga mencari sesi berjalan sebelum memeriksa tipe, demi sesi lama.
- Tautan internal ditulis `./`, `ujian`, dan `admin`, tanpa `.html`. `api.js` merapikan alamat lama berakhiran `.html` dan tetap membawa token setelah `#`.
- Komentar di dalam SVG tidak boleh memuat dua tanda hubung berurutan. Berkasnya jadi tidak sah dan semua ikon hilang tanpa pesan error.
- `ujian.js` menambah satu entri riwayat browser supaya tombol kembali Android bertanya dulu. Jawaban selalu ditulis ke localStorage saat dipilih, jangan menundanya.
- Nominal unik QRIS (`nominalUnik_`) ditambahkan ke harga, kecuali kalau totalnya melewati Rp100.000: di sana dikurangi, supaya tetap di batas bebas biaya QRIS.
- Paket yang dihapus admin tetap ada sebagai baris berstatus `dihapus`: namanya masih dibaca nilai dan transaksi lama, dan tagihan yang dibayar belakangan tetap menambah kuota. Cari paket lewat `paketAda_()`, bukan `cari()` langsung, kecuali memang perlu yang sudah dihapus.
- Sesi berstatus `selesai` tanpa baris di `Results` berarti nilainya dihapus admin. Jangan dinilai ulang.
- `adminTransaksi`, `adminHasil`, dan `adminMember` hanya mengirim data terbaru (500 atau 1000). Parameter `cari` menjangkau semuanya; `buatDaftar` di `admin.js` mengirimnya otomatis.
- `adminPesananManual` memakai `ref` per formulir supaya kirim ulang tidak menambah kuota dua kali.
- `KUNCI_HP` dibuat dari tab Pembayaran, disimpan di Script Properties, dan hanya dikirim ke browser sekali. Kiriman HP berupa teks biasa berawalan `KABAR-HP`, bukan JSON, karena isi notifikasi bisa memuat tanda kutip. Notifikasi yang meragukan hanya dicatat, jangan dilonggarkan: pengirim uang bisa menulis nominal palsu di catatan transfernya.
- QRIS bernominal: browser admin membaca isi QR dari gambarnya (`bacaQr`, jsQR), server menyimpannya sebagai `qris_paket_teks`, lalu `qrisBernominal_` menyisipkan `amount` pesanan dan menghitung ulang CRC. Merchant dan tujuan uang tidak boleh berubah. Kalau isi QR tidak terbaca atau pustakanya gagal dimuat, gambar QRIS biasa tetap dipakai dan pembeli mengetik nominalnya.
- `baca-word.js` mengubah Word menjadi teks format `[TWK]`/`[TIU]`/`[TKP]` lalu menyerahkannya ke `parser-aiken.js`. Aturan format cukup diubah di parser. `susunSoal` tidak memakai DOM supaya bisa diuji di Node; pembacaan `.docx` hanya bisa diuji di browser. Pangkat dan indeks harus menjadi karakter (x²), potongan gambar Word (`srcRect`) harus diterapkan karena gambar aslinya bisa memuat jawaban. Berkas soal milik Andre jangan masuk repo, contohnya dibuat khusus.
- Kocok: urutan dihitung dari token sesi (`bilangan_`), tidak disimpan, dan pengaturannya dicatat di `Sessions.kocok` saat ujian dimulai. Kalau pilihan dikocok, `opsi` tetap memakai huruf asli dan hanya urutan kuncinya yang berubah. Layar ujian memberi label menurut urutan, dan huruf asli yang dikirim sebagai jawaban. Pembahasan memakai huruf asli karena teksnya bisa menyebut huruf.
- `grup` hanya untuk admin, jangan dikirim di `muatUjian`: topik bisa menjadi petunjuk jawaban.
- Kuis yang tidak memuat ketiga bagian tampil di "Latihan khusus" di dashboard, bukan di petak nomor (`latihanKhusus`).
- Pesanan member yang tidak dibayar (`takDibayar_`) disembunyikan dari member dan admin setelah 24 jam, dan barisnya baru dihapus setelah 7 hari (`hapusTakDibayar_`). Jangan dipercepat: selama itu uang yang telat masuk masih dicocokkan, dan nominal uniknya tidak boleh dipakai pesanan lain.
- Bootstrap, font, jsQR, dan qrcode-generator disimpan di `assets/pustaka/`, jangan dikembalikan ke CDN: 28 Desember 2026 jsdelivr tidak bisa dibuka dari jaringan pemilik, dan QRIS bernominal diam-diam berubah menjadi QRIS biasa. Nama berkasnya memuat versi, jadi ganti namanya kalau versinya diganti. jsQR dan qrcode-generator dimuat saat dibutuhkan lewat `muatSkrip()`.
- Token admin memuat sidik jari username dan password (`subAdmin_`). Mengganti salah satunya, dari panel atau dari Script Properties, mengeluarkan semua sesi admin.
- Link reset hanya dikirim ke WhatsApp atau email yang tercatat di akun, jangan ke kontak yang diketik peminta. Jawaban `ajukanReset_` harus sama untuk email yang tidak terdaftar. Link mati sendiri setelah dipakai karena tokennya memuat `sidikSandi_`.
- Teks ke sheet diberi awalan apostrof oleh `sel_()` supaya tidak jadi rumus, tanggal, atau kehilangan nol.

## Perintah

```
node --test tests/*.test.js
node tests/server.js     # http://localhost:8080, Google dan Midtrans tiruan
```

Server lokal: admin `admin` / `admin-lokal-uji`. Membuka `/uji/lunas` menandai transaksi terakhir sebagai lunas. Jalankan tes sebelum commit, dan coba alurnya di browser untuk perubahan tampilan.

## Gaya

- Kode dan komentar dalam Bahasa Indonesia, mengikuti nama yang sudah ada.
- Teks untuk peserta: bahasa Indonesia baku, sopan, dan hangat, dengan sapaan "Anda". `tests/halaman.test.js` menolak "kamu".
- Utamakan layar Android 360x800: target sentuh minimal 48px, isian minimal 16px, tanpa geser samping. Jangan memakai service worker.
- Ikon hanya dari `assets/img/ikon.svg` lewat `ikon('nama')`: kotak 24, garis 2, ujung bulat. Ikon selalu ditemani tulisan.
- Tampilan: font Atkinson Hyperlegible, biru `#1d4e9e`, variabel warna di `assets/css/style.css`. Hijau = sudah dijawab, kuning = ragu-ragu, putih = belum.
- Petak nomor adalah ciri tampilan peserta: daftar soal di ujian, petak pilihan tryout di dashboard, dan peta 110 soal di halaman depan. Paket dan kuis tampil sebagai tiket (`tiket()`), nilai sebagai batang bergaris KKM (`grafikNilai()` di `api.js`). Jangan kembali ke daftar tombol panjang atau tabel angka.
- Logo: `assets/img/logo.svg`, layar komputer dengan pilihan jawaban terisi. Jangan memakai atau meniru logo BKN, Garuda, KORPRI, kementerian, atau instansi lain. Situs ini tidak terafiliasi dengan instansi pemerintah.
