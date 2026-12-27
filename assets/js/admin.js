const $ = id => document.getElementById(id);
const modal = id => bootstrap.Modal.getOrCreateInstance($(id));
const HURUF = ['A', 'B', 'C', 'D', 'E'];
const KUNCI_TOKEN = 'tryout.admin'; // sessionStorage: hilang saat tab ditutup
const JENIS = { guest: 'Kuis gratis (tamu)', ujian: 'Ujian khusus member', member: 'Paket kuota (member)' };
let paket = [], soal = [], sedangUbah = null, hasilParse = [];
let gambarBaru; // form soal: undefined = gambar tidak diubah, '' = dihapus, data URL = gambar baru
let berkasImport = {}; // nama berkas huruf kecil -> { data } atau { salah }

const token = () => { try { return sessionStorage.getItem(KUNCI_TOKEN); } catch { return null; } };
async function admin(aksi, data) {
  try {
    return await API.panggil(aksi, { ...data, token: token() });
  } catch (e) {
    if (e.kode === 'LOGIN') keluar(e.message);
    throw e;
  }
}
function pesanSalah(wadah, teks) {
  const p = wadah.querySelector('.salah');
  p.textContent = teks || '';
  p.hidden = !teks;
}
async function jalankan(wadah, tombol, tunggu, aksi) {
  const semula = tombol.textContent;
  pesanSalah(wadah, '');
  tombol.disabled = true;
  tombol.textContent = tunggu;
  try { await aksi(); } catch (e) { pesanSalah(wadah, e.message); }
  tombol.disabled = false;
  tombol.textContent = semula;
}
function kabar(teks) { $('kabar').textContent = teks || ''; $('kabar').hidden = !teks; }

// ---------- masuk / keluar ----------
$('formMasuk').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget;
  jalankan(f, f.querySelector('button'), 'Memeriksa...', async () => {
    const r = await API.panggil('adminLogin', { username: $('mUser').value.trim(), password: $('mSandi').value });
    sessionStorage.setItem(KUNCI_TOKEN, r.token);
    f.reset();
    tampil(true);
  });
};
$('btnKeluar').onclick = () => keluar();
function keluar(pesan) {
  try { sessionStorage.removeItem(KUNCI_TOKEN); } catch { /* mode privat */ }
  document.querySelectorAll('.modal.show').forEach(m => bootstrap.Modal.getInstance(m).hide());
  tampil(false);
  pesanSalah($('formMasuk'), pesan);
}
function tampil(masuk) {
  $('formMasuk').hidden = masuk;
  $('panel').hidden = $('btnKeluar').hidden = !masuk;
  if (masuk) MUAT.paket().then(MUAT.transaksi); // jumlah yang menunggu persetujuan langsung terlihat di tab
}

// ---------- tab ----------
function tabel(kepala, baris, kosong) {
  if (!baris.length) return el('p', { class: 'kosong' }, kosong);
  return el('div', { class: 'table-responsive' }, el('table', { class: 'table tabel-skor' },
    el('thead', {}, el('tr', {}, ...kepala.map(k => el('th', { scope: 'col' }, k)))),
    el('tbody', {}, ...baris.map(b => el('tr', {}, ...b.map(s => s instanceof HTMLTableCellElement ? s : el('td', {}, s instanceof Node ? s : String(s))))))));
}
async function isi(id, ambil) {
  $(id).replaceChildren(el('p', { class: 'kosong' }, 'Memuat...'));
  try { $(id).replaceChildren(await ambil()); } catch (e) { $(id).replaceChildren(el('p', { class: 'kosong' }, e.message)); }
}
const tautan = (label, aksi) => el('button', { type: 'button', class: 'btn btn-link p-0 me-3', onclick: aksi }, label);
const BELUM_ADA_KUIS = 'Buat kuis gratis atau ujian khusus member dulu di tab Paket dan harga.';
const namaPaket = id => (paket.find(p => p.package_id === id) || {}).nama_paket || id;

const MUAT = {
  bayar: () => isi('isiBayar', async () => {
    const r = await admin('adminBayar');
    $(r.metode === 'qris' ? 'byQris' : 'byMidtrans').checked = true;
    gambarBayar = '';
    return pratinjauBayar(r.gambar, 'QRIS paket yang tersimpan.');
  }),
  qris: () => isi('isiQris', async () => {
    const { gambar } = await API.panggil('qris');
    $('formQris').querySelector('[type=submit]').textContent = gambar ? 'Ganti QRIS' : 'Simpan QRIS';
    return gambar ? el('div', {}, el('p', {}, 'Yang tampil sekarang. Coba pindai dengan HP untuk memastikan nama dan QR-nya terbaca.'),
      el('img', { class: 'gambar-qris', src: gambar, alt: 'QRIS yang tampil ke peserta', referrerpolicy: 'no-referrer' }),
      el('button', { type: 'button', class: 'btn btn-outline-danger', onclick: hapusQris }, 'Hapus QRIS'))
      : el('p', { class: 'kosong' }, 'Belum ada QRIS. Bagian bayar ikhlas tersembunyi sampai gambarnya dipasang.');
  }),
  paket: () => isi('isiPaket', async () => {
    paket = await admin('adminPaket');
    isiPilihan();
    return tabel(['Nama', 'Jenis', 'Harga', 'Kuota', 'Durasi', 'Passing TWK / TIU / TKP', 'Status', ''], paket.map(p => [
      p.nama_paket, JENIS[p.tipe] || p.tipe, p.tipe !== 'member' && p.harga ? el('span', {}, rupiah(p.harga), el('br'), el('small', { class: 'gagal' }, 'Belum tampil, harus 0')) : rupiah(p.harga),
      ...(p.tipe === 'member' ? [p.jumlah_kuota, '-', '-'] : ['-', p.durasi_menit + ' menit', `${p.passing_twk} / ${p.passing_tiu} / ${p.passing_tkp}`]),
      p.status === 'aktif' ? 'Aktif' : 'Nonaktif', tautan('Ubah', () => bukaPaket(p))
    ]), 'Belum ada paket. Tambahkan paket pertama.');
  }),
  promo: () => isi('isiPromo', async () => {
    const hariIni = new Date().toLocaleDateString('sv'); // yyyy-mm-dd waktu lokal
    return tabel(['Kode', 'Potongan', 'Berlaku untuk', 'Terpakai', 'Sampai', 'Status', ''], (await admin('adminPromo')).map(p => [
      el('strong', {}, p.kode), p.jenis === 'persen' ? p.besar + '%' : rupiah(p.besar), p.package_id ? namaPaket(p.package_id) : 'Semua paket kuota',
      p.maks_pakai ? `${p.terpakai} dari ${p.maks_pakai}` : String(p.terpakai),
      p.berlaku_sampai ? new Date(p.berlaku_sampai + 'T00:00').toLocaleDateString('id-ID', { dateStyle: 'medium' }) : 'Tanpa batas',
      p.status !== 'aktif' ? 'Nonaktif' : p.berlaku_sampai && p.berlaku_sampai < hariIni ? 'Berakhir' : p.maks_pakai && p.terpakai >= p.maks_pakai ? 'Habis' : el('td', { class: 'lulus' }, 'Aktif'),
      el('span', { class: 'text-nowrap' }, tautan('Ubah', () => bukaPromo(p)), tautan('Hapus', () => hapusPromo(p)))
    ]), 'Belum ada kode promo. Tambahkan kode pertama.');
  }),
  soal: () => isi('isiSoal', async () => {
    const id = $('soalPaket').value;
    $('jumlahSoal').textContent = '';
    if (!id) return el('p', { class: 'kosong' }, BELUM_ADA_KUIS);
    soal = await admin('adminSoal', { package_id: id });
    const n = k => soal.filter(q => q.kategori === k).length;
    $('jumlahSoal').textContent = `${soal.length} soal: TWK ${n('TWK')}, TIU ${n('TIU')}, TKP ${n('TKP')}. Susunan SKD resmi: 30, 35, 45.`;
    return tabel(['No', 'Kategori', 'Pertanyaan', 'Kunci', ''], soal.map((q, i) => [
      i + 1, q.kategori, el('span', {}, el('span', { class: 'potong' }, q.pertanyaan), q.gambar_url && el('small', { class: 'text-body-secondary' }, 'Bergambar')),
      q.kategori === 'TKP' ? 'Bobot ' + HURUF.map(h => q['poin_' + h.toLowerCase()]).join('-') : HURUF.find(h => q['poin_' + h.toLowerCase()] === 5) || '-',
      el('span', { class: 'text-nowrap' }, tautan('Ubah', () => bukaSoal(q)), tautan('Hapus', () => bukaHapus(q)))
    ]), 'Kuis ini belum punya soal. Pakai Import soal untuk memasukkan banyak sekaligus.');
  }),
  import: () => pratinjau(),
  transaksi: () => isi('isiTransaksi', async () => {
    const daftar = await admin('adminTransaksi'), menunggu = daftar.filter(perluDisetujui);
    document.querySelector('[data-muat=transaksi]').textContent = 'Transaksi' + (menunggu.length ? ` (${menunggu.length})` : '');
    $('isiMenunggu').hidden = !menunggu.length;
    $('isiMenunggu').replaceChildren(el('h2', { class: 'h4' }, 'Menunggu persetujuan kamu'),
      el('p', {}, 'Cari nominal yang sama persis di riwayat aplikasi QRIS kamu. Jangan menyetujui hanya dari tangkapan layar pembeli.'),
      tabel(['Dikonfirmasi', 'Pembeli', 'Paket', 'Nominal', ''], menunggu.reverse().map(t => [
        tanggal(t.dikonfirmasi), pembeli(t), namaPaket(t.package_id), el('strong', { class: 'nominal' }, rupiah(t.amount)),
        el('div', { class: 'd-flex gap-2' }, el('button', { type: 'button', class: 'btn btn-utama', onclick: () => putuskan(t, true) }, 'Setujui'), el('button', { type: 'button', class: 'btn btn-garis', onclick: () => putuskan(t, false) }, 'Tolak'))
      ])), el('h2', { class: 'h4 mt-5' }, 'Semua transaksi'));
    return tabel(['Waktu', 'Pembeli', 'Paket', 'Jumlah', 'Status', ''], daftar.map(t => [
      tanggal(t.created_at), pembeli(t), namaPaket(t.package_id),
      t.kode_promo || t.metode === 'qris' ? el('span', {}, rupiah(t.amount), t.metode === 'qris' && el('small', { class: 'd-block' }, 'QRIS, disetujui manual'), t.kode_promo && el('small', { class: 'd-block' }, `Promo ${t.kode_promo}, hemat ${rupiah(t.potongan)}`)) : rupiah(t.amount),
      el('td', { class: t.status === 'paid' ? 'lulus' : '' }, perluDisetujui(t) ? 'Menunggu persetujuan' : { paid: 'Lunas', pending: t.metode === 'qris' ? 'Belum dikonfirmasi' : 'Menunggu', expire: 'Kedaluwarsa', ditolak: 'Ditolak' }[t.status] || t.status),
      t.metode === 'qris' ? (t.status !== 'paid' && !perluDisetujui(t) ? tautan('Setujui', () => putuskan(t, true)) : '')
        : t.status !== 'paid' ? tautan('Cek ke Midtrans', () => sinkron(t)) : t.access_token ? tautan('Salin link ujian', e => salinLink(t, e.currentTarget)) : ''
    ]), 'Belum ada transaksi.');
  }),
  hasil: () => isi('isiHasil', async () => tabel(['Selesai', 'Nama', 'Kuis', 'TWK', 'TIU', 'TKP', 'Total', 'Hasil'], (await admin('adminHasil')).map(r => [
    tanggal(r.waktu_selesai), r.nama, r.nama_paket, r.skor_twk, r.skor_tiu, r.skor_tkp, r.total_skor,
    el('td', { class: r.status_lulus === 'Lulus' ? 'lulus' : 'gagal' }, r.status_lulus)
  ]), 'Belum ada peserta yang menyelesaikan ujian.'))
};
document.querySelectorAll('[data-muat]').forEach(b => b.addEventListener('shown.bs.tab', () => { kabar(''); MUAT[b.dataset.muat](); if (b.dataset.muat === 'qris') MUAT.bayar(); }));
document.querySelectorAll('[data-segarkan]').forEach(b => { b.onclick = () => MUAT[b.dataset.segarkan](); });

// ---------- paket ----------
const BAWAAN = { nama_paket: '', tipe: 'guest', harga: 0, jumlah_kuota: 1, durasi_menit: 100, passing_twk: 65, passing_tiu: 80, passing_tkp: 166, status: 'nonaktif' };
$('pTipe').replaceChildren(...Object.entries(JENIS).map(([value, label]) => el('option', { value }, label)));
$('pTipe').onchange = () => aturJenis();
/** Hanya paket kuota yang punya harga dan kuota. Durasi dan passing grade hanya untuk yang berisi soal. */
function aturJenis() {
  const dijual = $('pTipe').value === 'member', hargaLama = sedangUbah ? sedangUbah.harga : 0;
  document.querySelectorAll('#formPaket [data-untuk]').forEach(x => { x.hidden = (x.dataset.untuk === 'member') !== dijual; });
  $('pHarga').readOnly = !dijual;
  $('pHarga').classList.toggle('bg-body-secondary', !dijual);
  $('pHarga').value = dijual ? hargaLama || '' : 0;
  $('ketHarga').textContent = dijual ? 'Dibayar lewat Midtrans atau QRIS, sesuai pilihan di tab Pembayaran.'
    : hargaLama ? `Harga lama ${rupiah(hargaLama)} menjadi 0 setelah disimpan.`
    : $('pTipe').value === 'guest' ? 'Selalu 0. Peserta bisa bayar seikhlasnya lewat QRIS.' : 'Selalu 0. Dibuka dengan 1 kuota member.';
}
$('btnPaketBaru').onclick = () => bukaPaket(null);
function bukaPaket(p) {
  sedangUbah = p;
  $('judulPaket').textContent = p ? 'Ubah paket' : 'Tambah paket';
  for (const [k, v] of Object.entries(BAWAAN)) $('formPaket').elements[k].value = p ? p[k] : v;
  aturJenis();
  pesanSalah($('formPaket'), '');
  modal('modalPaket').show();
}
$('formPaket').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget;
  jalankan(f, f.querySelector('[type=submit]'), 'Menyimpan...', async () => {
    const d = Object.fromEntries(Object.entries(BAWAAN).map(([k, v]) => {
      const e = f.elements[k];
      // Kolom tersembunyi memakai nilai yang sudah tersimpan, supaya isian yang batal dipakai tidak ikut terkirim.
      return [k, e.closest('[hidden]') ? (sedangUbah && sedangUbah[k]) || v : e.value];
    }));
    if (sedangUbah) d.package_id = sedangUbah.package_id;
    await admin('adminSimpanPaket', { paket: d });
    modal('modalPaket').hide();
    kabar(`Paket ${d.nama_paket} tersimpan.`);
    MUAT.paket();
  });
};
/** Soal hanya ada di kuis gratis dan ujian khusus member. */
function isiPilihan() {
  document.querySelectorAll('.pilih-paket').forEach(s => {
    const lama = s.value;
    s.replaceChildren(...paket.filter(p => p.tipe !== 'member').map(p => el('option', { value: p.package_id }, `${p.nama_paket} - ${JENIS[p.tipe]}`)));
    if ([...s.options].some(o => o.value === lama)) s.value = lama;
  });
}

// ---------- kode promo ----------
const PROMO_BAWAAN = { kode: '', jenis: 'persen', besar: '', package_id: '', maks_pakai: 0, berlaku_sampai: '', status: 'aktif' };
$('btnPromoBaru').onclick = () => bukaPromo(null);
function bukaPromo(p) {
  const f = $('formPromo');
  $('judulPromo').textContent = p ? 'Ubah kode promo' : 'Tambah kode promo';
  $('prPaket').replaceChildren(el('option', { value: '' }, 'Semua paket kuota'),
    ...paket.filter(x => x.tipe === 'member').map(x => el('option', { value: x.package_id }, `${x.nama_paket} (${rupiah(x.harga)})`)));
  for (const [k, v] of Object.entries(PROMO_BAWAAN)) f.elements[k].value = p ? p[k] : v;
  $('prKode').readOnly = Boolean(p); // kode dipakai sebagai identitas dan tercatat di transaksi
  pesanSalah(f, '');
  modal('modalPromo').show();
}
$('formPromo').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget;
  jalankan(f, f.querySelector('[type=submit]'), 'Menyimpan...', async () => {
    const r = await admin('adminSimpanPromo', { promo: Object.fromEntries(Object.keys(PROMO_BAWAAN).map(k => [k, f.elements[k].value])) });
    modal('modalPromo').hide();
    kabar(`Kode ${r.kode} tersimpan.`);
    MUAT.promo();
  });
};
function hapusPromo(p) {
  tanyaHapus(`Hapus kode ${p.kode}?`, 'Kode ini tidak bisa dipakai lagi setelah dihapus. Riwayat transaksi yang memakainya tetap tersimpan.',
    'Kalau hanya ingin menghentikan sementara, ubah statusnya menjadi Nonaktif.', 'Hapus kode', async () => {
      await admin('adminHapusPromo', { kode: p.kode });
      kabar(`Kode ${p.kode} dihapus.`);
      MUAT.promo();
    });
}

// ---------- soal satuan ----------
$('soalPaket').onchange = () => MUAT.soal();
$('btnSoalBaru').onclick = () => bukaSoal(null);
$('sKategori').onchange = () => gambarOpsi(bacaOpsi());
function bukaSoal(q) {
  if (!$('soalPaket').value) return kabar(BELUM_ADA_KUIS);
  sedangUbah = q;
  $('judulSoal').textContent = q ? 'Ubah soal' : 'Tambah soal';
  $('sKategori').value = q ? q.kategori : 'TWK';
  $('sTanya').value = q ? q.pertanyaan : '';
  // Gambar Drive tidak pernah dikirim balik sebagai alamat. Server mempertahankannya selama gambar tidak diubah.
  $('sGambar').value = q && /^https:/i.test(q.gambar_url) ? q.gambar_url : '';
  gambarBaru = undefined;
  pratinjauSoal(q && q.gambar_url.startsWith('drive:') ? () => admin('adminGambarSoal', { question_id: q.question_id }).then(r => r.gambar) : null);
  $('sBahas').value = q ? q.pembahasan : '';
  gambarOpsi(Object.fromEntries(HURUF.map(h => [h, { teks: q ? q['opsi_' + h.toLowerCase()] : '', poin: q ? q['poin_' + h.toLowerCase()] : '' }])));
  pesanSalah($('formSoal'), '');
  modal('modalSoal').show();
}
function gambarOpsi(o) {
  const tkp = $('sKategori').value === 'TKP';
  $('ketOpsi').textContent = tkp ? 'Isi kelima opsi dan bobotnya, 1 sampai 5.' : 'Isi kelima opsi, lalu pilih kunci jawabannya di kanan.';
  $('sOpsi').replaceChildren(...HURUF.map(h => {
    const teks = el('input', { class: 'form-control', 'aria-label': 'Opsi ' + h, 'data-teks': h });
    teks.value = o[h].teks;
    const nilai = tkp ? el('input', { class: 'form-control', type: 'number', min: 1, max: 5, 'aria-label': 'Bobot opsi ' + h, 'data-poin': h })
      : el('input', { class: 'form-check-input', type: 'radio', name: 'kunci', value: h, 'aria-label': 'Kunci ' + h });
    if (tkp) nilai.value = o[h].poin >= 1 && o[h].poin <= 5 ? o[h].poin : ''; else nilai.checked = Number(o[h].poin) === 5;
    return el('div', { class: 'opsi-edit' }, el('strong', {}, h), teks, nilai);
  }));
}
function bacaOpsi() {
  const kunci = $('sOpsi').querySelector('[name=kunci]:checked');
  return Object.fromEntries(HURUF.map(h => {
    const p = $('sOpsi').querySelector(`[data-poin=${h}]`);
    return [h, { teks: $('sOpsi').querySelector(`[data-teks=${h}]`).value, poin: p ? p.value : (kunci && kunci.value === h ? 5 : '') }];
  }));
}
$('formSoal').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget;
  jalankan(f, f.querySelector('[type=submit]'), 'Menyimpan...', async () => {
    const o = bacaOpsi(), kategori = $('sKategori').value;
    const s = { kategori, pertanyaan: $('sTanya').value, gambar_url: $('sGambar').value, pembahasan: $('sBahas').value, opsi: {}, poin: {} };
    if (gambarBaru !== undefined) s.gambar = gambarBaru;
    HURUF.forEach(h => { s.opsi[h] = o[h].teks; s.poin[h] = o[h].poin; });
    if (kategori !== 'TKP') s.kunci = HURUF.find(h => o[h].poin === 5) || '';
    if (sedangUbah) await admin('adminUbahSoal', { question_id: sedangUbah.question_id, soal: s });
    else await admin('adminImportSoal', { package_id: $('soalPaket').value, soal: [s] });
    modal('modalSoal').hide();
    kabar('Soal tersimpan.');
    MUAT.soal();
  });
};
// ---------- gambar soal ----------
const MAKS_GAMBAR = 700000; // di bawah KONFIG.MAKS_GAMBAR di Code.gs, supaya gambar per soal cepat dimuat di HP
// PNG dulu supaya garis tipis figural tetap tajam. WebP dan JPEG hanya kalau PNG terlalu besar.
const FORMAT_SOAL = [['image/png'], ['image/webp', 0.92], ['image/jpeg', 0.92]];
function pratinjauSoal(sumber) {
  $('sPratinjau').replaceChildren(...(sumber ? [gambarSoal(sumber, 'Pratinjau gambar soal')] : []));
  $('sHapusGambar').hidden = !sumber;
  $('sPilihGambar').textContent = sumber ? 'Ganti gambar' : 'Pilih gambar';
}
async function pakaiGambar(berkas) {
  pesanSalah($('formSoal'), '');
  try {
    gambarBaru = await siapkanGambar(berkas, MAKS_GAMBAR, FORMAT_SOAL);
    $('sGambar').value = '';
    pratinjauSoal(gambarBaru);
  } catch (e) { pesanSalah($('formSoal'), e.message); }
}
$('sPilihGambar').onclick = () => $('sBerkas').click();
$('sBerkas').onchange = e => { if (e.target.files[0]) pakaiGambar(e.target.files[0]); e.target.value = ''; };
$('sHapusGambar').onclick = () => { gambarBaru = ''; $('sGambar').value = ''; pratinjauSoal(null); };
$('modalSoal').addEventListener('paste', e => {
  const berkas = [...e.clipboardData.files].find(f => /^image\//.test(f.type));
  if (!berkas) return; // teks biasa tetap tertempel di kolomnya
  e.preventDefault();
  pakaiGambar(berkas);
});

/** Dialog konfirmasi dipakai bersama. aksi() dijalankan setelah admin menekan tombolnya. aman: bukan tindakan menghapus, jadi tombolnya biru. */
let aksiHapus = null;
function tanyaHapus(judul, isi, catatan, tombol, aksi, aman = false) {
  $('btnHapus').classList.toggle('btn-danger', !aman);
  $('btnHapus').classList.toggle('btn-utama', aman);
  $('judulHapus').textContent = judul;
  $('isiHapus').textContent = isi;
  $('catatanHapus').textContent = catatan;
  $('btnHapus').textContent = tombol;
  aksiHapus = aksi;
  pesanSalah($('modalHapus'), '');
  modal('modalHapus').show();
}
$('btnHapus').onclick = e => jalankan($('modalHapus'), e.currentTarget, 'Memproses...', async () => {
  await aksiHapus();
  modal('modalHapus').hide();
});
function bukaHapus(q) {
  tanyaHapus('Hapus soal ini?', q.pertanyaan.slice(0, 200), 'Soal yang dihapus tidak bisa dikembalikan.', 'Hapus soal', async () => {
    await admin('adminHapusSoal', { question_id: q.question_id });
    kabar('Soal dihapus.');
    MUAT.soal();
  });
}

// ---------- import ----------
const CONTOH = `[TWK]
Pancasila sebagai dasar negara disahkan pada tanggal?
A. 1 Juni 1945
B. 18 Agustus 1945
C. 17 Agustus 1945
D. 22 Juni 1945
E. 29 Mei 1945
ANSWER: B
PEMBAHASAN: Disahkan oleh PPKI pada 18 Agustus 1945.

[TIU]
2, 4, 8, 16, ...
A. 18
B. 20
C. 24
D. 32
E. 36
ANSWER: D

[TKP]
Atasan memberi tugas baru saat pekerjaanmu belum selesai. Sikapmu?
A. Mengerjakan sebisanya [3]
B. Menyusun prioritas lalu mengabari atasan [5]
C. Menolak tugas baru [1]
D. Meminta tambahan waktu [4]
E. Menunggu ditanya lagi [2]
PEMBAHASAN: Aspek yang dinilai adalah orientasi pada hasil.

[TIU]
GAMBAR: figural-01.png
Gambar manakah yang melanjutkan pola di atas?
ANSWER: C
PEMBAHASAN: Bentuk berputar 90 derajat searah jarum jam.`;
$('btnContoh').onclick = () => { if (!$('importTeks').value.trim()) $('importTeks').value = CONTOH; else $('importTeks').value += '\n\n' + CONTOH; pratinjau(); };
let jeda;
$('importTeks').oninput = () => { clearTimeout(jeda); jeda = setTimeout(pratinjau, 250); };
function pratinjau() {
  hasilParse = parseSoal($('importTeks').value);
  for (const s of hasilParse.filter(x => x.berkas)) {
    const g = berkasImport[s.berkas.toLowerCase()];
    if (!g) s.salah.push(`Berkas "${s.berkas}" belum dipilih`);
    else if (g.salah) s.salah.push(`Berkas "${s.berkas}": ${g.salah}`);
  }
  const salah = hasilParse.filter(s => s.salah.length).length, n = hasilParse.length;
  $('salahImport').hidden = true;
  $('btnImport').disabled = !n || salah > 0 || !$('importPaket').value;
  $('btnImport').textContent = n && !salah ? `Simpan ${n} soal` : 'Simpan soal';
  $('ringkasImport').textContent = !n ? 'Pratinjau soal muncul di sini.' : salah ? `${n} soal terbaca, ${salah} perlu diperbaiki.` : `${n} soal siap disimpan.`;
  $('pratinjau').replaceChildren(...hasilParse.map((s, i) => el('article', { class: 'pra' + (s.salah.length ? ' ada-salah' : '') },
    el('p', { class: 'teks' }, el('strong', {}, `${i + 1}. ${s.kategori || 'Tanpa kategori'}: `), s.pertanyaan || '(kosong)'),
    s.berkas && berkasImport[s.berkas.toLowerCase()]?.data && el('img', { class: 'gambar-pratinjau', src: berkasImport[s.berkas.toLowerCase()].data, alt: 'Gambar ' + s.berkas }),
    el('ol', { type: 'A' }, ...HURUF.filter(h => s.opsi[h] !== undefined).map(h => el('li', { value: HURUF.indexOf(h) + 1, class: h === s.kunci ? 'kunci' : null }, (s.opsi[h] || 'Gambar ' + h) + (s.poin[h] !== undefined ? ` (${s.poin[h]} poin)` : '') + (h === s.kunci ? ' (kunci)' : '')))),
    s.pembahasan && el('p', { class: 'teks' }, 'Pembahasan: ' + s.pembahasan),
    ...s.salah.map(x => el('p', { class: 'masalah' }, `${x}. Soal ini mulai di baris ${s.baris}.`)),
    ...s.catatan.map(x => el('p', {}, 'Catatan: ' + x + '.')))));
}
$('btnImport').onclick = async e => {
  const t = e.currentTarget, nama = $('importPaket').selectedOptions[0].textContent;
  t.disabled = true;
  t.textContent = 'Menyimpan...';
  try {
    const r = await admin('adminImportSoal', {
      package_id: $('importPaket').value,
      soal: hasilParse.map(({ kategori, pertanyaan, gambar_url, berkas, opsi, kunci, poin, pembahasan }) =>
        ({ kategori, pertanyaan, gambar_url, opsi, kunci, poin, pembahasan, gambar: berkas ? berkasImport[berkas.toLowerCase()].data : undefined }))
    });
    $('importTeks').value = '';
    $('importBerkas').value = '';
    berkasImport = {};
    $('ringkasBerkas').textContent = '';
    pratinjau();
    kabar(`${r.tersimpan} soal tersimpan di ${nama}.`);
  } catch (err) {
    pratinjau();
    $('salahImport').textContent = err.message;
    $('salahImport').hidden = false;
  }
};

/** Semua berkas yang dipilih disiapkan dulu, lalu pratinjau mencocokkannya dengan baris GAMBAR:. */
$('importBerkas').onchange = async e => {
  const daftar = [...e.target.files];
  berkasImport = {};
  $('ringkasBerkas').textContent = `Menyiapkan ${daftar.length} gambar...`;
  for (const f of daftar) {
    try { berkasImport[f.name.toLowerCase()] = { data: await siapkanGambar(f, MAKS_GAMBAR, FORMAT_SOAL) }; } catch (err) { berkasImport[f.name.toLowerCase()] = { salah: err.message }; }
  }
  $('ringkasBerkas').textContent = daftar.length ? `${daftar.length} gambar dipilih: ${daftar.map(f => f.name).join(', ')}.` : '';
  pratinjau();
};

// ---------- QRIS ----------
const MAKS_QRIS = 700000; // sama dengan KONFIG.MAKS_QRIS di Code.gs
const siapkanQris = berkas => siapkanGambar(berkas, MAKS_QRIS, [['image/jpeg', 0.85]]);
/** Memakai berkas asli kalau cukup kecil. Yang besar dikecilkan dan dicoba tiap format sampai muat dalam maks karakter. */
async function siapkanGambar(berkas, maks, format) {
  let g;
  try { g = await createImageBitmap(berkas); } catch { throw new Error('Gambar tidak bisa dibaca. Pakai JPG atau PNG.'); }
  if (/^image\/(jpeg|png|webp)$/.test(berkas.type) && berkas.size < maks * 0.74) {
    return new Promise((ok, gagal) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = () => gagal(new Error('Gambar tidak bisa dibaca. Pakai JPG atau PNG.'));
      r.readAsDataURL(berkas);
    });
  }
  const kanvas = el('canvas'), c = kanvas.getContext('2d');
  for (const sisi of [1600, 1200, 900]) {
    const skala = Math.min(1, sisi / Math.max(g.width, g.height));
    kanvas.width = Math.round(g.width * skala);
    kanvas.height = Math.round(g.height * skala);
    c.fillStyle = '#fff';
    c.fillRect(0, 0, kanvas.width, kanvas.height);
    c.drawImage(g, 0, 0, kanvas.width, kanvas.height);
    for (const [tipe, mutu] of format) {
      const hasil = kanvas.toDataURL(tipe, mutu);
      if (hasil.startsWith('data:' + tipe) && hasil.length <= maks) return hasil; // browser lama tanpa WebP membalas PNG
    }
  }
  throw new Error(`Gambar terlalu besar. Pakai gambar yang lebih kecil dari ${Math.round(maks * 0.74 / 1000)} KB.`);
}
function hapusQris() {
  tanyaHapus('Hapus QRIS?', 'Bagian bayar ikhlas akan hilang dari layar hasil peserta.', 'Kamu bisa mengunggah QRIS baru kapan saja.', 'Hapus QRIS', async () => {
    await admin('adminHapusQris');
    kabar('QRIS dihapus.');
    MUAT.qris();
  });
}
$('formQris').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget;
  jalankan(f, f.querySelector('button'), 'Menyimpan...', async () => {
    const berkas = $('qBerkas').files[0];
    if (!berkas) throw new Error('Pilih gambar QRIS dulu.');
    await admin('adminSimpanQris', { gambar: await siapkanQris(berkas) });
    f.reset();
    kabar('QRIS tersimpan.');
    MUAT.qris();
  });
};

// ---------- cara bayar paket member ----------
let gambarBayar = ''; // data URL yang dipilih tetapi belum disimpan
$('ketMidtrans').textContent = /sandbox/.test(window.KONFIG.SNAP_JS) ? 'Midtrans masih mode Sandbox, jadi pembayarannya hanya simulasi dan tidak ada uang yang masuk.' : 'Status lunas dikirim langsung oleh Midtrans.';
const pratinjauBayar = (gambar, ket) => gambar ? el('div', { class: 'mt-3' }, el('p', { class: 'mb-2' }, ket), el('img', { class: 'gambar-qris', src: gambar, alt: 'QRIS untuk paket member' }))
  : el('p', { class: 'kosong' }, 'Belum ada QRIS untuk paket member.');
async function pilihGambarBayar(ambil) {
  const f = $('formBayar');
  pesanSalah(f, '');
  try {
    gambarBayar = await ambil();
    $('byQris').checked = true;
    $('isiBayar').replaceChildren(pratinjauBayar(gambarBayar, 'Belum tersimpan. Pastikan QR-nya terbaca, lalu tekan Simpan pembayaran.'));
  } catch (e) { pesanSalah(f, e.message); }
}
$('byBerkas').onchange = e => { const berkas = e.target.files[0]; if (berkas) pilihGambarBayar(() => siapkanQris(berkas)); };
$('btnQrisSama').onclick = () => pilihGambarBayar(async () => {
  const { gambar } = await API.panggil('qris');
  if (!gambar.startsWith('data:')) throw new Error('QRIS bayar ikhlas belum pernah diunggah lewat panel ini. Pilih berkas gambarnya.');
  $('byBerkas').value = '';
  return gambar;
});
$('formBayar').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget, metode = f.elements.metode.value;
  jalankan(f, f.querySelector('[type=submit]'), 'Menyimpan...', async () => {
    await admin('adminSimpanBayar', { metode, ...(gambarBayar && { gambar: gambarBayar }) });
    $('byBerkas').value = '';
    kabar(metode === 'qris' ? 'Tersimpan. Paket member sekarang dibayar lewat QRIS kamu.' : 'Tersimpan. Paket member sekarang dibayar lewat Midtrans.');
    await MUAT.bayar();
  });
};

// ---------- transaksi ----------
const perluDisetujui = t => t.metode === 'qris' && t.status === 'pending' && Boolean(t.dikonfirmasi);
const pembeli = t => el('span', {}, t.nama, el('br'), el('small', {}, t.no_wa || t.email));
function putuskan(t, setuju) {
  const isi = `${t.nama} - ${namaPaket(t.package_id)}\nNominal ${rupiah(t.amount)}`;
  const jalan = async () => {
    await admin('adminPutuskanQris', { order_id: t.order_id, setuju });
    kabar(setuju ? `Pembayaran ${t.nama} disetujui dan kuotanya sudah ditambahkan.` : `Pembayaran ${t.nama} ditolak.`);
    MUAT.transaksi();
  };
  if (setuju) tanyaHapus('Uangnya sudah masuk?', isi, 'Kuota langsung ditambahkan dan persetujuan ini tidak bisa dibatalkan.', 'Ya, setujui', jalan, true);
  else tanyaHapus('Tolak pembayaran ini?', isi, 'Pembeli akan diberi tahu bahwa pembayarannya belum ditemukan, dan bisa mengirim konfirmasi ulang.', 'Tolak pembayaran', jalan);
}
async function sinkron(t) {
  kabar('Mengecek ' + t.order_id + ' ke Midtrans...');
  try {
    const r = await admin('adminSinkronTransaksi', { order_id: t.order_id });
    kabar(r.status === 'paid' ? `${t.order_id} sudah lunas.` : `${t.order_id} belum dibayar.`);
    MUAT.transaksi();
  } catch (e) { kabar(e.message); }
}
// Dihitung dulu, baru dihapus setelah admin melihat jumlahnya.
$('formBersih').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget, hari = $('bHari').value;
  jalankan(f, f.querySelector('[type=submit]'), 'Menghitung...', async () => {
    const n = await admin('adminHapusTamu', { hari, cek: true });
    if (!n.transaksi && !n.sesi && !n.hasil) return kabar(`Tidak ada data tamu yang lebih lama dari ${hari} hari.`);
    tanyaHapus('Hapus data tamu?', `${n.transaksi} transaksi kuis gratis, ${n.sesi} sesi ujian, dan ${n.hasil} nilai tamu yang lebih lama dari ${hari} hari.`,
      'Data yang dihapus tidak bisa dikembalikan.', 'Hapus data tamu', async () => {
        const r = await admin('adminHapusTamu', { hari });
        kabar(`Terhapus ${r.transaksi} transaksi, ${r.sesi} sesi, dan ${r.hasil} nilai tamu.`);
        MUAT.transaksi();
      });
  });
};
async function salinLink(t, tombol) {
  const url = new URL('ujian#' + t.access_token, location.href).href;
  try { await navigator.clipboard.writeText(url); tombol.textContent = 'Tersalin'; } catch { kabar('Link ujian: ' + url); }
}

tampil(Boolean(token()));
