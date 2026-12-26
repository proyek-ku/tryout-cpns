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
    jam = setTimeout(() => tolak(Object.assign(new Error('Server terlalu lama merespons.'), { kode: 'JARINGAN' })), BATAS_TUNGGU);
  });
  return Promise.race([API.panggil(action, { access_token: token, ...isi }), lewat]).finally(() => clearTimeout(jam));
}

async function muat() {
  pesan('Menyiapkan soal', 'Mohon tunggu sebentar...');
  let r;
  try {
    r = await panggil('muatUjian');
  } catch (e) {
    if (e.kode === 'TOKEN') return linkSalah();
    return pesan('Soal belum dapat dibuka', e.message, tombol('Coba lagi', muat), keDepan());
  }
  if (r.selesai) return tampilHasil(r.hasil);
  if (!r.soal.length) return pesan('Soal belum tersedia', 'Paket ini belum berisi soal. Silakan hubungi admin.', keDepan());
  selisih = r.waktu_server - Date.now();
  data = r;
  // Perangkat tanpa jawaban tidak boleh otomatis mengirim lembar kosong: jawabannya mungkin ada di perangkat lain.
  if (sisa() <= 0 && !Object.keys(jawaban()).length) return waktuLewatTanpaJawaban();
  ubah({});
  if (!history.state?.ujian) history.pushState({ ujian: true }, ''); // supaya tombol kembali bertanya dulu
  $('namaPeserta').textContent = r.nama;
  $('infoBatas').textContent = new Date(r.waktu_batas).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  $('infoJumlah').textContent = r.soal.length;
  gambarNomor();
  layar('layarSoal');
  tampilSoal(simpanan.posisi || 0);
  detak = setInterval(hitungMundur, 500);
  hitungMundur();
}
function linkSalah() {
  pesan('Tautan ujian tidak valid', 'Silakan periksa kembali tautan yang Anda terima. Jika Anda baru saja membayar, buka ujian dari halaman depan.', keDepan());
}
function waktuLewatTanpaJawaban() {
  pesan('Waktu ujian sudah habis', 'Tidak ada jawaban yang tersimpan di browser ini. Jika Anda mengerjakannya di perangkat atau browser lain, buka tautan ini di sana agar jawaban Anda terkirim.',
    tombol('Kirim tanpa jawaban', kirim, 'btn-garis'), keDepan());
}

// ---------- timer ----------
const sisa = () => data.waktu_batas - (Date.now() + selisih);
function hitungMundur() {
  const detik = Math.max(0, Math.ceil(sisa() / 1000));
  $('angkaTimer').textContent = [detik / 3600, detik / 60 % 60, detik % 60].map(n => String(Math.floor(n)).padStart(2, '0')).join(':');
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
  $('kategoriAktif').replaceChildren(ikon(q.kategori.toLowerCase()), `${q.kategori}, ${data.nama_paket}`);
  $('judulSoal').replaceChildren(`Soal nomor ${i + 1}`, el('span', { class: 'chip-kategori' }, q.kategori));
  $('teksSoal').textContent = q.pertanyaan;
  const alt = `Gambar soal ${i + 1}`;
  $('gambarSoal').replaceChildren(...(q.ada_gambar ? [gambarSoal(() => ambilGambar(q), alt)] : GAMBAR_SAH.test(q.gambar_url) ? [gambarSoal(q.gambar_url, alt)] : []));
  // Soal figural: pilihannya ada di gambar, jadi teks opsinya kosong.
  $('opsiSoal').replaceChildren(...Object.entries(q.opsi).map(([h, teks]) =>
    el('label', { class: 'pilihan' },
      el('input', { type: 'radio', class: 'visually-hidden', name: 'opsi', value: h, checked: jawaban()[q.question_id] === h, onchange: () => pilih(q, h) }),
      el('span', { class: 'bulat' }, h), el('span', { class: 'teks' }, teks || `Gambar ${h}`))));
  const lanjut = data.soal[i + 1];
  if (lanjut?.ada_gambar) ambilGambar(lanjut).catch(() => { /* dicoba lagi saat soalnya dibuka */ });
  $('btnSebelum').disabled = i === 0;
  segarkan();
}
/** Gambar Drive diambil sekali per soal dan disimpan di memori. Yang gagal boleh dicoba lagi. */
const simpananGambar = {};
function ambilGambar(q) {
  return simpananGambar[q.question_id] ||= panggil('gambarSoal', { question_id: q.question_id }).then(r => r.gambar)
    .catch(e => { delete simpananGambar[q.question_id]; throw e; });
}
function pilih(q, h) {
  ubah({ jawaban: { ...jawaban(), [q.question_id]: h } });
  segarkan();
}
function pindah(i) {
  tampilSoal(i);
  panel().hide();
  $('judulSoal').focus({ preventScroll: true });
  scrollTo(0, 0);
}

// ---------- navigasi nomor ----------
// Seperti CAT: nomor bersambung dalam satu petak, kategori hanya tampil di judul soal.
function gambarNomor() {
  $('nomorSoal').replaceChildren(...data.soal.map((q, i) => el('button', { type: 'button', class: 'nomor', 'data-i': i, onclick: () => pindah(i) }, i + 1)));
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
  // Istilah tombol mengikuti layar CAT. Jawaban sendiri sudah tersimpan sejak dipilih.
  $('btnLanjut').textContent = simpanan.posisi === data.soal.length - 1 ? 'Selesai ujian' : jawaban()[aktif] ? 'Simpan dan lanjutkan' : 'Lewatkan soal ini';
  for (const b of $('nomorSoal').querySelectorAll('.nomor')) {
    const i = Number(b.dataset.i), id = data.soal[i].question_id, isi = Boolean(jawaban()[id]), r = Boolean(ragu()[id]);
    b.classList.toggle('kuning', r);
    b.classList.toggle('hijau', isi && !r);
    b.setAttribute('aria-label', `Soal ${i + 1} ${data.soal[i].kategori}, ${isi ? 'sudah dijawab' : 'belum dijawab'}${r ? ', ragu-ragu' : ''}`);
    if (i === simpanan.posisi) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  }
  const n = hitung();
  $('keterangan').replaceChildren(...[['hijau', 'Sudah dijawab', n.hijau], ['kuning', 'Ragu-ragu', n.kuning], ['', 'Belum dijawab', n.putih]]
    .map(([warna, teks, jumlah]) => el('li', {}, el('span', { class: 'nomor contoh ' + warna, 'aria-hidden': 'true' }), `${teks}: ${jumlah}`)));
  const terjawab = data.soal.length - n.kosong;
  $('infoSudah').textContent = terjawab;
  $('infoBelum').textContent = n.kosong;
  $('progres').textContent = `Terjawab ${terjawab} dari ${data.soal.length} soal`;
  $('teksNav').textContent = `${terjawab}/${data.soal.length} dijawab`;
  $('btnNav').setAttribute('aria-label', `Nomor soal, ${terjawab} dari ${data.soal.length} sudah dijawab`);
}
const panel = () => bootstrap.Offcanvas.getOrCreateInstance($('panelNav'));

// ---------- kirim ----------
const modalSelesai = () => bootstrap.Modal.getOrCreateInstance($('modalSelesai'));
const modalKeluar = () => bootstrap.Modal.getOrCreateInstance($('modalKeluar'));
function konfirmasi() {
  const n = hitung();
  $('isiSelesai').textContent = n.kosong || n.ragu
    ? `Masih ada ${n.kosong} soal yang belum dijawab dan ${n.ragu} soal yang ditandai ragu-ragu.`
    : `Semua ${data.soal.length} soal sudah dijawab dan tidak ada yang ditandai ragu-ragu.`;
  modalSelesai().show();
}
/** Mengirim sampai server memberi jawaban pasti. Kirim ulang aman: server tidak menilai dua kali. */
async function kirim() {
  if (mengirim) return;
  mengirim = true;
  clearInterval(detak);
  modalSelesai().hide();
  modalKeluar().hide();
  panel().hide();
  ubah({ kirim: true }); // refresh di tahap ini melanjutkan pengiriman, bukan membuka soal lagi
  for (let ke = 0; ; ke++) {
    pesan('Mengirim jawaban', 'Mohon tidak menutup halaman ini sampai skor Anda tampil.');
    try {
      return tampilHasil((await panggil('selesaiUjian', { jawaban: jawaban() })));
    } catch (e) {
      if (e.kode === 'WAKTU') {
        return pesan('Jawaban tidak dapat dinilai lagi', ['Batas pengiriman, yaitu 15 menit setelah waktu ujian habis, sudah lewat.', 'Jawaban Anda masih tersimpan di browser ini. Silakan hubungi admin dan mohon tidak menghapus data browser.'], keDepan());
      }
      if (!['JARINGAN', 'SIBUK', 'SERVER'].includes(e.kode)) return pesan('Jawaban belum terkirim', [e.message, 'Jawaban Anda masih tersimpan di browser ini.'], keDepan());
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
    pesan('Jawaban belum terkirim', [sebab, `Jawaban Anda tersimpan aman di browser ini. Pengiriman dicoba kembali secara otomatis dalam ${detik} detik.`], tombol('Coba sekarang', lanjut));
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
    member ? 'Pembahasan setiap soal tersedia pada riwayat skor di dashboard Anda.'
      : 'Simpan tautan ujian ini jika Anda ingin melihat skor ini kembali. Member dapat membaca pembahasan setiap soal dan melihat riwayat skor.',
    ...(ikhlas ? [dukungan()] : [])
  ], ...(member ? [tautan('Buka dashboard', './')] : [tautan('Lihat paket member', './#paket'), tombol('Salin tautan ujian', salinLink, 'btn-garis')]));
}
/** Dukungan sukarela lewat QRIS pemilik. Tidak dicek sistem dan tidak memengaruhi akses. Tersembunyi kalau QRIS belum dipasang admin. */
function dukungan() {
  const kotak = el('section', { class: 'dukungan', hidden: true, 'aria-labelledby': 'judulDukungan' });
  API.panggil('qris').then(({ gambar, unduh }) => {
    if (!gambar) return;
    kotak.append(
      el('h2', { id: 'judulDukungan', class: 'h4' }, ikon('bayar'), 'Dukung kami seikhlasnya'),
      el('p', {}, 'Kuis ini gratis untuk semua orang. Jika bermanfaat, Anda dapat memberikan dukungan dengan nominal berapa pun melalui QRIS berikut. Dukungan ini bersifat sukarela dan tidak memengaruhi hasil Anda.'),
      el('img', { class: 'gambar-qris', src: gambar, alt: 'Kode QRIS untuk dukungan', referrerpolicy: 'no-referrer' }),
      el('p', {}, 'Jika Anda menggunakan ponsel, unduh gambar ini, lalu pilih dari galeri di aplikasi bank atau dompet digital Anda.'),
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
$('btnNav').onclick = () => panel().show();
// Ukuran tulisan soal berlaku untuk semua ujian di browser ini.
const UKURAN = 5;
let ukuran = Simpan.baca('ukuranSoal', 1);
function aturUkuran(beda) {
  const lama = Number.isInteger(ukuran) ? ukuran : 1; // simpanan rusak kembali ke ukuran biasa
  ukuran = Math.min(Math.max(lama + beda, 0), UKURAN - 1);
  Simpan.tulis('ukuranSoal', ukuran);
  $('badanSoal').dataset.ukuran = ukuran;
  $('btnKecil').disabled = ukuran === 0;
  $('btnBesar').disabled = ukuran === UKURAN - 1;
}
$('btnKecil').onclick = () => aturUkuran(-1);
$('btnBesar').onclick = () => aturUkuran(1);
aturUkuran(0);
// Panel ditutup dulu, baru dialog dibuka, supaya keduanya tidak berebut fokus.
$('btnSelesai').onclick = () => {
  if (!$('panelNav').classList.contains('show')) return konfirmasi();
  $('panelNav').addEventListener('hidden.bs.offcanvas', () => { if (!mengirim) konfirmasi(); }, { once: true });
  panel().hide();
};
$('panelNav').addEventListener('hidden.bs.offcanvas', () => { if (document.activeElement === document.body) $('btnNav').focus({ preventScroll: true }); });
$('btnKirim').onclick = kirim;
addEventListener('hashchange', () => location.reload());
/** Tombol kembali Android: menutup panel atau dialog yang terbuka, lalu bertanya sebelum keluar dari ujian. */
addEventListener('popstate', () => {
  if (location.hash.slice(1) !== token || history.state?.ujian) return;
  if (!data || mengirim) return history.back(); // tidak sedang mengerjakan, jadi langsung keluar
  history.pushState({ ujian: true }, '');
  const terbuka = document.querySelector('.modal.show');
  if ($('panelNav').classList.contains('show')) panel().hide();
  else if (terbuka) bootstrap.Modal.getInstance(terbuka).hide();
  else modalKeluar().show();
});
// Salinan halaman dari memori browser bisa berisi jawaban lama, yang akan menimpa jawaban terbaru.
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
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
