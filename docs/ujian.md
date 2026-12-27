# Spesifikasi ujian.html

Buat `ujian.html` dan `assets/js/ujian.js`. Pakai `config.js`, `api.js`, dan `style.css` yang sudah ada.

## Masuk

- Token ada di URL setelah tanda pagar: `ujian#<48 karakter hex>`.
- `API.panggil('muatUjian', { access_token })` mengembalikan salah satu:
  - `{ selesai: false, nama, nama_paket, waktu_batas, waktu_server, soal: [{ question_id, kategori, pertanyaan, gambar_url, ada_gambar, opsi: {A..E} }] }`
  - `{ selesai: true, hasil }`, langsung tampilkan hasil
- Timer tamu mulai saat `muatUjian` pertama kali dipanggil. Jadi sebelum memanggilnya, tampilkan halaman petunjuk dengan tombol "Mulai ujian". Kalau sudah ada jawaban tersimpan untuk token itu, langsung lanjutkan.
- Timer member sudah berjalan sejak dashboard, jadi member melewati petunjuk. `index.js` menandainya dengan `Simpan.tulis('ujian.<token>', { member: true })`.

## Layar

- Header: logo, nama peserta, kategori aktif, timer mundur. Selalu menempel di atas. Di desktop ditambah batas waktu, jumlah soal, sudah dijawab, dan belum dijawab.
- Tampilan meniru tata letak CAT (tanpa logo atau nama instansi): latar abu-abu, panel soal berkepala "Soal nomor N" dengan label kategori, pilihan berupa baris bergaris, tombol di kaki panel.
- Satu soal per layar, tombol Sebelumnya, Ragu-ragu (kuning), dan tombol lanjut. Tulisan tombol lanjut mengikuti CAT: "Lewatkan soal ini" kalau belum dijawab, "Simpan dan lanjutkan" kalau sudah, "Selesai ujian" di soal terakhir. Di HP ketiganya menempel di bawah layar.
- Panel "Nomor soal": tombol ukuran tulisan A− dan A+ (5 tingkat, disimpan di `Simpan` kunci `ukuranSoal`, berlaku untuk semua ujian), jumlah terjawab, petak nomor bersambung tanpa dipisah kategori (10 kolom di desktop dengan mouse, 5 kolom di layar sentuh lebar), keterangan warna, tombol Selesai ujian (hijau).
- Opsi bisa diketuk di seluruh barisnya.
- Navigasi nomor: hijau sudah dijawab, kuning ragu-ragu, putih belum. Beri pembeda selain warna (misalnya label untuk pembaca layar). Di HP, navigasi dibuka sebagai panel dari bawah lewat tombol "Daftar soal".
- Tombol kembali Android menutup panel atau dialog yang terbuka. Kalau tidak ada yang terbuka, muncul pertanyaan sebelum keluar. Chrome Android melewati pertanyaan itu kalau layar belum disentuh sejak kembali terakhir ditekan, jadi jangan mengandalkannya untuk menyimpan jawaban.
- `gambar_url` hanya ditampilkan kalau diawali `https://`.
- `ada_gambar: true` berarti gambar disimpan di Google Drive. Ambil per soal dengan `API.panggil('gambarSoal', { access_token, question_id })`, yang mengembalikan `{ gambar }` berupa data URL. Hanya berlaku selama ujian berjalan dan hanya untuk soal di paket sesi itu.
- Urutan `soal` dan urutan kunci di `opsi` bisa dikocok per sesi. Tampilkan pilihan menurut urutan kuncinya dengan label A sampai E dari atas ke bawah, tetapi kirim kunci aslinya sebagai jawaban.
- Soal figural: teks opsi kosong, tampilkan "Gambar A" sampai "Gambar E".

## Timer dan simpan otomatis

- Hitung sisa waktu dengan `waktu_batas - (Date.now() + selisih)`, selisih = `waktu_server - Date.now()` saat data diterima. Jam laptop peserta bisa salah.
- Jawaban dan tanda ragu disimpan ke localStorage setiap berubah, dengan kunci per token (`Simpan.tulis`).
- Waktu habis: kirim otomatis. Server masih menerima 15 menit setelah batas; sesudah itu (kode `WAKTU`) berhenti mencoba dan jawaban tetap disimpan.
- Dibuka setelah waktu habis di browser tanpa jawaban: jangan kirim otomatis, karena jawabannya mungkin ada di perangkat lain.

## Selesai

- Konfirmasi dulu, sebutkan jumlah soal yang kosong dan ragu-ragu.
- `API.panggil('selesaiUjian', { access_token, jawaban: { [question_id]: 'A' } })` mengembalikan `hasil`: `nama, nama_paket, skor_twk, skor_tiu, skor_tkp, total_skor, status_lulus, waktu_selesai, kkm_twk, kkm_tiu, kkm_tkp, soal` (`soal` = jumlah soal tiap bagian, untuk menghitung nilai tertinggi). Server lama belum mengirim `kkm_*`, jadi tampilan harus tetap jalan tanpanya.
- Kalau gagal karena jaringan atau kode `SIBUK`, jawaban tidak boleh hilang: tampilkan pesan dan coba lagi otomatis. Kirim ulang aman, server tidak menilai dua kali.
- Kuis gratis (tipe `guest`): layar hasil menampilkan QRIS yang diatur di panel admin (`API.panggil('qris')` mengembalikan `gambar` dan `unduh`). Kalau belum dipasang, bagian itu tersembunyi.
- Setelah berhasil: hapus simpanan jawaban, hapus `Simpan.hapus('siap')` kalau tokennya sama, tampilkan nilai, KKM, dan tercapai atau belum untuk TWK, TIU, dan TKP (`kartuHasil` di `api.js`), lalu total dan Lulus / Tidak Lulus.

## Selesai dikerjakan kalau

- Refresh di tengah ujian tidak menghilangkan jawaban dan tidak mengulang timer.
- Alur penuh lolos di `node tests/server.js`: buka kuis gratis atau pakai kuota, kerjakan, kirim, skor tampil.
- Tidak ada geser samping di layar 360px.
- `UJIAN_SIAP` diubah ke `true`.
