const $ = id => document.getElementById(id);
const modal = id => bootstrap.Modal.getOrCreateInstance($(id));
let paket = [], profil = null, modeDaftar = false, paketDipilih = null, setelahMasuk = null, putaran = 0;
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

// ---------- daftar paket ----------
const rincian = p => [ikon('soal'), `${p.jumlah_soal} soal`, ikon('waktu'), `${p.durasi_menit} menit`];
// UJIAN_SIAP false menahan penjualan selama halaman ujian belum jadi.
const siap = p => p.jumlah_soal > 0 && window.KONFIG.UJIAN_SIAP !== false;

function baris(judul, ket, harga, tombol) {
  return el('div', { class: 'baris' }, el('div', {}, el('h3', {}, judul), el('p', {}, ...[].concat(ket))), el('span', { class: 'harga' }, harga), tombol);
}
function isi(id, daftar, kosong) {
  $(id).replaceChildren(...(daftar.length ? daftar : [el('p', { class: 'kosong' }, kosong)]));
}
function gambarPaket() {
  const ujian = paket.filter(p => p.tipe === 'ujian' && siap(p)), adaSoal = ujian.length > 0;
  isi('daftarKuis', paket.filter(p => p.tipe === 'guest' && p.harga === 0).map(p => baris(p.nama_paket, siap(p) ? rincian(p) : 'Soal sedang kami siapkan', 'Gratis',
    el('button', { type: 'button', class: 'btn btn-utama', disabled: !siap(p), onclick: () => bukaTamu(p) }, siap(p) ? 'Kerjakan' : 'Segera hadir'))), 'Saat ini belum ada kuis yang dibuka.');
  $('isiMember').hidden = !adaSoal;
  const isiUjian = p => `${p.jumlah_soal} soal dalam ${p.durasi_menit} menit`, seragam = ujian.every(p => isiUjian(p) === isiUjian(ujian[0]));
  $('isiMember').textContent = !adaSoal ? '' : seragam && ujian.length > 1
    ? `Tersedia ${ujian.length} tryout dengan soal berbeda, masing-masing ${isiUjian(ujian[0])}.`
    : 'Tryout yang dapat Anda kerjakan: ' + ujian.map(p => `${p.nama_paket} (${isiUjian(p)})`).join('; ') + '.';
  $('formPromo').hidden = !adaSoal;
  isi('daftarPaket', paket.filter(p => p.tipe === 'member').sort((a, b) => a.jumlah_kuota - b.jumlah_kuota).map(p => {
    const harga = hargaPromo(p) ?? p.harga;
    return baris(p.nama_paket, [ikon('kuota'), `${p.jumlah_kuota} kali tryout`, ...(p.jumlah_kuota > 1 ? [ikon('bayar'), `${rupiah(Math.round(harga / p.jumlah_kuota))} per tryout`] : [])],
      hargaPromo(p) == null ? rupiah(p.harga) : el('span', {}, el('small', { class: 'harga-lama' }, el('span', { class: 'visually-hidden' }, 'Harga normal '), el('del', {}, rupiah(p.harga))), el('span', { class: 'visually-hidden' }, ', dengan promo '), rupiah(harga)),
      el('button', { type: 'button', class: 'btn btn-utama', disabled: !adaSoal, onclick: e => beliMember(p, e.currentTarget) }, adaSoal ? 'Beli paket' : 'Segera hadir'));
  }), 'Saat ini belum ada paket yang dibuka.');
  // Kuis lama yang sudah dimulai member tetap muncul sampai waktunya habis.
  if (profil) isi('daftarMulai', paket.filter(p => siap(p) && (p.tipe === 'ujian' || berjalan(p))).map(p => baris(p.nama_paket, rincian(p), '',
    el('button', { type: 'button', class: 'btn btn-utama', disabled: profil.kuota_tryout < 1 && !berjalan(p), onclick: () => bukaMulai(p) }, berjalan(p) ? 'Lanjutkan' : 'Mulai'))), 'Saat ini belum ada tryout yang dibuka.');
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
  $('promoInfo').replaceChildren(...(p ? [`Kode ${p.kode} terpasang. Harga di bawah sudah dipotong. `,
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
  $('pembuka').hidden = $('kuis').hidden = true;
  $('dashboard').hidden = false;
  $('btnMasuk').hidden = $('btnDaftar').hidden = true;
  $('btnKeluar').hidden = false;
  $('navNama').textContent = p.nama;
  $('dashNama').textContent = 'Halo, ' + p.nama;
  $('dashPaket').textContent = p.paket_aktif ? 'Paket terakhir: ' + p.paket_aktif : 'Silakan pilih paket di bawah untuk memulai tryout.';
  $('dashKuota').textContent = p.kuota_tryout;
  gambarPaket();
  muatRiwayat();
}
function keluar() {
  profil = null;
  promo = null; // promo diperiksa per akun
  $('promoInfo').hidden = true;
  Simpan.hapus('token');
  Simpan.hapus('berjalan');
  $('pembuka').hidden = $('kuis').hidden = false;
  $('dashboard').hidden = true;
  $('btnMasuk').hidden = $('btnDaftar').hidden = false;
  $('btnKeluar').hidden = true;
  $('navNama').textContent = '';
  gambarPaket();
}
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
async function muatRiwayat() {
  const w = $('riwayat');
  try {
    const r = await API.panggil('riwayat', denganToken());
    tutupYangSelesai(r);
    if (!r.length) return w.replaceChildren(el('p', { class: 'kosong' }, 'Belum ada skor. Skor Anda akan tampil di sini setelah menyelesaikan satu tryout.'));
    const kepala = ['Tryout', 'Selesai', 'TWK', 'TIU', 'TKP', 'Total', 'Hasil', ''];
    w.replaceChildren(r.some(x => x.kkm_twk != null) && el('p', { class: 'ket-kkm' }, 'KKM adalah nilai ambang batas, yaitu nilai minimal setiap bagian. Anda lulus jika KKM ketiga bagian tercapai.') || '',
      el('div', { class: 'table-responsive' }, el('table', { class: 'table tabel-skor riwayat' },
      el('thead', {}, el('tr', {}, ...kepala.map(k => el('th', { scope: 'col' }, k)))),
      el('tbody', {}, ...r.map(x => el('tr', {},
        // data-label dipakai CSS untuk tampilan daftar ringkas di HP.
        ...[x.nama_paket, tanggal(x.waktu_selesai), ...bagianNilai(x).map(nilaiKkm), x.total_skor].map((v, i) => el('td', { 'data-label': kepala[i] }, v instanceof Node ? v : String(v))),
        el('td', { class: x.status_lulus === 'Lulus' ? 'lulus' : 'gagal' }, x.status_lulus),
        el('td', {}, el('button', { type: 'button', class: 'btn btn-link p-0', onclick: () => bukaBahas(x) }, 'Pembahasan'))))))));
  } catch (e) {
    w.replaceChildren(el('p', { class: 'kosong' }, e.message));
  }
}
const nilaiKkm = b => b.kkm === null ? b.skor : el('span', {}, el('strong', {}, b.skor), el('small', { class: 'd-block' }, 'KKM ' + b.kkm),
  el('small', { class: 'd-block ' + (b.tercapai ? 'lulus' : 'gagal') }, b.tercapai ? 'Tercapai' : 'Belum'));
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
    w.replaceChildren(el('p', { class: 'mb-2' }, el('strong', { class: d.hasil.status_lulus === 'Lulus' ? 'lulus' : 'gagal' }, d.hasil.status_lulus), `. Selesai ${tanggal(d.hasil.waktu_selesai)}.`),
      tabelNilai(d.hasil), d.soal.length ? '' : el('p', { class: 'kosong' }, 'Soal untuk tryout ini sudah tidak tersedia, sehingga pembahasannya tidak dapat ditampilkan.'), ...d.soal.map((s, i) => el('article', { class: 'bahas' },
      el('h3', { class: 'h6' }, `${s.kategori} nomor ${i + 1}: ${s.jawaban ? s.poin[s.jawaban] + ' poin' : 'tidak dijawab'}`),
      el('p', { class: 'teks' }, s.pertanyaan),
      (s.ada_gambar || GAMBAR_SAH.test(s.gambar_url)) && gambarSoal(s.ada_gambar
        ? () => API.panggil('gambarPembahasan', denganToken({ result_id: x.result_id, question_id: s.question_id })).then(r => r.gambar)
        : s.gambar_url, 'Gambar soal nomor ' + (i + 1)),
      ...Object.keys(s.opsi).map(h => el('div', { class: 'pilihan' + (h === s.jawaban ? ' dipilih' : '') + (s.poin[h] === 5 ? ' benar' : '') },
        el('span', { class: 'bulat' }, h), el('span', {}, s.opsi[h] || 'Gambar ' + h),
        el('span', { class: 'poin' }, s.kategori === 'TKP' ? s.poin[h] + ' poin' : (s.poin[h] === 5 ? 'Kunci' : '')))),
      s.pembahasan && el('p', { class: 'teks mt-3 mb-0' }, s.pembahasan))));
  } catch (e) {
    w.replaceChildren(el('p', { class: 'kosong' }, e.message));
  }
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
    .then(trx => { catatPesanan(trx, p); return bayar(); })
    .catch(e => {
      if (e.kode === 'LOGIN') { keluar(); return bukaAkun(false, () => beliMember(p)); }
      if (e.kode === 'PROMO') pasangPromo(null);
      bilah(e.message);
    })
    .finally(() => { if (tombol) { tombol.disabled = false; tombol.textContent = semula; } });
}
function catatPesanan(trx, p) {
  Simpan.tulis('pesanan', { order_id: trx.order_id, snap_token: trx.snap_token, nama_paket: p.nama_paket,
    ...(trx.metode === 'qris' && { metode: 'qris', harga: trx.harga, amount: trx.amount, dikonfirmasi: trx.dikonfirmasi }) });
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

// ---------- bayar lewat QRIS, disetujui admin ----------
let gambarQris; // disimpan selama halaman terbuka supaya tidak diunduh berulang
async function bukaQris() {
  const o = Simpan.baca('pesanan');
  if (!o) return;
  if (!profil) return bukaAkun(false, bukaQris);
  const selisih = o.amount - o.harga;
  $('judulQris').textContent = o.nama_paket;
  $('qrisNominal').textContent = rupiah(o.amount);
  $('qrisRincian').textContent = `Harga ${rupiah(o.harga)}, ${selisih > 0 ? 'ditambah' : 'dikurangi'} kode unik ${rupiah(Math.abs(selisih))} sebagai penanda pembayaran Anda.`;
  $('btnSalinNominal').textContent = 'Salin nominal';
  $('btnSudahBayar').hidden = Boolean(o.dikonfirmasi);
  pesanSalah($('modalQris'), '');
  modal('modalQris').show();
  if (gambarQris) return;
  const w = $('qrisGambar');
  w.replaceChildren(el('p', { class: 'kosong' }, 'Memuat QRIS...'));
  try {
    gambarQris = (await API.panggil('qrisPaket', denganToken())).gambar;
    if (!gambarQris) throw new Error('QRIS belum tersedia. Silakan coba lagi nanti.');
    w.replaceChildren(el('img', { class: 'gambar-qris', src: gambarQris, alt: 'Kode QRIS untuk membayar paket' }),
      el('a', { class: 'btn btn-garis', href: gambarQris, download: 'qris-tryout-cpns.jpg' }, 'Unduh QRIS'));
  } catch (e) {
    if (e.kode === 'LOGIN') { modal('modalQris').hide(); keluar(); return bukaAkun(false, bukaQris); }
    w.replaceChildren(el('p', { class: 'salah mt-0' }, e.message), el('button', { type: 'button', class: 'btn btn-garis', onclick: bukaQris }, 'Muat ulang QRIS'));
  }
}
$('btnSalinNominal').onclick = async e => {
  const t = e.currentTarget, o = Simpan.baca('pesanan');
  try { await navigator.clipboard.writeText(String(o.amount)); t.textContent = 'Tersalin'; } catch { t.textContent = 'Salin manual'; }
};
$('btnSudahBayar').onclick = e => jalankan($('modalQris'), e.currentTarget, 'Mengirim...', async () => {
  await konfirmasiQris();
  modal('modalQris').hide();
});
async function konfirmasiQris() {
  const o = Simpan.baca('pesanan');
  await API.panggil('konfirmasiQris', denganToken({ order_id: o.order_id }));
  Simpan.tulis('pesanan', { ...o, dikonfirmasi: true });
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
    if (o.dikonfirmasi) bilah(teks || `Pembayaran ${o.nama_paket} sebesar ${rupiah(o.amount)} sedang diperiksa admin. Kuota bertambah setelah disetujui.`, ['Periksa status', () => pantau(true)], ['Lihat QRIS', bukaQris]);
    else bilah(teks || `Pesanan ${o.nama_paket} sebesar ${rupiah(o.amount)} menunggu pembayaran.`, ['Lihat QRIS', bukaQris], ['Batalkan', batalkan]);
  } else if (o) bilah(teks || `Kami menunggu pembayaran ${o.nama_paket}.`, ['Lanjutkan pembayaran', bayar], ['Periksa status', () => pantau(true)], ['Batalkan', batalkan]);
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
/** Menanyakan status ke server berkala, sampai ada kepastian atau 2 menit lewat. QRIS menunggu admin, jadi lebih jarang tetapi lebih lama. */
async function pantau(langsung) {
  const nomor = ++putaran;
  if (langsung) tampilPesanan('Memeriksa pembayaran...');
  const qris = Simpan.baca('pesanan')?.metode === 'qris';
  for (let i = 0; i < (qris ? 120 : 24); i++) {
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
      if (promo) { pasangPromo(null); $('promoKode').value = ''; } // satu kode hanya sekali per akun
      bilah(`Pembayaran ${o.nama_paket} berhasil. Terima kasih, kuota Anda sudah ditambahkan.`, ['Tutup', () => bilah('')]);
      return segarkanProfil();
    }
    if (qris && r && (r.status === 'ditolak' || r.status === 'expire')) {
      return bilah(r.status === 'ditolak'
        ? `Admin belum menemukan pembayaran ${o.nama_paket} sebesar ${rupiah(o.amount)}. Jika Anda sudah membayar, silakan kirim konfirmasi ulang.`
        : `Pesanan ${o.nama_paket} sudah lewat 24 jam. Jika Anda sudah membayar ${rupiah(o.amount)}, silakan kirim konfirmasi.`,
      ['Saya sudah bayar', konfirmasiUlang], ['Batalkan', batalkan]);
    }
    if (r && r.status === 'expire') {
      Simpan.hapus('pesanan');
      return bilah(`Pembayaran ${o.nama_paket} sudah kedaluwarsa. Silakan pesan kembali.`, ['Tutup', () => bilah('')]);
    }
    if (i === 0) tampilPesanan();
    await new Promise(ok => setTimeout(ok, qris ? 30000 : 5000));
  }
}

// ---------- mulai ----------
// Kembali dari halaman ujian bisa memunculkan salinan lama halaman ini dari memori browser.
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
gambarContoh();
muatPaket().then(segarkanProfil);
if (Simpan.baca('pesanan')) { tampilPesanan(); pantau(); } else tampilSiap();
