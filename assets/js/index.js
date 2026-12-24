const $ = id => document.getElementById(id);
const modal = id => bootstrap.Modal.getOrCreateInstance($(id));
let paket = [], profil = null, modeDaftar = false, paketDipilih = null, setelahMasuk = null, putaran = 0;

// ---------- contoh soal di halaman depan ----------
const CONTOH = [
  ['A', 'Mengirim laporan tanpa bagian rekan tersebut', 2],
  ['B', 'Menanyakan kendalanya, lalu membantu supaya selesai tepat waktu', 5],
  ['C', 'Melaporkan rekan tersebut kepada atasan', 3],
  ['D', 'Menunggu karena bagian itu bukan tugasmu', 1],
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
    ? 'Kamu dapat 5 poin, nilai tertinggi untuk soal ini.'
    : `Kamu dapat ${poin} poin. Di TKP semua pilihan bernilai, dan yang tertinggi di soal ini B.`;
}

// ---------- daftar paket ----------
const rincian = p => `${p.jumlah_soal} soal, ${p.durasi_menit} menit`;
// UJIAN_SIAP false menahan penjualan selama halaman ujian belum jadi.
const siap = p => p.jumlah_soal > 0 && window.KONFIG.UJIAN_SIAP !== false;

function baris(judul, ket, harga, tombol) {
  return el('div', { class: 'baris' }, el('div', {}, el('h3', {}, judul), el('p', {}, ket)), el('span', { class: 'harga' }, harga), tombol);
}
function isi(id, daftar, kosong) {
  $(id).replaceChildren(...(daftar.length ? daftar : [el('p', { class: 'kosong' }, kosong)]));
}
function gambarPaket() {
  const ujian = paket.filter(p => p.tipe === 'ujian' && siap(p)), adaSoal = ujian.length > 0;
  isi('daftarKuis', paket.filter(p => p.tipe === 'guest' && p.harga === 0).map(p => baris(p.nama_paket, siap(p) ? rincian(p) : 'Soal sedang disiapkan', 'Gratis',
    el('button', { type: 'button', class: 'btn btn-utama', disabled: !siap(p), onclick: () => bukaTamu(p) }, siap(p) ? 'Kerjakan' : 'Segera hadir'))), 'Belum ada kuis yang dibuka.');
  $('isiMember').hidden = !adaSoal;
  $('isiMember').textContent = 'Tryout yang bisa dikerjakan: ' + ujian.map(p => `${p.nama_paket} (${rincian(p)})`).join('; ') + '.';
  isi('daftarPaket', paket.filter(p => p.tipe === 'member').map(p => baris(p.nama_paket, `${p.jumlah_kuota} kali tryout` + (p.jumlah_kuota > 1 ? `, ${rupiah(Math.round(p.harga / p.jumlah_kuota))} per tryout` : ''), rupiah(p.harga),
    el('button', { type: 'button', class: 'btn btn-utama', disabled: !adaSoal, onclick: e => beliMember(p, e.currentTarget) }, adaSoal ? 'Beli paket' : 'Segera hadir'))), 'Belum ada paket yang dibuka.');
  // Kuis lama yang telanjur dimulai member tetap muncul sampai waktunya habis.
  if (profil) isi('daftarMulai', paket.filter(p => siap(p) && (p.tipe === 'ujian' || berjalan(p))).map(p => baris(p.nama_paket, rincian(p), '',
    el('button', { type: 'button', class: 'btn btn-utama', disabled: profil.kuota_tryout < 1 && !berjalan(p), onclick: () => bukaMulai(p) }, berjalan(p) ? 'Lanjutkan' : 'Mulai'))), 'Belum ada tryout yang dibuka.');
}
const berjalan = p => Simpan.baca('berjalan', {})[p.package_id] > Date.now();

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
  $('gantiMode').textContent = modeDaftar ? 'Sudah punya akun? Masuk' : 'Belum punya akun? Daftar';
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
  $('dashPaket').textContent = p.paket_aktif ? 'Paket terakhir: ' + p.paket_aktif : 'Beli paket di bawah untuk mulai tryout.';
  $('dashKuota').textContent = p.kuota_tryout;
  gambarPaket();
  muatRiwayat();
}
function keluar() {
  profil = null;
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
    if (!r.length) return w.replaceChildren(el('p', { class: 'kosong' }, 'Belum ada skor. Selesaikan satu tryout untuk melihatnya di sini.'));
    const kepala = ['Tryout', 'Selesai', 'TWK', 'TIU', 'TKP', 'Total', 'Hasil', ''];
    w.replaceChildren(el('div', { class: 'table-responsive' }, el('table', { class: 'table tabel-skor' },
      el('thead', {}, el('tr', {}, ...kepala.map(k => el('th', { scope: 'col' }, k)))),
      el('tbody', {}, ...r.map(x => el('tr', {},
        ...[x.nama_paket, tanggal(x.waktu_selesai), x.skor_twk, x.skor_tiu, x.skor_tkp, x.total_skor].map(v => el('td', {}, String(v))),
        el('td', { class: x.status_lulus === 'Lulus' ? 'lulus' : 'gagal' }, x.status_lulus),
        el('td', {}, el('button', { type: 'button', class: 'btn btn-link p-0', onclick: () => bukaBahas(x) }, 'Pembahasan'))))))));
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
    w.replaceChildren(...d.soal.map((s, i) => el('article', { class: 'bahas' },
      el('h3', { class: 'h6' }, `${s.kategori} nomor ${i + 1}: ${s.jawaban ? s.poin[s.jawaban] + ' poin' : 'tidak dijawab'}`),
      el('p', { class: 'teks' }, s.pertanyaan),
      /^https:\/\//i.test(s.gambar_url) && el('img', { src: s.gambar_url, alt: 'Gambar soal nomor ' + (i + 1), loading: 'lazy' }),
      ...Object.keys(s.opsi).map(h => el('div', { class: 'pilihan' + (h === s.jawaban ? ' dipilih' : '') + (s.poin[h] === 5 ? ' benar' : '') },
        el('span', { class: 'bulat' }, h), el('span', {}, s.opsi[h]),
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
    ? 'Ujian ini masih berjalan. Melanjutkan tidak memakai kuota lagi.'
    : `Memakai 1 dari ${profil.kuota_tryout} kuota. Timer ${p.durasi_menit} menit langsung berjalan dan tidak bisa dijeda.`;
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
  API.panggil('checkoutMember', denganToken({ package_id: p.package_id }))
    .then(trx => { catatPesanan(trx, p); return bayar(); })
    .catch(e => {
      if (e.kode === 'LOGIN') { keluar(); return bukaAkun(false, () => beliMember(p)); }
      bilah(e.message);
    })
    .finally(() => { if (tombol) { tombol.disabled = false; tombol.textContent = semula; } });
}
function catatPesanan(trx, p) {
  Simpan.tulis('pesanan', { order_id: trx.order_id, snap_token: trx.snap_token, nama_paket: p.nama_paket });
}

let snapSiap;
function muatSnap() {
  return snapSiap ||= new Promise((ok, gagal) => {
    const s = el('script', { src: window.KONFIG.SNAP_JS, 'data-client-key': window.KONFIG.MIDTRANS_CLIENT_KEY });
    s.onload = ok;
    s.onerror = () => { snapSiap = null; s.remove(); gagal(new Error('Halaman pembayaran gagal dimuat. Periksa koneksi, lalu coba lagi.')); };
    document.head.append(s);
  });
}
async function bayar() {
  const o = Simpan.baca('pesanan');
  if (!o) return;
  tampilPesanan();
  try {
    await muatSnap();
  } catch (e) {
    return bilah(e.message, ['Coba lagi', bayar]);
  }
  // Hasil dari browser tidak dipercaya. Status lunas selalu ditanyakan ke server.
  window.snap.pay(o.snap_token, { onSuccess: () => pantau(true), onPending: () => pantau(), onError: () => pantau(), onClose: () => pantau() });
}
function bilah(teks, ...tombol) {
  $('bilah').hidden = !teks;
  $('bilah').replaceChildren(el('div', { class: 'container d-flex flex-wrap align-items-center gap-2 gap-md-3' }, el('span', { class: 'me-auto' }, teks || ''),
    ...tombol.map(([label, aksi]) => el('button', { type: 'button', class: 'btn btn-sm btn-dark', onclick: aksi }, label))));
}
function tampilPesanan(teks) {
  const o = Simpan.baca('pesanan');
  if (o) bilah(teks || `Menunggu pembayaran ${o.nama_paket}.`, ['Lanjut bayar', bayar], ['Cek status', () => pantau(true)], ['Batalkan', batalkan]);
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
/** Menanyakan status ke server berkala, sampai ada kepastian atau 2 menit lewat. */
async function pantau(langsung) {
  const nomor = ++putaran;
  if (langsung) tampilPesanan('Mengecek pembayaran...');
  for (let i = 0; i < 24; i++) {
    const o = Simpan.baca('pesanan');
    if (!o || nomor !== putaran) return;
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
      bilah(`Pembayaran ${o.nama_paket} berhasil. Kuota sudah ditambahkan.`, ['Tutup', () => bilah('')]);
      return segarkanProfil();
    }
    if (r && r.status === 'expire') {
      Simpan.hapus('pesanan');
      return bilah(`Pembayaran ${o.nama_paket} sudah kedaluwarsa. Silakan pesan lagi.`, ['Tutup', () => bilah('')]);
    }
    if (i === 0) tampilPesanan();
    await new Promise(ok => setTimeout(ok, 5000));
  }
}

// ---------- mulai ----------
gambarContoh();
muatPaket().then(segarkanProfil);
if (Simpan.baca('pesanan')) { tampilPesanan(); pantau(); } else tampilSiap();
