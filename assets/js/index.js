const $ = id => document.getElementById(id);
const modal = id => bootstrap.Modal.getOrCreateInstance($(id));
let paket = [], profil = null, modeDaftar = false, paketDipilih = null, setelahMasuk = null, putaran = 0;
let riwayatNilai = [], tryoutDipilih = null, dipilihSendiri = false; // riwayat dari server, dan package_id petak yang sedang dibuka
let promo = null; // { kode, harga: { package_id: harga setelah potongan } } dari server

// ---------- contoh soal di halaman depan ----------
const CONTOH = [
  ['A', 'Mengirim laporan tanpa bagian rekan tersebut', 2],
  ['B', 'Menanyakan kendalanya, lalu membantu supaya selesai tepat waktu', 5],
  ['C', 'Melaporkan rekan tersebut kepada atasan', 3],
  ['D', 'Menunggu karena bagian itu bukan tugas saya', 1],
  ['E', 'Mengingatkan rekan tersebut soal batas waktunya', 4]
];
function gambarContoh(pilih) {
  $('contohOpsi').replaceChildren(...CONTOH.map(([h, teks, poin]) =>
    el('button', { type: 'button', class: 'pilihan' + (h === pilih ? ' dipilih' : '') + (pilih && poin === 5 ? ' terbaik' : ''), 'aria-pressed': String(h === pilih), 'data-h': h, onclick: () => { gambarContoh(h); $('contohOpsi').querySelector(`[data-h=${h}]`).focus(); } },
      el('span', { class: 'bulat' }, h), el('span', {}, teks), pilih && el('span', { class: 'poin' }, poin + ' poin'))));
  if (!pilih) return;
  const poin = CONTOH.find(c => c[0] === pilih)[2];
  $('contohInfo').textContent = 'Sudah dijawab';
  $('contohHasil').textContent = poin === 5
    ? 'Anda memperoleh 5 poin, nilai tertinggi untuk soal ini.'
    : `Anda memperoleh ${poin} poin. Pada TKP semua pilihan bernilai, dan nilai tertinggi untuk soal ini ada pada pilihan B.`;
}

// ---------- peta 110 soal ----------
document.querySelectorAll('.peta-petak').forEach(w => {
  const { mulai, jumlah, cukup } = w.dataset;
  w.replaceChildren(...Array.from({ length: Number(jumlah) }, (_, i) => el('span', { class: i < Number(cukup) ? 'cukup' : '' }, Number(mulai) + i)));
});

// ---------- daftar paket ----------
// UJIAN_SIAP false menahan penjualan selama halaman ujian belum jadi.
const siap = p => p.jumlah_soal > 0 && window.KONFIG.UJIAN_SIAP !== false;

/** Baris berbentuk tiket: angka besar di potongan kiri, isi di tengah, harga dan tombol di kanan. */
function tiket({ angka, satuan, judul, ket, tanda, harga, tombol }) {
  return el('article', { class: 'tiket' + (tanda ? ' unggul' : '') },
    el('p', { class: 'tiket-angka' }, el('strong', {}, angka), el('span', {}, satuan)),
    el('div', { class: 'tiket-isi' }, el('h3', {}, judul), el('p', {}, ket), tanda && el('p', { class: 'tiket-tanda' }, tanda)),
    el('p', { class: 'harga' }, harga), tombol);
}
function isi(id, daftar, kosong) {
  $(id).replaceChildren(...(daftar.length ? daftar : [el('p', { class: 'kosong' }, kosong)]));
}
function gambarPaket() {
  const ujian = paket.filter(p => p.tipe === 'ujian' && siap(p)), adaSoal = ujian.length > 0;
  isi('daftarKuis', paket.filter(p => p.tipe === 'guest' && p.harga === 0).map(p => tiket({
    angka: siap(p) ? p.jumlah_soal : '-', satuan: 'soal', judul: p.nama_paket, ket: siap(p) ? `Waktu ${p.durasi_menit} menit` : 'Soal sedang kami siapkan', harga: 'Gratis',
    tombol: el('button', { type: 'button', class: 'btn btn-utama', disabled: !siap(p), onclick: () => bukaTamu(p) }, siap(p) ? 'Kerjakan' : 'Segera hadir')
  })), 'Saat ini belum ada kuis yang dibuka.');
  const isiUjian = p => `${p.jumlah_soal} soal dalam ${p.durasi_menit} menit`, penuh = ujian.filter(p => !latihanKhusus(p)), khusus = ujian.length - penuh.length;
  $('isiMember').textContent = !adaSoal ? '' : penuh.length > 1 && penuh.every(p => isiUjian(p) === isiUjian(penuh[0]))
    ? `Tersedia ${penuh.length} tryout dengan soal berbeda, masing-masing ${isiUjian(penuh[0])}.${khusus ? ` Kuota juga dapat digunakan untuk ${khusus} latihan khusus.` : ''}`
    : 'Tryout yang dapat Anda kerjakan: ' + ujian.map(p => `${p.nama_paket} (${isiUjian(p)})`).join('; ') + '.';
  $('formPromo').hidden = !adaSoal;
  const dijual = paket.filter(p => p.tipe === 'member').sort((a, b) => a.jumlah_kuota - b.jumlah_kuota);
  const bayarnya = p => hargaPromo(p) ?? p.harga, satuan = p => bayarnya(p) / p.jumlah_kuota;
  const termurah = Math.min(...dijual.map(satuan)), hemat = dijual.filter(p => satuan(p) === termurah);
  isi('daftarPaket', dijual.map(p => tiket({
    angka: p.jumlah_kuota + '×', satuan: 'tryout', judul: p.nama_paket,
    ket: p.jumlah_kuota > 1 ? `${rupiah(Math.round(satuan(p)))} per tryout` : 'Untuk mencoba satu tryout penuh',
    tanda: dijual.length > 1 && hemat.length === 1 && hemat[0] === p && 'Paling hemat per tryout',
    harga: hargaPromo(p) == null ? rupiah(p.harga) : el('span', {}, el('small', { class: 'harga-lama' }, el('span', { class: 'visually-hidden' }, 'Harga normal '), el('del', {}, rupiah(p.harga))), el('span', { class: 'visually-hidden' }, ', dengan promo '), rupiah(bayarnya(p))),
    tombol: el('button', { type: 'button', class: 'btn btn-utama', disabled: !adaSoal, onclick: e => beliMember(p, e.currentTarget) }, adaSoal ? 'Beli paket' : 'Segera hadir')
  })), 'Saat ini belum ada paket yang dibuka.');
  if (profil) gambarTryout();
}

// ---------- petak tryout ----------
const hasilTryout = p => riwayatNilai.filter(x => x.package_id ? x.package_id === p.package_id : x.nama_paket === p.nama_paket);
const STATUS_TRYOUT = { lulus: ['hijau', 'Lulus'], belum: ['biru', 'Belum lulus'], jalan: ['kuning', 'Sedang berjalan'], baru: ['', 'Belum dikerjakan'] };
function statusTryout(p) {
  if (berjalan(p)) return 'jalan';
  const h = hasilTryout(p);
  return !h.length ? 'baru' : h.some(x => x.status_lulus === 'Lulus') ? 'lulus' : 'belum';
}
const latihanKhusus = p => Boolean(p.soal) && ['TWK', 'TIU', 'TKP'].some(k => !p.soal[k]);
/** Seperti daftar nomor di layar ujian: satu petak satu tryout, rinciannya tampil di sebelahnya. */
function gambarTryout() {
  // Kuis lama yang sudah dimulai member tetap muncul sampai waktunya habis.
  const daftar = paket.filter(p => siap(p) && (p.tipe === 'ujian' || berjalan(p)));
  // Latihan khusus hanya berisi sebagian dari TWK, TIU, dan TKP. Tampil dengan namanya, terpisah dari petak nomor.
  const penuh = daftar.filter(p => !latihanKhusus(p)), latihan = daftar.filter(latihanKhusus);
  const nomor = penuh.map(p => (p.nama_paket.match(/(\d+)\s*$/) || [])[1]), pakaiNama = nomor.every(Boolean) && new Set(nomor).size === nomor.length;
  if (!dipilihSendiri || !daftar.some(p => p.package_id === tryoutDipilih)) {
    tryoutDipilih = (daftar.find(berjalan) || penuh.find(p => statusTryout(p) === 'baru') || daftar[0] || {}).package_id;
  }
  const petak = (wadah, isi, kelas, tulisan) => $(wadah).replaceChildren(...isi.map((p, i) => {
    const s = statusTryout(p), dipilih = p.package_id === tryoutDipilih;
    return el('button', { type: 'button', class: kelas + STATUS_TRYOUT[s][0], 'aria-pressed': String(dipilih), 'aria-label': `${p.nama_paket}, ${STATUS_TRYOUT[s][1]}`,
      onclick: () => { tryoutDipilih = p.package_id; dipilihSendiri = true; gambarTryout(); $(wadah).children[i].focus(); } }, tulisan(p, i));
  }));
  petak('petakTryout', penuh, 'nomor ', (p, i) => pakaiNama ? nomor[i] : i + 1);
  petak('petakLatihan', latihan, 'nomor ', p => p.nama_paket);
  $('kotakLatihan').hidden = !latihan.length;
  $('ketTryout').replaceChildren(...Object.values(STATUS_TRYOUT).map(([warna, teks]) => el('li', {}, el('span', { class: 'nomor contoh ' + warna, 'aria-hidden': 'true' }), teks)));
  $('ketTryout').hidden = !daftar.length;
  const p = daftar.find(x => x.package_id === tryoutDipilih);
  if (!p) return $('rincianTryout').replaceChildren(el('p', { class: 'kosong' }, 'Saat ini belum ada tryout yang dibuka.'));
  const h = hasilTryout(p), terbaik = h.reduce((a, x) => !a || x.total_skor > a.total_skor ? x : a, null), habis = profil.kuota_tryout < 1 && !berjalan(p);
  $('rincianTryout').replaceChildren(el('h3', {}, p.nama_paket),
    el('p', { class: 'rincian-ket' }, ikon('soal'), `${p.jumlah_soal} soal`, ikon('waktu'), `${p.durasi_menit} menit`),
    el('p', {}, berjalan(p) ? 'Ujian ini masih berjalan. Silakan lanjutkan sebelum waktunya habis.'
      : terbaik ? `Nilai terbaik Anda ${terbaik.total_skor}, ${terbaik.status_lulus.toLowerCase()}. Sudah dikerjakan ${h.length} kali.` : 'Belum pernah Anda kerjakan.'),
    habis ? el('a', { class: 'btn btn-utama', href: '#paket' }, 'Tambah kuota untuk memulai')
      : el('button', { type: 'button', class: 'btn btn-utama', onclick: () => bukaMulai(p) }, berjalan(p) ? 'Lanjutkan ujian' : h.length ? 'Kerjakan lagi' : 'Mulai tryout'));
}
const berjalan = p => Simpan.baca('berjalan', {})[p.package_id] > Date.now();
const hargaPromo = p => promo ? promo.harga[p.package_id] : undefined;

// ---------- kode promo ----------
// Harga di layar hanya tampilan. Server menghitung ulang potongannya saat checkout.
$('formPromo').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget;
  if (!$('promoKode').value.trim()) return pesanSalah(f, 'Silakan isi kode promo terlebih dahulu.');
  if (!profil) return bukaAkun(true, () => f.requestSubmit());
  jalankan(f, f.querySelector('[type=submit]'), 'Memeriksa...', async () => {
    pasangPromo(null);
    pasangPromo(await API.panggil('cekPromo', denganToken({ kode: $('promoKode').value })));
  });
};
function pasangPromo(p) {
  promo = p;
  $('promoInfo').hidden = !p;
  $('promoInfo').replaceChildren(...(p ? [`Kode ${p.kode} terpasang. Harga paket sudah dipotong. `,
    el('button', { type: 'button', class: 'btn btn-link p-0 align-baseline', onclick: () => { pasangPromo(null); $('promoKode').value = ''; } }, 'Lepas kode')] : []));
  gambarPaket();
}

async function muatPaket() {
  try {
    paket = await API.panggil('daftarPaket');
    gambarPaket();
  } catch (e) {
    for (const id of ['daftarKuis', 'daftarPaket']) $(id).replaceChildren(el('p', { class: 'kosong' }, e.message + ' ', el('button', { type: 'button', class: 'btn btn-link p-0', onclick: muatPaket }, 'Muat ulang')));
  }
}

// ---------- form ----------
function pesanSalah(wadah, teks) {
  const p = wadah.querySelector('.salah');
  p.textContent = teks || '';
  p.hidden = !teks;
}
/** Menjalankan aksi sambil mengunci tombol, dan menampilkan pesan error di wadahnya. */
async function jalankan(wadah, tombol, teksTunggu, aksi) {
  const semula = tombol.textContent;
  pesanSalah(wadah, '');
  tombol.disabled = true;
  tombol.textContent = teksTunggu;
  try {
    await aksi();
  } catch (e) {
    if (e.kode === 'LOGIN' && profil) { keluar(); bukaAkun(false); }
    pesanSalah(wadah, e.message);
  } finally {
    tombol.disabled = false;
    tombol.textContent = semula;
  }
}

// ---------- akun ----------
function bukaAkun(daftar, lanjut = null) {
  modeDaftar = daftar;
  setelahMasuk = lanjut;
  aturModeAkun();
  modal('modalAkun').show();
}
function aturModeAkun() {
  const f = $('formAkun');
  $('judulAkun').textContent = modeDaftar ? 'Buat akun' : 'Masuk';
  f.querySelector('[type=submit]').textContent = modeDaftar ? 'Buat akun' : 'Masuk';
  $('gantiMode').textContent = modeDaftar ? 'Sudah memiliki akun? Masuk' : 'Belum memiliki akun? Daftar';
  f.querySelectorAll('.khusus-daftar').forEach(x => { x.hidden = !modeDaftar; });
  f.querySelector('.khusus-masuk').hidden = modeDaftar;
  $('akunSandi').autocomplete = modeDaftar ? 'new-password' : 'current-password';
  pesanSalah(f, '');
}
$('gantiMode').onclick = () => { modeDaftar = !modeDaftar; aturModeAkun(); };
$('btnMasuk').onclick = () => bukaAkun(false);
$('btnDaftar').onclick = () => bukaAkun(true);
$('btnKeluar').onclick = keluar;
$('formAkun').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget;
  jalankan(f, f.querySelector('[type=submit]'), 'Memproses...', async () => {
    const d = { email: $('akunEmail').value, password: $('akunSandi').value };
    if (modeDaftar) Object.assign(d, { nama: $('akunNama').value, no_wa: $('akunWa').value });
    const r = await API.panggil(modeDaftar ? 'registrasi' : 'login', d);
    Simpan.tulis('token', r.token);
    f.reset();
    const lanjut = setelahMasuk;
    setelahMasuk = null;
    modal('modalAkun').hide();
    masuk(r.profil);
    if (lanjut) lanjut();
  });
};
function masuk(p) {
  profil = p;
  $('pembuka').hidden = $('kuis').hidden = $('petaSkd').hidden = true;
  $('dashboard').hidden = $('navMember').hidden = false;
  $('btnMasuk').hidden = $('btnDaftar').hidden = true;
  $('btnKeluar').hidden = false;
  $('dashNama').textContent = 'Halo, ' + p.nama;
  $('dashPaket').textContent = p.paket_aktif ? 'Paket terakhir: ' + p.paket_aktif : p.kuota_tryout ? 'Silakan pilih tryout untuk memulai.' : 'Silakan tambah kuota untuk memulai tryout.';
  $('dashKuota').textContent = p.kuota_tryout;
  gambarPaket();
  muatRiwayat();
  muatPembelian();
  if (Simpan.baca('pesanan')?.dikonfirmasi && adaKontak()) tampilPesanan(); // bilahnya sudah tampil sebelum kontak admin diketahui
}
function keluar() {
  profil = null;
  promo = null; // promo diperiksa per akun
  $('promoInfo').hidden = true;
  Simpan.hapus('token');
  Simpan.hapus('berjalan');
  $('pembuka').hidden = $('kuis').hidden = $('petaSkd').hidden = false;
  $('dashboard').hidden = $('navMember').hidden = true;
  riwayatNilai = [];
  dipilihSendiri = false;
  gambarQris = {};
  $('btnMasuk').hidden = $('btnDaftar').hidden = false;
  $('btnKeluar').hidden = true;
  gambarPaket();
}
// ---------- lupa kata sandi ----------
/** Bootstrap tidak mendukung dua dialog sekaligus, jadi yang kedua dibuka setelah yang pertama benar-benar tertutup. */
function gantiModal(dari, ke) {
  $(dari).addEventListener('hidden.bs.modal', () => modal(ke).show(), { once: true });
  modal(dari).hide();
}
let kontakAdmin = {};
async function siapkanLupa(email) {
  pesanSalah($('formLupa'), '');
  $('lupaEmail').value = email;
  $('hasilLupa').hidden = true;
  $('kakiLupa').hidden = false;
  gambarLupa();
  try { kontakAdmin = await API.panggil('kontakAdmin'); } catch { /* pengajuan tanpa chat tetap bisa */ }
  gambarLupa();
}
/** Tombol chat dibuat ulang setiap email diketik. Kalau alamatnya baru dibuat saat ditekan, browser HP memblokir jendelanya. */
function gambarLupa() {
  const ada = Boolean(kontakAdmin.wa || kontakAdmin.tiktok), ajukan = $('formLupa').querySelector('[type=submit]');
  $('kontakLupa').hidden = !ada;
  ajukan.textContent = ada ? 'Ajukan tanpa chat' : 'Ajukan reset';
  ajukan.className = 'btn ' + (ada ? 'btn-garis' : 'btn-utama');
  isiKontak(kontakAdmin, `Halo Admin Tryout CPNS, saya lupa kata sandi. Mohon bantu reset akun saya.\nEmail akun: ${$('lupaEmail').value.trim() || '(isi email Anda di atas)'}`, 'Lupa',
    { wa: 'Chat admin di WhatsApp', tiktok: 'Chat admin di TikTok' });
}
$('lupaEmail').oninput = () => { pesanSalah($('formLupa'), ''); $('hasilLupa').hidden = true; $('kakiLupa').hidden = false; gambarLupa(); };
const ajukanReset = () => API.panggil('ajukanReset', { email: $('lupaEmail').value.trim() });
function lupaTercatat() { $('hasilLupa').hidden = false; $('kakiLupa').hidden = true; }
// Menekan tombol chat sekaligus mencatat permintaannya di panel admin. Didahulukan dari penyalin pesan TikTok.
$('tombolLupa').addEventListener('click', e => {
  if (!e.target.closest('a')) return;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($('lupaEmail').value.trim())) return void ajukanReset().then(lupaTercatat, () => {}); // pesannya tetap sampai lewat chat
  e.preventDefault();
  e.stopPropagation();
  pesanSalah($('formLupa'), 'Silakan isi email akun Anda terlebih dahulu.');
  $('lupaEmail').focus();
}, true);
$('btnLupa').onclick = () => { siapkanLupa($('akunEmail').value.trim()); gantiModal('modalAkun', 'modalLupa'); };
$('btnAjukanLagi').onclick = () => { siapkanLupa(''); gantiModal('modalReset', 'modalLupa'); };
$('formLupa').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget;
  jalankan(f, f.querySelector('[type=submit]'), 'Mengirim...', async () => { await ajukanReset(); lupaTercatat(); });
};
let tokenReset = null;
/** Link dari admin: ./#reset=TOKEN. Tokennya langsung dihapus dari alamat supaya tidak tertinggal di riwayat browser. */
function bacaLinkReset() {
  const m = location.hash.match(/^#reset=([\w.=-]+)$/);
  if (!m) return;
  tokenReset = m[1];
  history.replaceState(history.state, '', location.pathname + location.search);
  $('formReset').reset();
  pesanSalah($('formReset'), '');
  $('btnAjukanLagi').hidden = true;
  modal('modalReset').show();
}
addEventListener('hashchange', bacaLinkReset);
$('formReset').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget;
  jalankan(f, f.querySelector('[type=submit]'), 'Menyimpan...', async () => {
    if ($('rsBaru').value !== $('rsUlang').value) throw new Error('Kata sandi baru dan pengulangannya belum sama.');
    let r;
    try { r = await API.panggil('resetSandi', { token_reset: tokenReset, password_baru: $('rsBaru').value }); } catch (salah) {
      $('btnAjukanLagi').hidden = salah.kode !== 'TAUTAN';
      throw salah;
    }
    tokenReset = null;
    f.reset();
    Simpan.tulis('token', r.token);
    modal('modalReset').hide();
    masuk(r.profil);
    bilah('Kata sandi baru sudah tersimpan dan Anda sudah masuk.', ['Tutup', () => bilah('')]);
  });
};

// ---------- profil ----------
$('btnProfil').onclick = () => {
  for (const id of ['formProfil', 'formGantiSandi', 'formHapusAkun']) { $(id).reset(); pesanSalah($(id), ''); }
  document.querySelectorAll('#modalProfil details').forEach(d => { d.open = false; });
  kabarProfil('');
  isiProfil();
  modal('modalProfil').show();
};
function isiProfil() {
  $('prNama').value = profil.nama;
  $('prEmail').value = profil.email;
  $('prWa').value = profil.no_wa;
  $('prSandi').value = '';
  $('kotakPrSandi').hidden = true;
  $('ketHapusAkun').textContent = `Akun dan ${profil.kuota_tryout ? `sisa ${profil.kuota_tryout} kuota Anda` : 'riwayat skor Anda'} tidak dapat dikembalikan setelah dihapus. Catatan pembayaran dan nilai tetap disimpan oleh admin.`;
}
function kabarProfil(teks) { $('kabarProfil').textContent = teks; $('kabarProfil').hidden = !teks; }
const emailBerubah = () => $('prEmail').value.trim().toLowerCase() !== profil.email;
$('prEmail').oninput = () => { $('kotakPrSandi').hidden = !emailBerubah(); };
function pasangProfil(id, tunggu, aksi) {
  $(id).onsubmit = e => {
    e.preventDefault();
    const f = e.currentTarget;
    kabarProfil('');
    jalankan(f, f.querySelector('[type=submit]'), tunggu, async () => {
      try { await aksi(f); } catch (salah) {
        if (salah.kode === 'LOGIN') modal('modalProfil').hide(); // jalankan() membuka formulir masuk
        throw salah;
      }
    });
  };
}
pasangProfil('formProfil', 'Menyimpan...', async () => {
  if (emailBerubah() && !$('prSandi').value) throw new Error('Silakan isi kata sandi saat ini untuk mengganti email.');
  profil = await API.panggil('simpanProfil', denganToken({ nama: $('prNama').value, email: $('prEmail').value, no_wa: $('prWa').value, password: $('prSandi').value }));
  $('dashNama').textContent = 'Halo, ' + profil.nama;
  isiProfil();
  kabarProfil('Profil Anda sudah tersimpan.');
});
pasangProfil('formGantiSandi', 'Menyimpan...', async f => {
  if ($('gsBaru').value !== $('gsUlang').value) throw new Error('Kata sandi baru dan pengulangannya belum sama.');
  await API.panggil('gantiSandi', denganToken({ password_lama: $('gsLama').value, password_baru: $('gsBaru').value }));
  f.reset();
  f.closest('details').open = false;
  kabarProfil('Kata sandi Anda sudah diganti. Gunakan kata sandi baru saat masuk berikutnya.');
});
pasangProfil('formHapusAkun', 'Menghapus...', async () => {
  await API.panggil('hapusAkun', denganToken({ password: $('haSandi').value }));
  Simpan.hapus('pesanan');
  Simpan.hapus('siap');
  modal('modalProfil').hide();
  keluar();
  bilah('Akun Anda sudah dihapus. Terima kasih sudah berlatih bersama kami.', ['Tutup', () => bilah('')]);
  scrollTo(0, 0);
});

const denganToken = d => ({ ...d, token: Simpan.baca('token') });
async function segarkanProfil() {
  if (!Simpan.baca('token')) return;
  try {
    masuk(await API.panggil('profil', denganToken()));
  } catch (e) {
    if (e.kode === 'LOGIN') keluar();
  }
}

// ---------- riwayat & pembahasan ----------
const RIWAYAT_AWAL = 3; // sisanya dibuka lewat tombol, supaya paket di bawahnya tetap mudah dijangkau
const soalPaket = h => (paket.find(p => p.package_id === h.package_id) || {}).soal || null;
async function muatRiwayat() {
  const w = $('riwayat');
  try {
    const r = riwayatNilai = await API.panggil('riwayat', denganToken());
    tutupYangSelesai(r);
    if (!r.length) return w.replaceChildren(el('p', { class: 'kosong' }, 'Belum ada skor. Skor Anda akan tampil di sini setelah menyelesaikan satu tryout.'));
    w.replaceChildren(r.some(x => x.kkm_twk != null) && el('p', { class: 'ket-kkm' }, KET_KKM + ' Garis pada batang menandai letak Passing Grade.') || '',
      el('ol', { class: 'daftar-riwayat' }, ...r.map((x, i) => el('li', { hidden: i >= RIWAYAT_AWAL },
        el('div', { class: 'riwayat-judul' }, el('h3', {}, x.nama_paket), el('p', {}, tanggal(x.waktu_selesai))),
        el('p', { class: 'riwayat-total ' + (x.status_lulus === 'Lulus' ? 'lulus' : 'gagal') }, el('strong', {}, x.total_skor), el('span', {}, x.status_lulus)),
        grafikNilai(x, soalPaket(x), true),
        el('button', { type: 'button', class: 'btn btn-garis', 'aria-label': 'Buka pembahasan ' + x.nama_paket, onclick: () => bukaBahas(x) }, 'Pembahasan')))),
      r.length > RIWAYAT_AWAL ? el('button', { type: 'button', class: 'btn btn-garis mt-3', onclick: e => { w.querySelectorAll('li[hidden]').forEach(b => { b.hidden = false; }); e.currentTarget.remove(); } }, `Tampilkan semua (${r.length})`) : '');
  } catch (e) {
    w.replaceChildren(el('p', { class: 'kosong' }, e.message));
  }
}
const STATUS_BELI = { paid: ['Lunas', 'lulus'], pending: ['Menunggu pembayaran', 'tunggu'], expire: ['Kedaluwarsa', ''], ditolak: ['Pembayaran belum ditemukan', 'gagal'] };
const CARA_BAYAR = { qris: 'QRIS', midtrans: 'Midtrans', manual: 'Transfer atau tunai' };
async function muatPembelian() {
  const w = $('pembelian');
  try {
    const r = await API.panggil('riwayatBeli', denganToken());
    if (!r.length) return w.replaceChildren(el('p', { class: 'kosong' }, 'Belum ada pembelian. Paket yang Anda beli akan tercatat di sini.'));
    w.replaceChildren(el('ol', { class: 'daftar-riwayat daftar-beli' }, ...r.map((x, i) => {
      const [teks, warna] = x.status === 'pending' && x.dikonfirmasi ? ['Sedang diperiksa', 'tunggu'] : STATUS_BELI[x.status] || [x.status, ''];
      return el('li', { hidden: i >= RIWAYAT_AWAL },
        el('div', { class: 'riwayat-judul' }, el('h3', {}, x.nama_paket), el('p', {}, `${tanggal(x.created_at)}, ${CARA_BAYAR[x.metode] || x.metode}`),
          x.potongan > 0 && el('p', {}, `Promo ${x.kode_promo}, hemat ${rupiah(x.potongan)}`), el('p', { class: 'nomor-pesanan' }, 'Nomor pesanan ' + x.order_id)),
        el('p', { class: 'riwayat-total ' + warna }, el('strong', {}, rupiah(x.amount)), el('span', {}, teks), x.status === 'paid' && x.jumlah_kuota > 0 && el('small', {}, `+${x.jumlah_kuota} kuota`)),
        x.snap_token && el('button', { type: 'button', class: 'btn btn-garis', 'aria-label': `${x.dikonfirmasi ? 'Lihat pembayaran' : 'Lanjutkan pembayaran'} ${x.nama_paket}`, onclick: () => { catatPesanan(x, x); bayar(); } }, x.dikonfirmasi ? 'Lihat pembayaran' : 'Lanjutkan pembayaran'),
        adaKontak() && ((x.status === 'pending' && x.dikonfirmasi) || x.status === 'ditolak') && el('p', { class: 'batas-bayar' }, 'Kuota belum bertambah? ',
          el('button', { type: 'button', class: 'btn btn-link p-0 align-baseline', onclick: () => bukaKontak(x) }, 'Hubungi admin')),
        x.status === 'pending' && !x.dikonfirmasi && el('p', { class: 'batas-bayar' }, `Bayar sebelum ${tanggal(Date.parse(x.created_at) + 86400000)}. Setelah itu pesanan dihapus. `,
          el('button', { type: 'button', class: 'btn btn-link p-0 align-baseline', 'aria-label': 'Batalkan pesanan ' + x.nama_paket, onclick: e => { e.currentTarget.disabled = true; batalkanPesanan(x.order_id); } }, 'Batalkan pesanan')));
    })),
    r.length > RIWAYAT_AWAL ? el('button', { type: 'button', class: 'btn btn-garis mt-3', onclick: e => { w.querySelectorAll('li[hidden]').forEach(b => { b.hidden = false; }); e.currentTarget.remove(); } }, `Tampilkan semua (${r.length})`) : '');
  } catch (e) {
    w.replaceChildren(el('p', { class: 'kosong' }, e.message));
  }
}
/** Ujian bisa saja diselesaikan di perangkat lain, jadi catatan "berjalan" dicocokkan dengan riwayat. */
function tutupYangSelesai(hasil) {
  const catatan = Simpan.baca('berjalan', {});
  for (const p of paket) {
    const mulai = catatan[p.package_id] - p.durasi_menit * 60000;
    if (hasil.some(x => x.nama_paket === p.nama_paket && Date.parse(x.waktu_selesai) >= mulai - 60000)) delete catatan[p.package_id];
  }
  Simpan.tulis('berjalan', catatan);
  gambarPaket();
}
async function bukaBahas(x) {
  const w = $('isiBahas');
  $('judulBahas').textContent = 'Pembahasan ' + x.nama_paket;
  w.replaceChildren(el('p', { class: 'kosong' }, 'Memuat pembahasan...'));
  modal('modalBahas').show();
  try {
    const d = await API.panggil('pembahasan', denganToken({ result_id: x.result_id }));
    const n = k => d.soal.filter(s => s.kategori === k).length, jumlah = { TWK: n('TWK'), TIU: n('TIU'), TKP: n('TKP') };
    w.replaceChildren(kartuHasil(d.hasil, d.soal.length ? jumlah : null),
      d.opsi_dikocok ? el('p', {}, 'Pilihan jawaban diacak saat ujian, sehingga huruf A sampai E di sini dapat berbeda dari yang Anda lihat. Jawaban Anda tetap ditandai.') : '',
      d.soal.length ? saringBahas(d.soal.map((s, i) => ({ s, artikel: artikelBahas(x, s, i) })))
        : el('p', { class: 'kosong' }, 'Soal untuk tryout ini sudah tidak tersedia, sehingga pembahasannya tidak dapat ditampilkan.'));
  } catch (e) {
    w.replaceChildren(el('p', { class: 'kosong' }, e.message));
  }
}
const poinJawaban = s => s.jawaban ? s.poin[s.jawaban] : 0;
/** Tombol penyaring di atas daftar pembahasan. Artikel hanya disembunyikan, supaya gambarnya tidak diunduh ulang. */
function saringBahas(daftar) {
  const PILIHAN = [['Semua', () => true], ['Belum tepat', s => poinJawaban(s) < 5], ...['TWK', 'TIU', 'TKP'].map(k => [k, s => s.kategori === k])]
    .map(([teks, cocok]) => [teks, cocok, daftar.filter(x => cocok(x.s)).length]).filter(([, , n]) => n);
  const baris = el('div', { class: 'saring', role: 'group', 'aria-label': 'Saring pembahasan' });
  const pakai = i => {
    [...baris.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    daftar.forEach(x => { x.artikel.hidden = !PILIHAN[i][1](x.s); });
  };
  baris.append(...PILIHAN.map(([teks, , n], i) => el('button', { type: 'button', class: 'btn', onclick: () => pakai(i) }, `${teks} (${n})`)));
  pakai(0);
  return el('div', {}, baris, ...daftar.map(x => x.artikel));
}
function artikelBahas(x, s, i) {
  const poin = poinJawaban(s);
  return el('article', { class: 'bahas' },
    el('div', { class: 'bahas-kepala' }, el('span', { class: 'nomor contoh ' + (poin === 5 ? 'hijau' : '') }, i + 1),
      el('h3', { class: 'h6' }, `${s.kategori}, ${s.jawaban ? poin + ' poin' : 'tidak dijawab'}`)),
    el('p', { class: 'teks' }, s.pertanyaan),
    (s.ada_gambar || GAMBAR_SAH.test(s.gambar_url)) && gambarSoal(s.ada_gambar
      ? () => API.panggil('gambarPembahasan', denganToken({ result_id: x.result_id, question_id: s.question_id })).then(r => r.gambar)
      : s.gambar_url, 'Gambar soal nomor ' + (i + 1)),
    ...Object.keys(s.opsi).map(h => el('div', { class: 'pilihan' + (h === s.jawaban ? ' dipilih' : '') + (s.poin[h] === 5 ? ' benar' : '') },
      el('span', { class: 'bulat' }, h), el('span', {}, s.opsi[h] || 'Gambar ' + h, h === s.jawaban && el('small', { class: 'jawaban-anda' }, 'Jawaban Anda')),
      el('span', { class: 'poin' }, s.kategori === 'TKP' ? s.poin[h] + ' poin' : (s.poin[h] === 5 ? 'Kunci' : '')))),
    s.pembahasan && el('p', { class: 'teks penjelasan' }, s.pembahasan));
}

// ---------- mulai ujian member ----------
function bukaMulai(p) {
  paketDipilih = p;
  $('judulMulai').textContent = p.nama_paket;
  $('isiMulai').textContent = berjalan(p)
    ? 'Ujian ini masih berjalan. Melanjutkannya tidak mengurangi kuota Anda.'
    : `Ujian ini menggunakan 1 dari ${profil.kuota_tryout} kuota Anda. Waktu ${p.durasi_menit} menit langsung berjalan dan tidak dapat dijeda.`;
  pesanSalah($('modalMulai'), '');
  modal('modalMulai').show();
}
$('btnMulai').onclick = e => jalankan($('modalMulai'), e.currentTarget, 'Menyiapkan soal...', async () => {
  const p = paketDipilih;
  const r = await API.panggil('mulaiUjianMember', denganToken({ package_id: p.package_id }));
  if (!r.lanjutan) Simpan.tulis('berjalan', { ...Simpan.baca('berjalan', {}), [p.package_id]: Date.now() + p.durasi_menit * 60000 });
  // Timer member sudah berjalan, jadi ujian.html melewati halaman petunjuk.
  Simpan.tulis('ujian.' + r.access_token, { ...Simpan.baca('ujian.' + r.access_token, {}), member: true });
  bukaUjian(r.access_token);
});

// ---------- pembayaran ----------
function bukaTamu(p) {
  paketDipilih = p;
  $('judulTamu').textContent = p.nama_paket;
  $('formTamu').querySelector('[type=submit]').textContent = 'Buka kuis';
  pesanSalah($('formTamu'), '');
  modal('modalTamu').show();
}
$('formTamu').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget, p = paketDipilih;
  jalankan(f, f.querySelector('[type=submit]'), 'Menyiapkan kuis...', async () => {
    const { access_token } = await API.panggil('checkoutGuest', { package_id: p.package_id, nama: $('tamuNama').value, no_wa: $('tamuWa').value, email: $('tamuEmail').value });
    Simpan.tulis('siap', { access_token, nama_paket: p.nama_paket, ikhlas: true });
    bukaUjian(access_token);
  });
};
function beliMember(p, tombol) {
  if (!profil) return bukaAkun(true, () => beliMember(p));
  const semula = tombol && tombol.textContent;
  if (tombol) { tombol.disabled = true; tombol.textContent = 'Menyiapkan...'; }
  API.panggil('checkoutMember', denganToken({ package_id: p.package_id, kode_promo: hargaPromo(p) != null ? promo.kode : '' }))
    .then(trx => { catatPesanan(trx, p); muatPembelian(); return bayar(); })
    .catch(e => {
      if (e.kode === 'LOGIN') { keluar(); return bukaAkun(false, () => beliMember(p)); }
      if (e.kode === 'PROMO') pasangPromo(null);
      bilah(e.message);
      scrollTo(0, 0);
    })
    .finally(() => { if (tombol) { tombol.disabled = false; tombol.textContent = semula; } });
}
function catatPesanan(trx, p) {
  Simpan.tulis('pesanan', { order_id: trx.order_id, snap_token: trx.snap_token, nama_paket: p.nama_paket,
    ...(trx.metode === 'qris' && { metode: 'qris', harga: trx.harga, amount: trx.amount, dikonfirmasi: trx.dikonfirmasi, kode_promo: trx.kode_promo, potongan: trx.potongan }) });
}

let snapSiap;
function muatSnap() {
  return snapSiap ||= new Promise((ok, gagal) => {
    const s = el('script', { src: window.KONFIG.SNAP_JS, 'data-client-key': window.KONFIG.MIDTRANS_CLIENT_KEY });
    s.onload = ok;
    s.onerror = () => { snapSiap = null; s.remove(); gagal(new Error('Halaman pembayaran gagal dimuat. Silakan periksa koneksi internet Anda, lalu coba lagi.')); };
    document.head.append(s);
  });
}
async function bayar() {
  const o = Simpan.baca('pesanan');
  if (!o) return;
  tampilPesanan();
  if (o.metode === 'qris') return bukaQris();
  try {
    await muatSnap();
  } catch (e) {
    return bilah(e.message, ['Coba lagi', bayar]);
  }
  // Hasil dari browser tidak dipercaya. Status lunas selalu ditanyakan ke server.
  window.snap.pay(o.snap_token, { onSuccess: () => pantau(true), onPending: () => pantau(), onError: () => pantau(), onClose: () => pantau() });
}

// ---------- bayar lewat QRIS, disetujui admin atau otomatis dari notifikasi HP pemilik ----------
let gambarQris = {}; // per order_id, disimpan selama halaman terbuka supaya tidak diunduh berulang
async function bukaQris() {
  const o = Simpan.baca('pesanan');
  if (!o) return;
  if (!profil) return bukaAkun(false, bukaQris);
  const selisih = o.amount - o.harga;
  $('judulQris').textContent = o.nama_paket;
  $('qrisNominal').textContent = rupiah(o.amount);
  $('qrisRincian').replaceChildren(...[
    ['Harga paket', rupiah(o.harga + (o.potongan || 0))],
    o.potongan > 0 && [`Promo ${o.kode_promo}`, '−' + rupiah(o.potongan)],
    ['Kode unik pembayaran Anda', (selisih > 0 ? '+' : '−') + rupiah(Math.abs(selisih))]
  ].filter(Boolean).map(([nama, nilai]) => el('div', {}, el('dt', {}, nama), el('dd', {}, nilai))));
  $('btnSalinNominal').textContent = 'Salin nominal';
  $('btnSudahBayar').hidden = Boolean(o.dikonfirmasi);
  $('tahapBayar').className = o.dikonfirmasi ? 'lewat' : 'kini';
  $('tahapPeriksa').className = o.dikonfirmasi ? 'kini' : '';
  pesanSalah($('modalQris'), '');
  modal('modalQris').show();
  const w = $('qrisGambar');
  if (gambarQris[o.order_id] && !gambarQris[o.order_id].cobaLagi) return tampilQris(gambarQris[o.order_id], true);
  $('qrisTunggu').hidden = true;
  langkahQris(null);
  w.replaceChildren(el('p', { class: 'kosong' }, 'Memuat QRIS...'));
  try {
    const r = await API.panggil('qrisPaket', denganToken({ order_id: o.order_id }));
    if (!r.gambar) throw new Error('QRIS belum tersedia. Silakan coba lagi nanti.');
    // Kalau QR bernominal gagal dibuat, QRIS biasa tetap bisa dipakai dengan mengetik nominalnya, dan dicoba lagi saat dibuka ulang.
    const bernominal = r.teks ? await buatGambarQris(r.teks, r.merchant, o.amount).catch(() => '') : '';
    gambarQris[o.order_id] = { biasa: r.gambar, bernominal, acc: r.acc_otomatis, cobaLagi: Boolean(r.teks && !bernominal) };
    if (Simpan.baca('pesanan')?.order_id === o.order_id) tampilQris(gambarQris[o.order_id], true);
  } catch (e) {
    if (e.kode === 'LOGIN') { modal('modalQris').hide(); keluar(); return bukaAkun(false, bukaQris); }
    w.replaceChildren(el('p', { class: 'salah mt-0' }, e.message), el('button', { type: 'button', class: 'btn btn-garis', onclick: bukaQris }, 'Muat ulang QRIS'));
  }
}
/** otomatis = pakai QR yang sudah memuat nominal, kalau ada. */
function tampilQris(q, otomatis) {
  const pakai = otomatis && q.bernominal, src = pakai ? q.bernominal : q.biasa;
  $('qrisGambar').replaceChildren(el('img', { class: 'gambar-qris', src, alt: pakai ? `Kode QRIS senilai ${$('qrisNominal').textContent}` : 'Kode QRIS untuk membayar paket' }),
    el('a', { class: 'btn btn-garis', href: src, download: 'qris-tryout-cpns.' + (/^data:image\/png/.test(src) ? 'png' : 'jpg') }, 'Unduh QRIS'),
    q.bernominal ? el('button', { type: 'button', class: 'btn btn-link p-0', onclick: () => tampilQris(q, !otomatis) }, pakai ? 'QRIS ditolak aplikasi Anda? Pakai QRIS biasa' : 'Kembali ke QRIS dengan nominal otomatis') : '');
  langkahQris(Boolean(pakai), q.acc);
  $('qrisTunggu').hidden = !q.acc;
  if (q.acc) pantau();
  $('tahapPeriksa').textContent = q.acc ? 'Diperiksa otomatis' : 'Diperiksa admin';
}
function langkahQris(otomatis, acc) {
  $('qrisLangkah').replaceChildren(...(otomatis === null ? [] : [
    'Pindai QRIS dengan aplikasi bank atau dompet digital. Jika membayar dari HP ini, unduh gambarnya, lalu pilih dari galeri di aplikasi tersebut.',
    otomatis ? 'Nominal terisi otomatis. Pastikan jumlahnya sama dengan total di atas, lalu selesaikan pembayaran.'
      : 'Masukkan nominal persis seperti di atas, sampai angka terakhir, supaya pembayaran Anda mudah kami kenali.',
    acc ? 'Kembali ke halaman ini. Kuota biasanya bertambah sendiri dalam 1 sampai 2 menit. Jika belum, tekan "Saya sudah bayar" supaya admin memeriksanya.'
      : 'Kembali ke halaman ini dan tekan "Saya sudah bayar". Kuota bertambah setelah admin memeriksa pembayaran Anda.'
  ].map(x => el('li', {}, x))));
}
/** Gambar siap unduh berisi QR, nama merchant, dan nominal. @return data URL PNG */
async function buatGambarQris(teks, merchant, nominal) {
  await muatSkrip('assets/pustaka/qrcode-generator-1.4.4.js');
  const qr = window.qrcode(0, 'M');
  qr.addData(teks);
  qr.make();
  const n = qr.getModuleCount(), petak = Math.floor(600 / n), sisi = petak * n, tepi = Math.max(petak * 4, (720 - sisi) / 2), lebar = Math.round(sisi + 2 * tepi);
  const kanvas = el('canvas', { width: lebar, height: sisi + tepi + 190 }), c = kanvas.getContext('2d');
  const tulis = (isi, y, ukuran, tebal) => { c.font = `${tebal} ${ukuran}px "Atkinson Hyperlegible", sans-serif`; c.fillText(isi, lebar / 2, y, lebar - 40); };
  c.fillStyle = '#fff';
  c.fillRect(0, 0, kanvas.width, kanvas.height);
  c.fillStyle = '#000';
  c.textAlign = 'center';
  tulis(merchant || 'QRIS', 62, 34, 700);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) c.fillRect(tepi + x * petak, 92 + y * petak, petak, petak);
  tulis(rupiah(nominal), 92 + sisi + 74, 56, 700);
  return kanvas.toDataURL('image/png');
}
$('btnSalinNominal').onclick = async e => {
  const t = e.currentTarget, o = Simpan.baca('pesanan');
  try { await navigator.clipboard.writeText(String(o.amount)); t.textContent = 'Tersalin'; } catch { t.textContent = 'Salin manual'; }
};
$('btnSudahBayar').onclick = e => jalankan($('modalQris'), e.currentTarget, 'Mengirim...', async () => {
  await konfirmasiQris();
  modal('modalQris').hide();
  scrollTo(0, 0); // status pesanan ada di bilah atas
});
async function konfirmasiQris() {
  const o = Simpan.baca('pesanan');
  await API.panggil('konfirmasiQris', denganToken({ order_id: o.order_id }));
  Simpan.tulis('pesanan', { ...o, dikonfirmasi: true });
  muatPembelian();
  tampilPesanan();
  pantau();
}
/** Dipakai dari bilah atas, tempat pesan salah tidak punya wadah sendiri. */
function konfirmasiUlang() {
  if (!profil) return bukaAkun(false, konfirmasiUlang);
  bilah('Mengirim konfirmasi...');
  konfirmasiQris().catch(e => {
    if (e.kode === 'LOGIN') { keluar(); bukaAkun(false, konfirmasiUlang); }
    bilah(e.message, ['Coba lagi', konfirmasiUlang]);
  });
}

function bilah(teks, ...tombol) {
  $('bilah').hidden = !teks;
  $('bilah').replaceChildren(el('div', { class: 'container d-flex flex-wrap align-items-center gap-2 gap-md-3' }, el('span', { class: 'me-auto' }, teks || ''),
    ...tombol.map(([label, aksi]) => el('button', { type: 'button', class: 'btn btn-sm btn-dark', onclick: aksi }, label))));
}
function tampilPesanan(teks) {
  const o = Simpan.baca('pesanan');
  if (o?.metode === 'qris') {
    if (o.dikonfirmasi) bilah(teks || `Pembayaran ${o.nama_paket} sebesar ${rupiah(o.amount)} sedang diperiksa. Kuota bertambah setelah pembayaran ditemukan.`, ...tombolAdmin(o), ['Periksa status', () => pantau(true)], ['Lihat QRIS', bukaQris]);
    else bilah(teks || `Pesanan ${o.nama_paket} sebesar ${rupiah(o.amount)} menunggu pembayaran.`, ['Lihat QRIS', bukaQris], ['Batalkan', () => batalkanPesanan(o.order_id)]);
  } else if (o) bilah(teks || `Kami menunggu pembayaran ${o.nama_paket}.`, ['Lanjutkan pembayaran', bayar], ['Periksa status', () => pantau(true)], ['Batalkan', () => batalkanPesanan(o.order_id)]);
}
// ---------- hubungi admin ----------
const adaKontak = () => Boolean(profil?.kontak && (profil.kontak.wa || profil.kontak.tiktok));
/** Tombol untuk bilah atas, atau daftar kosong kalau admin belum mengisi kontak. */
const tombolAdmin = o => adaKontak() ? [['Hubungi admin', () => bukaKontak(o)]] : [];
/** WhatsApp bisa dibuka dengan pesan terisi. TikTok tidak, jadi pesannya disalin dan peserta menempelkannya sendiri. */
function bukaKontak(o) {
  isiKontak(profil.kontak, ['Halo Admin Tryout CPNS, saya sudah membayar tetapi kuota saya belum bertambah.', 'Nama: ' + profil.nama, 'Paket: ' + o.nama_paket, 'Nominal: ' + rupiah(o.amount), 'Nomor pesanan: ' + o.order_id].join('\n'), 'Kontak');
  modal('modalKontak').show();
}
/** akhiran = nama wadahnya: pesanKontak, tombolKontak, ketKontak, atau yang berakhiran Lupa. */
function isiKontak({ wa, tiktok }, pesan, akhiran, label = { wa: 'Kirim lewat WhatsApp', tiktok: 'Salin pesan dan buka TikTok' }) {
  const ket = $('ket' + akhiran);
  $('pesan' + akhiran).textContent = pesan;
  ket.textContent = '';
  const tautan = (teks, href, gaya, onclick) => el('a', { class: 'btn ' + gaya, href, target: '_blank', rel: 'noopener', onclick }, teks);
  $('tombol' + akhiran).replaceChildren(...[
    wa && tautan(label.wa, `https://wa.me/${wa}?text=${encodeURIComponent(pesan)}`, 'btn-utama'),
    tiktok && tautan(label.tiktok, 'https://www.tiktok.com/@' + tiktok, wa ? 'btn-garis' : 'btn-utama', () => {
      navigator.clipboard?.writeText(pesan).then(() => { ket.textContent = `Pesan sudah disalin. Di profil @${tiktok}, ketuk Pesan, lalu tempelkan.`; },
        () => { ket.textContent = 'Pesan tidak dapat disalin otomatis. Silakan salin tulisan di atas.'; });
    })
  ].filter(Boolean));
}

/** Dibatalkan juga di server, supaya tidak tersisa di riwayat pembelian. Kalau gagal, pesanannya hilang sendiri setelah 24 jam. */
async function batalkanPesanan(order_id) {
  if (Simpan.baca('pesanan')?.order_id === order_id) batalkan();
  if (!profil) return;
  await API.panggil('batalPesanan', denganToken({ order_id })).catch(() => {});
  muatPembelian();
}
function batalkan() {
  putaran++;
  Simpan.hapus('pesanan');
  tampilSiap();
}
function tampilSiap() {
  const s = Simpan.baca('siap');
  if (s) bilah(`${s.nama_paket} ${s.ikhlas ? '' : 'sudah dibayar dan '}siap dikerjakan.`, ['Buka ujian', () => bukaUjian(s.access_token)]);
  else bilah('');
}
/** Menanyakan status ke server berkala, sampai ada kepastian atau 2 menit lewat. QRIS lebih lama: rapat selama kode QR terbuka dan bisa lunas otomatis, selain itu jarang. */
async function pantau(langsung) {
  const nomor = ++putaran;
  if (langsung) tampilPesanan('Memeriksa pembayaran...');
  const qris = Simpan.baca('pesanan')?.metode === 'qris';
  for (let i = 0; i < (qris ? 200 : 24); i++) {
    const o = Simpan.baca('pesanan');
    if (!o || nomor !== putaran) return;
    if (qris && i && document.hidden) { await new Promise(ok => setTimeout(ok, 30000)); continue; }
    let r;
    try {
      r = await API.panggil('cekPembayaran', { order_id: o.order_id, snap_token: o.snap_token });
    } catch (e) {
      if (e.kode === 'TRANSAKSI') return batalkan();
    }
    if (nomor !== putaran) return;
    if (r && r.status === 'paid') {
      Simpan.hapus('pesanan');
      if (r.tipe === 'guest') { // pesanan kuis tamu berbayar dari versi lama
        Simpan.tulis('siap', { access_token: r.access_token, nama_paket: o.nama_paket });
        return tampilSiap();
      }
      delete gambarQris[o.order_id];
      if (qris && $('modalQris').classList.contains('show')) { modal('modalQris').hide(); scrollTo(0, 0); }
      if (promo) { pasangPromo(null); $('promoKode').value = ''; } // satu kode hanya sekali per akun
      bilah(`Pembayaran ${o.nama_paket} berhasil. Terima kasih, kuota Anda sudah ditambahkan.`, ['Tutup', () => bilah('')]);
      return segarkanProfil();
    }
    if (qris && r && (r.status === 'ditolak' || r.status === 'expire')) {
      if (profil) muatPembelian();
      return bilah(r.status === 'ditolak'
        ? `Admin belum menemukan pembayaran ${o.nama_paket} sebesar ${rupiah(o.amount)}. Jika Anda sudah membayar, silakan kirim konfirmasi ulang.`
        : `Pesanan ${o.nama_paket} dihapus karena belum dibayar dalam 24 jam. Jika Anda sudah membayar ${rupiah(o.amount)}, silakan kirim konfirmasi.`,
      ['Saya sudah bayar', konfirmasiUlang], ...tombolAdmin(o), ['Tutup', batalkan]);
    }
    if (r && r.status === 'expire') {
      Simpan.hapus('pesanan');
      if (profil) muatPembelian();
      return bilah(`Pesanan ${o.nama_paket} dihapus karena belum dibayar dalam 24 jam. Silakan pesan kembali.`, ['Tutup', () => bilah('')]);
    }
    if (i === 0) tampilPesanan();
    await new Promise(ok => setTimeout(ok, !qris ? 5000 : gambarQris[o.order_id]?.acc && (!i || $('modalQris').classList.contains('show')) ? 7000 : 30000));
  }
}
// Pembeli kembali dari aplikasi pembayaran: periksa saat itu juga.
document.addEventListener('visibilitychange', () => { if (!document.hidden && Simpan.baca('pesanan')?.metode === 'qris') pantau(); });

// ---------- mulai ----------
// Kembali dari halaman ujian bisa memunculkan salinan lama halaman ini dari memori browser.
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
gambarContoh();
muatPaket().then(segarkanProfil);
if (Simpan.baca('pesanan')) { tampilPesanan(); pantau(); } else tampilSiap();
bacaLinkReset();
