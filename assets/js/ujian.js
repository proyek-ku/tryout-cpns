const $ = id => document.getElementById(id);
const token = location.hash.slice(1);
const KUNCI = 'ujian.' + token;
const BATAS_TUNGGU = 60000; // permintaan yang menggantung dianggap gagal jaringan
const JEDA_ULANG = [3, 5, 10, 15]; // detik

// Simpanan per token: { member, jawaban: { [question_id]: 'A' }, ragu: { [question_id]: true }, posisi, kirim, selesai }
// Simpanan yang sudah ada berarti ujian pernah dibuka di browser ini, atau dibuka member dari dashboard.
let simpanan = Simpan.baca(KUNCI);
let data = null, selisih = 0, detak = null, mengirim = false, peringatan = Infinity;

const jawaban = () => simpanan?.jawaban || {};
const ragu = () => simpanan?.ragu || {};
function ubah(baru) {
  simpanan = { ...simpanan, ...baru };
  Simpan.tulis(KUNCI, simpanan);
}

// ---------- layar ----------
function layar(id) {
  for (const l of ['layarPetunjuk', 'layarPesan', 'layarSoal']) $(l).hidden = l !== id;
  $('kepalaUjian').hidden = id !== 'layarSoal';
  $('kepalaSitus').hidden = id === 'layarSoal';
}
function pesan(judul, isi, ...aksi) {
  const baru = $('layarPesan').hidden || $('judulPesan').textContent !== judul;
  $('judulPesan').textContent = judul;
  $('isiPesan').replaceChildren(...[].concat(isi).map(x => typeof x === 'string' ? el('p', {}, x) : x));
  $('aksiPesan').replaceChildren(...aksi);
  layar('layarPesan');
  if (baru) { $('judulPesan').focus(); scrollTo(0, 0); }
}
const tombol = (teks, onclick, gaya = 'btn-utama') => el('button', { type: 'button', class: 'btn ' + gaya, onclick }, teks);
const tautan = (teks, href, gaya = 'btn-utama') => el('a', { class: 'btn ' + gaya, href }, teks);
const keDepan = () => tautan('Ke halaman depan', './', 'btn-garis');

// ---------- memuat ----------
function panggil(action, isi) {
  let jam;
  const lewat = new Promise((_, tolak) => {
    jam = setTimeout(() => tolak(Object.assign(new Error('Server terlalu lama menjawab.'), { kode: 'JARINGAN' })), BATAS_TUNGGU);
  });
  return Promise.race([API.panggil(action, { access_token: token, ...isi }), lewat]).finally(() => clearTimeout(jam));
}

async function muat() {
  pesan('Menyiapkan soal', 'Tunggu sebentar...');
  let r;
  try {
    r = await panggil('muatUjian');
  } catch (e) {
    if (e.kode === 'TOKEN') return linkSalah();
    return pesan('Soal belum bisa dibuka', e.message, tombol('Coba lagi', muat), keDepan());
  }
  if (r.selesai) return tampilHasil(r.hasil);
  if (!r.soal.length) return pesan('Soal belum tersedia', 'Paket ini belum berisi soal. Hubungi admin.', keDepan());
  selisih = r.waktu_server - Date.now();
  data = r;
  // Perangkat tanpa jawaban tidak boleh otomatis mengirim lembar kosong: jawabannya mungkin ada di perangkat lain.
  if (sisa() <= 0 && !Object.keys(jawaban()).length) return waktuLewatTanpaJawaban();
  ubah({});
  $('namaPeserta').textContent = r.nama;
  gambarNomor();
  layar('layarSoal');
  tampilSoal(simpanan.posisi || 0);
  detak = setInterval(hitungMundur, 500);
  hitungMundur();
}
function linkSalah() {
  pesan('Link ujian tidak valid', 'Periksa lagi link yang kamu terima. Kalau baru membayar, buka ujian dari halaman depan.', keDepan());
}
function waktuLewatTanpaJawaban() {
  pesan('Waktu ujian sudah habis', 'Tidak ada jawaban tersimpan di browser ini. Kalau kamu mengerjakan di perangkat atau browser lain, buka link ini di sana supaya jawabanmu terkirim.',
    tombol('Kirim tanpa jawaban', kirim, 'btn-garis'), keDepan());
}

// ---------- timer ----------
const sisa = () => data.waktu_batas - (Date.now() + selisih);
function hitungMundur() {
  const detik = Math.max(0, Math.ceil(sisa() / 1000));
  $('timer').textContent = [detik / 3600, detik / 60 % 60, detik % 60].map(n => String(Math.floor(n)).padStart(2, '0')).join(':');
  $('timer').classList.toggle('mepet', detik <= 300);
  const batas = [1, 5, 10].find(m => detik <= m * 60);
  if (batas < peringatan && detik) { peringatan = batas; $('kabarWaktu').textContent = `Sisa waktu kurang dari ${batas} menit.`; }
  if (!detik) kirim();
}

// ---------- soal ----------
function tampilSoal(i) {
  i = Math.min(Math.max(i, 0), data.soal.length - 1);
  const q = data.soal[i];
  ubah({ posisi: i });
  $('kategoriAktif').textContent = `${q.kategori}, ${data.nama_paket}`;
  $('judulSoal').textContent = `Soal ${i + 1} dari ${data.soal.length}`;
  $('teksSoal').textContent = q.pertanyaan;
  $('gambarSoal').replaceChildren(...(/^https:\/\//i.test(q.gambar_url) ? [gambar(q.gambar_url)] : []));
  $('opsiSoal').replaceChildren(...Object.entries(q.opsi).map(([h, teks]) =>
    el('label', { class: 'pilihan' },
      el('input', { type: 'radio', class: 'visually-hidden', name: 'opsi', value: h, checked: jawaban()[q.question_id] === h, onchange: () => pilih(q, h) }),
      el('span', { class: 'bulat' }, h), el('span', { class: 'teks' }, teks))));
  $('btnSebelum').disabled = i === 0;
  $('btnLanjut').textContent = i === data.soal.length - 1 ? 'Simpan dan selesai' : 'Simpan dan lanjutkan';
  segarkan();
}
function gambar(url) {
  const g = el('img', { src: url, alt: 'Gambar soal' });
  g.onerror = () => g.replaceWith(el('p', { class: 'salah mb-3' }, 'Gambar gagal dimuat. ', tombol('Muat ulang gambar', () => $('gambarSoal').replaceChildren(gambar(url)), 'btn-garis')));
  return g;
}
function pilih(q, h) {
  ubah({ jawaban: { ...jawaban(), [q.question_id]: h } });
  segarkan();
}
function pindah(i) {
  tampilSoal(i);
  bukaNav(false);
  $('judulSoal').focus({ preventScroll: true });
  scrollTo(0, 0);
}

// ---------- navigasi nomor ----------
function gambarNomor() {
  const grup = {};
  data.soal.forEach((q, i) => (grup[q.kategori] ||= []).push(el('button', { type: 'button', class: 'nomor', 'data-i': i, onclick: () => pindah(i) }, i + 1)));
  $('nomorSoal').replaceChildren(...Object.entries(grup).flatMap(([k, isi]) => [el('h2', { class: 'nav-kategori' }, k), el('div', { class: 'nomor-petak' }, ...isi)]));
}
function hitung() {
  const n = { kosong: 0, ragu: 0, hijau: 0, kuning: 0, putih: 0 };
  for (const { question_id: id } of data.soal) {
    if (!jawaban()[id]) n.kosong++;
    if (ragu()[id]) n.ragu++;
    n[ragu()[id] ? 'kuning' : jawaban()[id] ? 'hijau' : 'putih']++;
  }
  return n;
}
/** Menyamakan pilihan, tombol ragu, dan warna nomor dengan simpanan, tanpa menggambar ulang supaya fokus tidak hilang. */
function segarkan() {
  const aktif = data.soal[simpanan.posisi].question_id;
  for (const p of $('opsiSoal').children) {
    const radio = p.querySelector('input');
    radio.checked = jawaban()[aktif] === radio.value;
    p.classList.toggle('dipilih', radio.checked);
  }
  $('btnRagu').setAttribute('aria-pressed', String(Boolean(ragu()[aktif])));
  for (const b of $('nomorSoal').querySelectorAll('.nomor')) {
    const i = Number(b.dataset.i), id = data.soal[i].question_id, isi = Boolean(jawaban()[id]), r = Boolean(ragu()[id]);
    b.classList.toggle('kuning', r);
    b.classList.toggle('hijau', isi && !r);
    b.setAttribute('aria-label', `Soal ${i + 1}, ${isi ? 'sudah dijawab' : 'belum dijawab'}${r ? ', ragu-ragu' : ''}`);
    if (i === simpanan.posisi) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  }
  const n = hitung();
  $('keterangan').replaceChildren(...[['hijau', 'Sudah dijawab', n.hijau], ['kuning', 'Ragu-ragu', n.kuning], ['', 'Belum dijawab', n.putih]]
    .map(([warna, teks, jumlah]) => el('li', {}, el('span', { class: 'nomor contoh ' + warna, 'aria-hidden': 'true' }), `${teks}: ${jumlah}`)));
  $('btnNav').textContent = `Daftar soal (${data.soal.length - n.kosong} dari ${data.soal.length} dijawab)`;
}
function bukaNav(buka) {
  $('isiNav').classList.toggle('buka', buka);
  $('btnNav').setAttribute('aria-expanded', String(buka));
}

// ---------- kirim ----------
const modalSelesai = () => bootstrap.Modal.getOrCreateInstance($('modalSelesai'));
function konfirmasi() {
  const n = hitung();
  $('isiSelesai').textContent = n.kosong || n.ragu
    ? `Masih ada ${n.kosong} soal kosong dan ${n.ragu} soal ragu-ragu.`
    : `Semua ${data.soal.length} soal sudah dijawab dan tidak ada yang ragu-ragu.`;
  modalSelesai().show();
}
/** Mengirim sampai server memberi jawaban pasti. Kirim ulang aman: server tidak menilai dua kali. */
async function kirim() {
  if (mengirim) return;
  mengirim = true;
  clearInterval(detak);
  modalSelesai().hide();
  ubah({ kirim: true }); // refresh di tahap ini melanjutkan pengiriman, bukan membuka soal lagi
  for (let ke = 0; ; ke++) {
    pesan('Mengirim jawaban', 'Jangan tutup halaman ini sampai skor muncul.');
    try {
      return tampilHasil((await panggil('selesaiUjian', { jawaban: jawaban() })));
    } catch (e) {
      if (e.kode === 'WAKTU') {
        return pesan('Jawaban tidak bisa dinilai lagi', ['Batas pengiriman, 15 menit setelah waktu ujian habis, sudah lewat.', 'Jawabanmu masih tersimpan di browser ini. Hubungi admin dan jangan hapus data browser.'], keDepan());
      }
      if (!['JARINGAN', 'SIBUK', 'SERVER'].includes(e.kode)) return pesan('Jawaban belum terkirim', [e.message, 'Jawabanmu masih tersimpan di browser ini.'], keDepan());
      await tungguUlang(e.message, JEDA_ULANG[Math.min(ke, JEDA_ULANG.length - 1)]);
    }
  }
}
/** Selesai saat jeda habis, tombol ditekan, atau internet tersambung lagi. */
function tungguUlang(sebab, detik) {
  return new Promise(ok => {
    const lanjut = () => { clearTimeout(jam); removeEventListener('online', lanjut); ok(); };
    const jam = setTimeout(lanjut, detik * 1000);
    addEventListener('online', lanjut);
    pesan('Jawaban belum terkirim', [sebab, `Jawabanmu aman di browser ini. Dicoba lagi otomatis dalam ${detik} detik.`], tombol('Coba sekarang', lanjut));
  });
}

// ---------- hasil ----------
function tampilHasil(h) {
  clearInterval(detak);
  mengirim = true;
  const member = Boolean(simpanan?.member);
  const siap = Simpan.baca('siap'), punyaIni = siap?.access_token === token;
  const ikhlas = Boolean(simpanan?.ikhlas || (punyaIni && siap.ikhlas));
  // Jawaban dihapus. Penanda ini membuat refresh langsung menampilkan hasil, bukan petunjuk.
  simpanan = { member, ikhlas, selesai: true };
  Simpan.tulis(KUNCI, simpanan);
  if (punyaIni) Simpan.hapus('siap');

  const barisSkor = (nama, nilai, kelas) => el('tr', { class: kelas }, el('th', { scope: 'row' }, nama), el('td', {}, nilai));
  pesan('Hasil ujian', [
    el('p', {}, `${h.nama}, ${h.nama_paket}. Selesai ${tanggal(h.waktu_selesai)}.`),
    el('p', { id: 'statusLulus', class: 'status-lulus ' + (h.status_lulus === 'Lulus' ? 'lulus' : 'gagal') }, h.status_lulus),
    el('table', { class: 'table hasil-skor' }, el('caption', { class: 'visually-hidden' }, 'Skor per kategori'), el('tbody', {},
      barisSkor('TWK', h.skor_twk), barisSkor('TIU', h.skor_tiu), barisSkor('TKP', h.skor_tkp), barisSkor('Total', h.total_skor, 'total'))),
    member ? 'Pembahasan setiap soal ada di riwayat skor pada dashboard kamu.'
      : 'Simpan link ujian ini kalau mau melihat skormu lagi. Member bisa membaca pembahasan setiap soal dan melihat riwayat skor.',
    ...(ikhlas ? [dukungan()] : [])
  ], ...(member ? [tautan('Buka dashboard', './')] : [tautan('Lihat paket member', './#paket'), tombol('Salin link ujian', salinLink, 'btn-garis')]));
}
/** Dukungan sukarela lewat QRIS pemilik. Tidak dicek sistem dan tidak memengaruhi akses. Tersembunyi kalau QRIS belum dipasang admin. */
function dukungan() {
  const kotak = el('section', { class: 'dukungan', hidden: true, 'aria-labelledby': 'judulDukungan' });
  API.panggil('qris').then(({ gambar, unduh }) => {
    if (!gambar) return;
    kotak.append(
      el('h2', { id: 'judulDukungan', class: 'h4' }, 'Bayar seikhlasnya'),
      el('p', {}, 'Kuis ini gratis. Kalau terasa bermanfaat, dukunganmu dipakai untuk membuat soal baru. Berapa pun boleh, tidak membayar juga tidak apa-apa.'),
      el('img', { class: 'gambar-qris', src: gambar, alt: 'Kode QRIS untuk dukungan', referrerpolicy: 'no-referrer' }),
      el('p', {}, 'Buka lewat HP? Unduh gambarnya, lalu pilih dari galeri di aplikasi bank atau e-wallet kamu.'),
      el('a', { class: 'btn btn-garis', href: unduh, download: 'qris-tryout-cpns.jpg' }, 'Unduh QRIS'));
    kotak.hidden = false;
  }).catch(() => { /* skor tetap tampil tanpa bagian dukungan */ });
  return kotak;
}
async function salinLink(e) {
  const t = e.currentTarget;
  try { await navigator.clipboard.writeText(location.href); t.textContent = 'Tersalin'; } catch { t.replaceWith(el('p', { class: 'link-ujian' }, location.href)); }
}

// ---------- mulai ----------
$('btnMulaiUjian').onclick = muat;
$('btnSebelum').onclick = () => pindah(simpanan.posisi - 1);
$('btnLanjut').onclick = () => simpanan.posisi === data.soal.length - 1 ? konfirmasi() : pindah(simpanan.posisi + 1);
$('btnRagu').onclick = () => {
  const id = data.soal[simpanan.posisi].question_id;
  ubah({ ragu: { ...ragu(), [id]: !ragu()[id] } });
  segarkan();
};
$('btnNav').onclick = () => bukaNav(!$('isiNav').classList.contains('buka'));
$('btnSelesai').onclick = konfirmasi;
$('btnKirim').onclick = kirim;
addEventListener('hashchange', () => location.reload());
// Ujian yang sama terbuka di dua tab: ikuti perubahan terakhir supaya jawaban tidak saling menimpa.
addEventListener('storage', e => {
  if (e.key !== 'tryout.' + KUNCI || !e.newValue || !data || mengirim) return;
  const baru = JSON.parse(e.newValue);
  if (baru.selesai || baru.kirim) return location.reload();
  simpanan = { ...baru, posisi: simpanan.posisi };
  segarkan();
});

if (!/^[a-f0-9]{48}$/.test(token)) linkSalah();
else if (simpanan?.kirim) kirim();
else if (simpanan) muat();
else layar('layarPetunjuk');
