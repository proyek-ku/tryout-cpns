const $ = id => document.getElementById(id);
const modal = id => bootstrap.Modal.getOrCreateInstance($(id));
const HURUF = ['A', 'B', 'C', 'D', 'E'];
const KUNCI_TOKEN = 'tryout.admin'; // sessionStorage: hilang saat tab ditutup
const JENIS = { guest: 'Kuis gratis (tamu)', ujian: 'Ujian khusus member', member: 'Paket kuota (member)' };
let paket = [], soal = [], sedangUbah = null, hasilParse = [];
let gambarBaru; // form soal: undefined = gambar tidak diubah, '' = dihapus, data URL = gambar baru
let berkasImport = {}; // gambar yang dipilih admin. Nama berkas huruf kecil -> { data } atau { salah }
let gambarWord = {}; // sama, tetapi dari dalam berkas Word yang diunggah
const gambarImport = nama => gambarWord[nama.toLowerCase()] || berkasImport[nama.toLowerCase()];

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
  const semula = tombol.textContent, dialog = wadah.closest('.modal');
  if (dialog) dialog.dataset.sibuk = '1';
  pesanSalah(wadah, '');
  tombol.disabled = true;
  tombol.textContent = tunggu;
  try { await aksi(); } catch (e) { pesanSalah(wadah, e.message); }
  if (dialog) delete dialog.dataset.sibuk;
  tombol.disabled = false;
  tombol.textContent = semula;
}
/** Dialog tidak bisa ditutup selagi menyimpan, supaya jawaban server tidak mendarat di dialog lain. */
document.querySelectorAll('.modal').forEach(m => m.addEventListener('hide.bs.modal', e => { if (m.dataset.sibuk) e.preventDefault(); }));
function tutup(id) {
  delete $(id).dataset.sibuk;
  modal(id).hide();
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
  document.querySelectorAll('.modal.show').forEach(m => tutup(m.id));
  tampil(false);
  pesanSalah($('formMasuk'), pesan);
}
function tampil(masuk) {
  $('formMasuk').hidden = masuk;
  $('panel').hidden = $('btnKeluar').hidden = $('btnProfil').hidden = !masuk;
  if (masuk) MUAT.paket().then(MUAT.transaksi).then(muatReset); // jumlah yang menunggu langsung terlihat di tab
}

// ---------- akun admin ----------
$('btnProfilMember').onclick = () => $('btnProfil').click();
$('btnProfil').onclick = async e => {
  const t = e.currentTarget, f = $('formProfil');
  t.disabled = true;
  try {
    const { username } = await admin('adminProfil');
    f.reset();
    pesanSalah(f, '');
    f.elements.username.value = username;
    modal('modalProfil').show();
  } catch (salah) { if (salah.kode !== 'LOGIN') kabar(salah.message); }
  t.disabled = false;
};
$('formProfil').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget, d = Object.fromEntries(new FormData(f));
  jalankan(f, f.querySelector('[type=submit]'), 'Menyimpan...', async () => {
    if (d.password_baru !== d.ulang) throw new Error('Password baru dan pengulangannya belum sama.');
    delete d.ulang;
    const r = await admin('adminSimpanProfil', d);
    sessionStorage.setItem(KUNCI_TOKEN, r.token); // token lama mati bersama username atau password lama
    tutup('modalProfil');
    f.reset();
    kabar(`Akun admin tersimpan. Masuk berikutnya memakai username ${r.username}${d.password_baru ? ' dan password baru' : ''}.`);
  });
};

// ---------- tab ----------
/** Di HP tiap baris menjadi kartu, dengan nama kolom dari data-label. */
function tabel(kepala, baris, kosong) {
  if (!baris.length) return el('p', { class: 'kosong' }, kosong);
  return el('table', { class: 'table tabel-skor tabel-kartu' },
    el('thead', {}, el('tr', {}, ...kepala.map(k => el('th', { scope: 'col' }, k)))),
    el('tbody', {}, ...baris.map(b => el('tr', {}, ...b.map((s, i) => {
      const sel = s instanceof HTMLTableCellElement ? s : el('td', {}, s instanceof Node ? s : String(s));
      if (kepala[i]) sel.dataset.label = kepala[i]; else sel.classList.add('aksi');
      return sel;
    })))));
}
const SEKALI_TAMPIL = 50, TANPA_CARI = 8;
/**
 * Daftar panjang dengan pencarian, saringan, dan "Tampilkan lebih banyak". Dibuat sekali per tab, jadi kata pencarian
 * bertahan saat datanya dimuat ulang.
 * teks(o) = tulisan yang bisa dicari. saring = { label, pilihan(data): [[nilai, tulisan]], cocok(o, nilai) }.
 * muat(ambil, pakai): pakai(data) hanya dipanggil untuk pemuatan terakhir, jadi jawaban yang terlambat diabaikan.
 * aksi dan batas = server hanya mengirim sejumlah data terbaru; kalau penuh, pencarian ikut dikirim ke server.
 */
function buatDaftar(id, { kepala, baris, teks, cari, kosong, saring, aksi, batas = Infinity, setelah = () => {} }) {
  let data = [], dariServer = null, sebanyak = SEKALI_TAMPIL, jeda, ke = 0, keMuat = 0;
  const kotak = el('input', { class: 'form-control', type: 'search', placeholder: cari, 'aria-label': 'Cari ' + cari.toLowerCase(), autocomplete: 'off' });
  const pilih = saring && el('select', { class: 'form-select', 'aria-label': saring.label });
  const alat = el('div', { class: 'alat-daftar', hidden: true }, kotak, pilih), info = el('p', { class: 'info-daftar', role: 'status' }), wadah = el('div');
  $(id).replaceChildren(alat, info, wadah);
  const kata = () => kotak.value.toLowerCase().split(/\s+/).filter(Boolean);
  function cocok() {
    const k = kata(), nilai = pilih ? pilih.value : '';
    return (dariServer || data).filter(o => {
      if (nilai && !saring.cocok(o, nilai)) return false;
      const t = teks(o).toLowerCase();
      return k.every(x => t.includes(x));
    });
  }
  function gambar() {
    const ada = cocok(), menyaring = kata().length || (pilih && pilih.value);
    alat.hidden = !menyaring && (saring ? !data.length : data.length <= TANPA_CARI);
    info.textContent = menyaring ? `${ada.length} ditemukan${!dariServer && data.length >= batas ? ` di antara ${data.length} data terbaru. Ketik kata pencarian untuk mencari di semua data` : ''}.` : data.length >= batas ? `${data.length} data terbaru. Pakai pencarian untuk data yang lebih lama.` : '';
    wadah.replaceChildren(tabel(kepala, ada.slice(0, sebanyak).map(baris), menyaring ? 'Tidak ada yang cocok. Coba kata lain atau hapus saringannya.' : kosong));
    if (ada.length > sebanyak) wadah.append(el('button', { type: 'button', class: 'btn btn-garis mt-3', onclick: () => { sebanyak += SEKALI_TAMPIL; gambar(); } }, `Tampilkan lebih banyak (${ada.length - sebanyak} lagi)`));
    setelah(ada);
  }
  function ubahSaringan() {
    clearTimeout(jeda);
    ke++; // jawaban pencarian sebelumnya tidak dipakai lagi
    dariServer = null;
    sebanyak = SEKALI_TAMPIL;
    gambar();
    if (data.length < batas || !kata().length) return;
    info.textContent = 'Mencari di semua data...';
    jeda = setTimeout(async () => {
      const ini = ke;
      try {
        const r = await admin(aksi, { cari: kotak.value });
        if (ini === ke) { dariServer = r; gambar(); }
      } catch (e) { if (ini === ke) info.textContent = e.message; }
    }, 500);
  }
  kotak.oninput = ubahSaringan;
  if (pilih) pilih.onchange = ubahSaringan;
  return {
    nilaiSaring: () => pilih ? pilih.value : '',
    cocok, gambar,
    async muat(ambil, pakai = () => {}) {
      const ini = ++keMuat;
      data = []; // kalau gagal dimuat, data lama tidak boleh tampil lagi
      dariServer = null;
      info.textContent = '';
      wadah.replaceChildren(el('p', { class: 'kosong' }, 'Memuat...'));
      try {
        const baru = await ambil();
        if (ini !== keMuat) return; // sudah dimuat ulang lagi, misalnya pindah kuis
        data = baru;
        pakai(baru);
      } catch (e) {
        if (ini !== keMuat) return;
        wadah.replaceChildren(el('p', { class: 'kosong' }, e.message));
        return;
      }
      if (pilih) {
        const lama = pilih.value;
        pilih.replaceChildren(el('option', { value: '' }, saring.label), ...saring.pilihan(data).map(([value, label]) => el('option', { value }, label)));
        if ([...pilih.options].some(o => o.value === lama)) pilih.value = lama;
      }
      ubahSaringan();
    }
  };
}
async function isi(id, ambil) {
  $(id).replaceChildren(el('p', { class: 'kosong' }, 'Memuat...'));
  try { $(id).replaceChildren(await ambil()); } catch (e) { $(id).replaceChildren(el('p', { class: 'kosong' }, e.message)); }
}
const tautan = (label, aksi) => el('button', { type: 'button', class: 'btn btn-link p-0', onclick: aksi }, label);
const BELUM_ADA_KUIS = 'Buat kuis gratis atau ujian khusus member dulu di tab Paket dan harga.';
const namaPaket = id => (paket.find(p => p.package_id === id) || {}).nama_paket || id;

const jumlahKategori = daftar => ['TWK', 'TIU', 'TKP'].map(k => `${k} ${daftar.filter(q => q.kategori === k).length}`).join(', ');
const aksiBaris = (...isi) => el('div', { class: 'aksi-baris' }, ...isi);
const kecil = teks => el('small', { class: 'd-block' }, teks);
const paketTransaksi = t => t.nama_paket || namaPaket(t.package_id);
const statusTransaksi = t => perluDisetujui(t) ? 'Menunggu persetujuan'
  : { paid: 'Lunas', pending: t.metode === 'qris' ? 'Belum dikonfirmasi' : 'Menunggu', expire: 'Kedaluwarsa', ditolak: 'Ditolak' }[t.status] || t.status;
const statusPromo = p => p.status !== 'aktif' ? 'Nonaktif' : p.berlaku_sampai && p.berlaku_sampai < new Date().toLocaleDateString('sv') ? 'Berakhir' // sv = yyyy-mm-dd waktu lokal
  : p.maks_pakai && p.terpakai >= p.maks_pakai ? 'Habis' : 'Aktif';
const paketPromo = p => !p.package_id ? 'Semua paket kuota' : paket.some(x => x.package_id === p.package_id) ? namaPaket(p.package_id) : PAKET_DIHAPUS;
const PAKET_DIHAPUS = 'Paket yang sudah dihapus';
const terpilih = new Set(); // question_id yang dicentang di tab Soal

const DAFTAR = {
  paket: buatDaftar('isiPaket', {
    kepala: ['Nama', 'Jenis', 'Harga', 'Kuota', 'Durasi', 'Passing Grade TWK / TIU / TKP', 'Status', ''],
    cari: 'Nama paket', teks: p => p.nama_paket + ' ' + JENIS[p.tipe], kosong: 'Belum ada paket. Tambahkan paket pertama.',
    baris: p => [
      el('strong', {}, p.nama_paket), JENIS[p.tipe] || p.tipe, p.tipe !== 'member' && p.harga ? el('span', {}, rupiah(p.harga), el('small', { class: 'd-block gagal' }, 'Belum tampil, harus 0')) : rupiah(p.harga),
      ...(p.tipe === 'member' ? [p.jumlah_kuota, '-', '-'] : ['-', el('span', {}, p.durasi_menit + ' menit', p.kocok && kecil('Dikocok: ' + p.kocok.split(' ').map(k => k === 'OPSI' ? 'pilihan' : k).join(', '))),
        el('span', {}, `${p.passing_twk} / ${p.passing_tiu} / ${p.passing_tkp}`, ...periksaPaket(p).map(x => el('small', { class: 'd-block perhatian' }, x.singkat)))]),
      p.status === 'aktif' ? el('td', { class: 'lulus' }, 'Aktif') : 'Nonaktif', aksiBaris(tautan('Ubah', () => bukaPaket(p)), tautan('Hapus', () => hapusPaket(p)))
    ]
  }),
  promo: buatDaftar('isiPromo', {
    kepala: ['Kode', 'Potongan', 'Berlaku untuk', 'Terpakai', 'Sampai', 'Status', ''],
    cari: 'Kode atau paket', teks: p => p.kode + ' ' + paketPromo(p), kosong: 'Belum ada kode promo. Tambahkan kode pertama.',
    baris: p => [
      el('strong', {}, p.kode), p.jenis === 'persen' ? p.besar + '%' : rupiah(p.besar), paketPromo(p),
      p.maks_pakai ? `${p.terpakai} dari ${p.maks_pakai}` : String(p.terpakai),
      p.berlaku_sampai ? new Date(p.berlaku_sampai + 'T00:00').toLocaleDateString('id-ID', { dateStyle: 'medium' }) : 'Tanpa batas',
      el('td', { class: statusPromo(p) === 'Aktif' ? 'lulus' : '' }, statusPromo(p)), aksiBaris(tautan('Ubah', () => bukaPromo(p)), tautan('Hapus', () => hapusPromo(p)))
    ]
  }),
  soal: buatDaftar('isiSoal', {
    kepala: ['Soal', 'Pertanyaan', 'Kunci', ''],
    cari: 'Isi soal, opsi, atau pembahasan', kosong: 'Kuis ini belum punya soal. Pakai Import soal untuk memasukkan banyak sekaligus.',
    teks: q => [q.pertanyaan, q.grup, q.pembahasan, ...HURUF.map(h => q['opsi_' + h.toLowerCase()])].join(' '),
    // Nilai saringan: "TIU" untuk satu bagian, "TIU/Verbal Analogi" untuk satu grup, "TIU/" untuk yang belum bergrup.
    saring: {
      label: 'Semua soal', cocok: (q, n) => n.includes('/') ? `${q.kategori}/${q.grup || ''}` === n : q.kategori === n,
      pilihan: data => ['TWK', 'TIU', 'TKP'].flatMap(k => {
        const bagian = data.filter(q => q.kategori === k), grup = [...new Set(bagian.map(q => q.grup || ''))].sort((a, b) => !a - !b || a.localeCompare(b));
        if (!bagian.length) return [];
        return [[k, `${k} (${bagian.length})`], ...(grup.length > 1 || grup[0] ? grup.map(g => [`${k}/${g}`, `\u00a0\u00a0${k}: ${g || 'Belum ada grup'} (${bagian.filter(q => (q.grup || '') === g).length})`]) : [])];
      })
    },
    baris: q => {
      const centang = el('input', { type: 'checkbox', class: 'form-check-input', onchange: e => { terpilih[e.target.checked ? 'add' : 'delete'](q.question_id); alatSoal(); } });
      centang.checked = terpilih.has(q.question_id);
      return [
        el('label', { class: 'centang-soal' }, centang, `${soal.indexOf(q) + 1}. ${q.kategori}`), el('td', { class: 'penuh' }, el('span', { class: 'potong' }, q.pertanyaan), (q.grup || q.gambar_url) && kecil([q.grup, q.gambar_url && 'Bergambar'].filter(Boolean).join(', '))),
        q.kategori === 'TKP' ? 'Bobot ' + HURUF.map(h => q['poin_' + h.toLowerCase()]).join('-') : HURUF.find(h => q['poin_' + h.toLowerCase()] === 5) || '-',
        aksiBaris(tautan('Ubah', () => bukaSoal(q)), tautan('Hapus', () => hapusSoal([q])))
      ];
    },
    setelah: () => alatSoal()
  }),
  transaksi: buatDaftar('isiTransaksi', {
    kepala: ['Pembeli', 'Waktu', 'Paket', 'Jumlah', 'Status', ''], aksi: 'adminTransaksi', batas: 500,
    cari: 'Nama, email, WhatsApp, atau nomor pesanan', kosong: 'Belum ada transaksi.',
    teks: t => [t.nama, t.email, t.no_wa, t.order_id, paketTransaksi(t), t.kode_promo].join(' '),
    saring: { label: 'Semua status', pilihan: data => [...new Set(data.map(statusTransaksi))].map(s => [s, s]), cocok: (t, s) => statusTransaksi(t) === s },
    baris: t => [
      pembeli(t), tanggal(t.created_at), paketTransaksi(t),
      el('span', {}, rupiah(t.amount), t.metode === 'qris' && kecil('QRIS'), t.metode === 'manual' && kecil('Manual, transfer atau tunai'), t.kode_promo && kecil(`Promo ${t.kode_promo}, hemat ${rupiah(t.potongan)}`)),
      el('td', { class: t.status === 'paid' ? 'lulus' : '' }, statusTransaksi(t)),
      aksiBaris(t.metode === 'qris' ? t.status !== 'paid' && !perluDisetujui(t) && tautan('Setujui', () => putuskan(t, true))
        : t.status !== 'paid' ? !t.metode && tautan('Cek ke Midtrans', () => sinkron(t)) : t.access_token && tautan('Salin link ujian', e => salinLink(t, e.currentTarget)),
      tautan('Ubah', () => bukaTransaksi(t)), tautan('Hapus', () => hapusTransaksi(t)))
    ]
  }),
  hasil: buatDaftar('isiHasil', {
    kepala: ['Nama', 'Selesai', 'Kuis', 'TWK', 'TIU', 'TKP', 'Total', 'Hasil', ''], aksi: 'adminHasil', batas: 1000,
    cari: 'Nama peserta atau kuis', teks: r => [r.nama, r.nama_paket, r.status_lulus].join(' '), kosong: 'Belum ada peserta yang menyelesaikan ujian.',
    saring: { label: 'Semua kuis', pilihan: data => [...new Map([...paket.filter(p => p.tipe !== 'member'), ...data.filter(r => r.package_id)].map(x => [x.package_id, x.nama_paket || x.package_id]))], cocok: (r, id) => r.package_id === id },
    baris: r => [
      el('span', {}, el('strong', {}, r.nama), r.diubah && el('small', { class: 'd-block perhatian' }, 'Diubah admin ' + tanggal(r.diubah))), tanggal(r.waktu_selesai), r.nama_paket,
      ...bagianNilai(r).map(b => el('span', { class: b.tercapai === false ? 'gagal' : '' }, b.skor, b.kkm !== null && el('small', { class: 'd-block fw-normal text-nowrap' }, 'Passing Grade ' + b.kkm))), r.total_skor,
      el('td', { class: r.status_lulus === 'Lulus' ? 'lulus' : 'gagal' }, r.status_lulus),
      aksiBaris(tautan('Ubah', () => bukaHasil(r)), tautan('Hitung ulang', () => hitungUlang(r)), tautan('Hapus', () => hapusHasil(r)))
    ],
    setelah: () => { $('btnHitungUlang').hidden = !DAFTAR.hasil?.nilaiSaring(); }
  }),
  member: buatDaftar('isiMember', {
    kepala: ['Nama', 'WhatsApp', 'Kuota', 'Paket terakhir', 'Terdaftar', ''], aksi: 'adminMember', batas: 1000,
    cari: 'Nama, email, atau WhatsApp', teks: m => [m.nama, m.email, m.no_wa].join(' '), kosong: 'Belum ada member. Tambahkan sendiri, atau tunggu peserta mendaftar.',
    baris: m => [
      el('span', {}, el('strong', {}, m.nama), kecil(m.email)), m.no_wa || '-', m.kuota_tryout, m.paket_aktif || '-', tanggal(m.created_at),
      aksiBaris(tautan('Ubah', () => bukaMember(m)), tautan('Kirim link reset', () => bukaLink(m)), tautan('Setel password', () => bukaSandi(m)), tautan('Hapus', () => hapusMember(m)))
    ]
  })
};

const MUAT = {
  bayar: () => isi('isiBayar', async () => {
    const r = await admin('adminBayar');
    $(r.metode === 'qris' ? 'byQris' : 'byMidtrans').checked = true;
    gambarBayar = teksBayar = '';
    if (!r.gambar || r.nominal_otomatis) return pratinjauBayar(r.gambar, 'QRIS paket yang tersimpan.', r.gambar && `Nominal otomatis aktif untuk ${r.merchant || 'QRIS ini'}. Pembeli tidak perlu mengetik jumlahnya, termasuk kalau memakai promo.`);
    // Gambar dari versi lama belum disertai isi QR-nya, jadi dibaca sekarang dan tinggal disimpan.
    teksBayar = await bacaQr(r.gambar);
    return pratinjauBayar(r.gambar, 'QRIS paket yang tersimpan.', teksBayar ? 'QR ini bisa memakai nominal otomatis. Tekan Simpan pembayaran untuk mengaktifkannya.' : QR_TAK_TERBACA, !teksBayar);
  }),
  kontak: () => admin('adminKontak').then(tampilKontak).catch(e => pesanSalah($('formKontak'), e.message)),
  acc: () => isi('isiAcc', async () => tampilAcc(await admin('adminKabar'))),
  qris: () => isi('isiQris', async () => {
    const { gambar } = await API.panggil('qris');
    $('formQris').querySelector('[type=submit]').textContent = gambar ? 'Ganti QRIS' : 'Simpan QRIS';
    return gambar ? el('div', {}, el('p', {}, 'Yang tampil sekarang. Coba pindai dengan HP untuk memastikan nama dan QR-nya terbaca.'),
      el('img', { class: 'gambar-qris', src: gambar, alt: 'QRIS yang tampil ke peserta', referrerpolicy: 'no-referrer' }),
      el('button', { type: 'button', class: 'btn btn-outline-danger', onclick: hapusQris }, 'Hapus QRIS'))
      : el('p', { class: 'kosong' }, 'Belum ada QRIS. Bagian bayar ikhlas tersembunyi sampai gambarnya dipasang.');
  }),
  paket: () => DAFTAR.paket.muat(async () => {
    paket = await admin('adminPaket');
    isiPilihan();
    return paket;
  }),
  promo: () => DAFTAR.promo.muat(() => admin('adminPromo')),
  soal: async () => {
    const id = $('soalPaket').value;
    $('jumlahSoal').textContent = id ? '' : BELUM_ADA_KUIS;
    terpilih.clear();
    soal = [];
    alatSoal();
    await DAFTAR.soal.muat(async () => id ? admin('adminSoal', { package_id: id }) : [], baru => {
      soal = baru;
      if (soal.length) $('jumlahSoal').textContent = `${soal.length} soal: ${jumlahKategori(soal)}. Susunan SKD resmi: 30, 35, 45.`;
    });
  },
  import: () => { pratinjau(); soalSudahAda(); },
  transaksi: () => DAFTAR.transaksi.muat(() => admin('adminTransaksi'), daftar => {
    const menunggu = daftar.filter(perluDisetujui);
    document.querySelector('[data-muat=transaksi]').textContent = 'Transaksi' + (menunggu.length ? ` (${menunggu.length})` : '');
    $('isiMenunggu').hidden = !menunggu.length;
    $('isiMenunggu').replaceChildren(el('h2', { class: 'h4' }, 'Menunggu persetujuan kamu'),
      el('p', {}, 'Cari nominal yang sama persis di riwayat aplikasi QRIS kamu. Jangan menyetujui hanya dari tangkapan layar pembeli.'),
      tabel(['Pembeli', 'Dikonfirmasi', 'Paket', 'Nominal', ''], [...menunggu].reverse().map(t => [
        pembeli(t), tanggal(t.dikonfirmasi), paketTransaksi(t), el('strong', { class: 'nominal' }, rupiah(t.amount)),
        el('div', { class: 'd-flex gap-2' }, el('button', { type: 'button', class: 'btn btn-utama', onclick: () => putuskan(t, true) }, 'Setujui'), el('button', { type: 'button', class: 'btn btn-garis', onclick: () => putuskan(t, false) }, 'Tolak'))
      ])), el('h2', { class: 'h4 mt-5' }, 'Semua transaksi'));
  }),
  hasil: () => {
    const s = $('huPaket'), lama = s.value;
    s.replaceChildren(el('option', { value: '' }, 'Semua kuis'), ...paket.filter(p => p.tipe !== 'member').map(p => el('option', { value: p.package_id }, p.nama_paket)));
    s.value = [...s.options].some(o => o.value === lama) ? lama : '';
    return DAFTAR.hasil.muat(() => admin('adminHasil'));
  },
  member: () => { muatReset(); return DAFTAR.member.muat(() => admin('adminMember')); }
};
document.querySelectorAll('[data-muat]').forEach(b => b.addEventListener('shown.bs.tab', () => { kabar(''); MUAT[b.dataset.muat](); if (b.dataset.muat === 'qris') { MUAT.bayar(); MUAT.acc(); MUAT.kontak(); } }));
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
  gambarPeringatan();
}
const pilihanKocok = () => [...document.querySelectorAll('#formPaket .kocok input')];
$('btnKocokSemua').onclick = () => { const semua = pilihanKocok(), isi = !semua.every(x => x.checked); semua.forEach(x => { x.checked = isi; }); tulisanKocok(); };
const tulisanKocok = () => { $('btnKocokSemua').textContent = pilihanKocok().every(x => x.checked) ? 'Hapus semua centang' : 'Centang semua'; };
pilihanKocok().forEach(x => { x.onchange = tulisanKocok; });
const periksaPaket = p => peringatanPaket({ tipe: p.tipe, soal: p.soal, durasi: Number(p.durasi_menit), kkm: { TWK: Number(p.passing_twk), TIU: Number(p.passing_tiu), TKP: Number(p.passing_tkp) } });
const SOAL_KOSONG = { TWK: 0, TIU: 0, TKP: 0 };
/** Hanya mengingatkan. Paket tetap bisa disimpan. */
function gambarPeringatan() {
  const f = $('formPaket').elements, soal = sedangUbah ? sedangUbah.soal : SOAL_KOSONG;
  const p = { soal, ...Object.fromEntries(Object.keys(BAWAAN).map(k => [k, f[k].value])) };
  $('peringatanPaket').replaceChildren(...periksaPaket(p).map(x => el('li', {}, x.lengkap)));
}
['pDurasi', 'pTwk', 'pTiu', 'pTkp'].forEach(id => $(id).addEventListener('input', gambarPeringatan));
$('btnStandar').onclick = () => {
  const ada = sedangUbah && sedangUbah.soal, kosong = !ada || !(ada.TWK + ada.TIU + ada.TKP), jumlah = kosong ? STANDAR_SKD.soal : ada, kkm = kkmStandar(jumlah);
  $('pTwk').value = kkm.TWK;
  $('pTiu').value = kkm.TIU;
  $('pTkp').value = kkm.TKP;
  const penuh = Object.keys(jumlah).every(k => jumlah[k] === STANDAR_SKD.soal[k]);
  if (penuh) $('pDurasi').value = STANDAR_SKD.menit;
  $('ketStandar').textContent = kosong ? 'Paket ini belum punya soal, jadi dipakai angka resmi untuk 30/35/45 soal.' : penuh ? 'Diisi dengan angka resmi SKD 2026.' : `Dihitung sebanding dari ${jumlah.TWK}/${jumlah.TIU}/${jumlah.TKP} soal.`;
  gambarPeringatan();
};
function hapusPaket(p) {
  if (p.status === 'aktif') return kabar(`${p.nama_paket} masih aktif. Ubah statusnya menjadi Nonaktif dulu, baru bisa dihapus.`);
  const n = p.soal ? p.soal.TWK + p.soal.TIU + p.soal.TKP : 0;
  tanyaHapus(`Hapus ${p.nama_paket}?`, p.tipe === 'member' ? 'Paket ini tidak bisa dibeli lagi. Kuota yang sudah dimiliki member tetap ada.' : `${n} soal di paket ini beserta gambarnya ikut terhapus, dan pembahasannya tidak bisa dibuka lagi.${p.tipe === 'guest' ? ' Tautan kuis yang belum dibuka peserta juga tidak berlaku lagi.' : ''}`,
    `${p.tipe === 'member' ? 'Transaksi' : 'Nilai peserta'} lama tetap tersimpan dengan nama paketnya. Paket yang dihapus tidak bisa dikembalikan.`, 'Hapus paket', async () => {
      await admin('adminHapusPaket', { package_id: p.package_id });
      kabar(`Paket ${p.nama_paket} dihapus.`);
      MUAT.paket();
    });
}
$('btnPaketBaru').onclick = () => bukaPaket(null);
function bukaPaket(p) {
  sedangUbah = p;
  $('judulPaket').textContent = p ? 'Ubah paket' : 'Tambah paket';
  for (const [k, v] of Object.entries(BAWAAN)) $('formPaket').elements[k].value = p ? p[k] : v;
  pilihanKocok().forEach(x => { x.checked = Boolean(p && p.kocok) && p.kocok.split(' ').includes(x.value); });
  tulisanKocok();
  $('ketStandar').textContent = '';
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
    d.kocok = pilihanKocok().filter(x => x.checked).map(x => x.value);
    if (sedangUbah) d.package_id = sedangUbah.package_id;
    await admin('adminSimpanPaket', { paket: d });
    tutup('modalPaket');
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
    ...paket.filter(x => x.tipe === 'member').map(x => el('option', { value: x.package_id }, `${x.nama_paket} (${rupiah(x.harga)})`)),
    ...(p && paketPromo(p) === PAKET_DIHAPUS ? [el('option', { value: p.package_id }, PAKET_DIHAPUS)] : [])); // tanpa ini pilihannya jatuh ke "Semua paket kuota"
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
    tutup('modalPromo');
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
  $('sGrup').value = q ? q.grup || '' : '';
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
    const s = { kategori, grup: $('sGrup').value, pertanyaan: $('sTanya').value, gambar_url: $('sGambar').value, pembahasan: $('sBahas').value, opsi: {}, poin: {} };
    if (gambarBaru !== undefined) s.gambar = gambarBaru;
    HURUF.forEach(h => { s.opsi[h] = o[h].teks; s.poin[h] = o[h].poin; });
    if (kategori !== 'TKP') s.kunci = HURUF.find(h => o[h].poin === 5) || '';
    if (sedangUbah) await admin('adminUbahSoal', { question_id: sedangUbah.question_id, soal: s });
    else await admin('adminImportSoal', { package_id: $('soalPaket').value, soal: [s] });
    tutup('modalSoal');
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
  tutup('modalHapus');
});
function hapusSoal(daftar) {
  const satu = daftar.length === 1;
  tanyaHapus(satu ? 'Hapus soal ini?' : `Hapus ${daftar.length} soal?`, satu ? daftar[0].pertanyaan.slice(0, 200) : `Dari ${namaPaket(daftar[0].package_id)}: ${jumlahKategori(daftar)}, beserta gambarnya.`,
    'Soal yang dihapus tidak bisa dikembalikan. Nilai peserta tetap ada, tetapi nilai yang memuat soal ini tidak bisa dihitung ulang.', satu ? 'Hapus soal' : `Hapus ${daftar.length} soal`, async () => {
      const r = await admin('adminHapusSoal', satu ? { question_id: daftar[0].question_id } : { question_ids: daftar.map(q => q.question_id) });
      kabar(`${r.terhapus} soal dihapus.`);
      MUAT.soal();
    });
}
const soalTerpilih = () => soal.filter(q => terpilih.has(q.question_id));
function alatSoal() {
  const tampil = DAFTAR.soal ? DAFTAR.soal.cocok() : [], semua = tampil.length > 0 && tampil.every(q => terpilih.has(q.question_id)), n = soalTerpilih().length;
  $('alatSoal').hidden = !soal.length;
  $('btnPilihSoal').textContent = semua ? 'Batal pilih' : `Pilih semua (${tampil.length})`;
  $('btnPilihSoal').disabled = !tampil.length;
  $('btnHapusSoal').textContent = n ? `Hapus ${n} soal` : 'Hapus terpilih';
  $('btnHapusSoal').disabled = $('btnGrupSoal').disabled = $('btnSalinSoal').disabled = !n;
  $('daftarGrup').replaceChildren(...[...new Set(soal.map(q => q.grup).filter(Boolean))].sort().map(g => el('option', { value: g })));
}
$('btnPilihSoal').onclick = () => {
  const tampil = DAFTAR.soal.cocok(), semua = tampil.every(q => terpilih.has(q.question_id));
  tampil.forEach(q => terpilih[semua ? 'delete' : 'add'](q.question_id));
  DAFTAR.soal.gambar();
};
$('btnHapusSoal').onclick = () => hapusSoal(soalTerpilih());
/** Nama grup yang sama di semua soal ini, atau ''. */
const grupSama = daftar => new Set(daftar.map(q => q.grup || '')).size === 1 ? daftar[0].grup || '' : '';
$('btnGrupSoal').onclick = () => {
  const daftar = soalTerpilih();
  $('judulGrup').textContent = `Atur grup ${daftar.length} soal`;
  $('gNama').value = grupSama(daftar);
  pesanSalah($('formGrup'), '');
  modal('modalGrup').show();
};
$('formGrup').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget, grup = $('gNama').value.trim();
  jalankan(f, f.querySelector('[type=submit]'), 'Menyimpan...', async () => {
    const r = await admin('adminGrupSoal', { question_ids: soalTerpilih().map(q => q.question_id), grup });
    tutup('modalGrup');
    kabar(grup ? `${r.diubah} soal masuk ke grup ${grup}.` : `Grup di ${r.diubah} soal dihapus.`);
    MUAT.soal();
  });
};
$('btnSalinSoal').onclick = () => {
  const daftar = soalTerpilih(), grup = grupSama(daftar), bagian = new Set(daftar.map(q => q.kategori));
  $('judulSalin').textContent = `Salin ${daftar.length} soal`;
  $('ketSalin').textContent = `${jumlahKategori(daftar)}. Soal di kuis ini tetap ada.`;
  $('cTujuan').replaceChildren(el('option', { value: '' }, 'Kuis baru'), ...paket.filter(p => p.tipe !== 'member' && p.package_id !== $('soalPaket').value).map(p => el('option', { value: p.package_id }, `${p.nama_paket} - ${JENIS[p.tipe]}`)));
  $('cNama').value = 'Latihan ' + (grup || (bagian.size === 1 ? [...bagian][0] : 'Khusus'));
  $('cBaru').hidden = false;
  pesanSalah($('formSalin'), '');
  modal('modalSalin').show();
};
$('cTujuan').onchange = () => { $('cBaru').hidden = Boolean($('cTujuan').value); };
let kuisSalinan = null; // kuis baru yang sudah dibuat tetapi soalnya gagal disalin, supaya percobaan ulang tidak membuat kuis kedua
$('formSalin').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget, daftar = soalTerpilih();
  jalankan(f, f.querySelector('[type=submit]'), 'Menyalin...', async () => {
    let tujuan = $('cTujuan').value, nama = $('cTujuan').selectedOptions[0].textContent;
    if (!tujuan) {
      nama = $('cNama').value.trim();
      if (!kuisSalinan || kuisSalinan.nama !== nama) {
        const n = Object.fromEntries(BAGIAN.map(k => [k, daftar.filter(q => q.kategori === k).length])), kkm = kkmStandar(n);
        const r = await admin('adminSimpanPaket', { paket: { nama_paket: nama, tipe: $('cTipe').value, harga: 0, jumlah_kuota: 1, status: 'nonaktif', kocok: [],
          durasi_menit: Math.max(5, Math.ceil(daftar.length * STANDAR_SKD.menit / 110)), passing_twk: kkm.TWK, passing_tiu: kkm.TIU, passing_tkp: kkm.TKP } });
        kuisSalinan = { nama, id: r.package_id };
      }
      tujuan = kuisSalinan.id;
    }
    const r = await admin('adminSalinSoal', { question_ids: daftar.map(q => q.question_id), package_id: tujuan });
    kuisSalinan = null;
    tutup('modalSalin');
    terpilih.clear();
    kabar(`${r.tersalin} soal disalin ke ${nama}.`);
    paket = await admin('adminPaket').catch(() => paket);
    isiPilihan();
    DAFTAR.soal.gambar();
  });
};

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
    const g = gambarImport(s.berkas);
    if (!g) s.salah.push(`Berkas "${s.berkas}" belum dipilih`);
    else if (g.salah) s.salah.push(`Berkas "${s.berkas}": ${g.salah}`);
  }
  const salah = hasilParse.filter(s => s.salah.length).length, n = hasilParse.length;
  $('salahImport').hidden = true;
  $('btnImport').disabled = !n || salah > 0 || !$('importPaket').value;
  $('btnImport').textContent = n && !salah ? `Simpan ${n} soal` : 'Simpan soal';
  $('ringkasImport').textContent = !n ? 'Pratinjau soal muncul di sini.' : salah ? `${n} soal terbaca, ${salah} perlu diperbaiki.` : `${n} soal siap disimpan.`;
  $('pratinjau').replaceChildren(...hasilParse.map((s, i) => el('article', { class: 'pra' + (s.salah.length ? ' ada-salah' : '') },
    el('p', { class: 'teks' }, el('strong', {}, `${i + 1}. ${s.kategori || 'Tanpa kategori'}${s.grup ? ', ' + s.grup : ''}: `), s.pertanyaan || '(kosong)'),
    s.berkas && gambarImport(s.berkas)?.data && el('img', { class: 'gambar-pratinjau', src: gambarImport(s.berkas).data, alt: 'Gambar ' + s.berkas }),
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
      soal: hasilParse.map(({ kategori, grup, pertanyaan, gambar_url, berkas, opsi, kunci, poin, pembahasan }) =>
        ({ kategori, grup, pertanyaan, gambar_url, opsi, kunci, poin, pembahasan, gambar: berkas ? gambarImport(berkas).data : undefined }))
    });
    $('importTeks').value = '';
    $('importBerkas').value = '';
    $('importWord').value = '';
    berkasImport = {};
    gambarWord = {};
    teksWord = '';
    $('ringkasBerkas').textContent = $('ringkasWord').textContent = '';
    catatanWord([]);
    pratinjau();
    paket = await admin('adminPaket').catch(() => paket); // jumlah soal di peringatan ikut benar
    soalSudahAda();
    kabar(`${r.tersimpan} soal tersimpan di ${nama}.`);
  } catch (err) {
    pratinjau();
    $('salahImport').textContent = err.message;
    $('salahImport').hidden = false;
  }
};

/** Import selalu menambah, jadi admin diingatkan kalau kuisnya sudah berisi. */
function soalSudahAda() {
  const p = paket.find(x => x.package_id === $('importPaket').value), n = p ? p.soal.TWK + p.soal.TIU + p.soal.TKP : 0;
  $('importSudah').hidden = !n;
  $('importSudah').textContent = `Kuis ini sudah berisi ${n} soal. Soal yang diimport ditambahkan, bukan menggantikan.`;
}
$('importPaket').addEventListener('change', soalSudahAda);
let teksWord = ''; // isi kotak yang terakhir berasal dari berkas, untuk tahu apakah ada ketikan admin yang akan tertimpa
function catatanWord(daftar) {
  $('catatanWord').hidden = !daftar.length;
  $('catatanWord').replaceChildren(...daftar.map(x => el('li', {}, x + '.')));
}
async function muatBerkasSoal(berkas) {
  $('ringkasWord').textContent = `Membaca ${berkas.name}...`;
  catatanWord([]);
  try {
    const r = await bacaBerkasSoal(berkas), siap = {};
    for (const [i, g] of r.gambar.entries()) {
      $('ringkasWord').textContent = `Menyiapkan gambar ${i + 1} dari ${r.gambar.length}...`;
      try { siap[g.nama] = { data: await siapkanGambar(await r.siapkan(g.bagian), MAKS_GAMBAR, FORMAT_SOAL) }; } catch (e) { siap[g.nama] = { salah: e.message }; }
    }
    gambarWord = siap;
    $('importTeks').value = teksWord = r.teks;
    pratinjau();
    $('ringkasWord').textContent = `${berkas.name}: ${hasilParse.length} soal terbaca (${jumlahKategori(hasilParse)})${r.gambar.length ? `, ${r.gambar.length} soal bergambar` : ''}. Periksa pratinjaunya, lalu tekan Simpan.`;
    catatanWord(r.catatan);
  } catch (e) {
    $('ringkasWord').textContent = e.message;
  }
}
$('importWord').onchange = e => {
  const berkas = e.target.files[0], isi = $('importTeks').value.trim();
  e.target.value = ''; // berkas yang sama bisa dipilih lagi setelah diperbaiki
  if (!berkas) return;
  if (isi && isi !== teksWord.trim()) tanyaHapus('Ganti isi kotak soal?', 'Kotak soal berisi tulisan yang belum disimpan.', `Isinya diganti dengan soal dari ${berkas.name}.`, 'Ganti', () => { muatBerkasSoal(berkas); });
  else muatBerkasSoal(berkas);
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
let teksBayar = ''; // isi QR dari gambar yang sedang tampil, dikirim supaya nominal bisa terisi otomatis
let gambarBayar = ''; // data URL yang dipilih tetapi belum disimpan
$('ketMidtrans').textContent = /sandbox/.test(window.KONFIG.SNAP_JS) ? 'Midtrans masih mode Sandbox, jadi pembayarannya hanya simulasi dan tidak ada uang yang masuk.' : 'Status lunas dikirim langsung oleh Midtrans.';
const pratinjauBayar = (gambar, ket, nominal, masalah) => gambar ? el('div', { class: 'mt-3' }, el('p', { class: 'mb-2' }, ket), el('img', { class: 'gambar-qris', src: gambar, alt: 'QRIS untuk paket member' }),
  nominal && el('p', { class: 'mb-0 ' + (masalah ? 'perhatian' : 'fw-bold') }, nominal))
  : el('p', { class: 'kosong' }, 'Belum ada QRIS untuk paket member.');
const QR_TAK_TERBACA = 'QR-nya tidak terbaca otomatis, jadi pembeli mengetik nominalnya sendiri. Coba unggah gambar QRIS yang lebih jelas atau dipotong pas di kotak QR.';
/** Isi kode QR dari gambar, atau '' kalau bukan QRIS atau tidak terbaca. Server memeriksanya lagi. */
async function bacaQr(gambar) {
  try {
    await muatSkrip('assets/pustaka/jsqr-1.4.0.js');
    const img = el('img', { src: gambar });
    await img.decode();
    // Poster QRIS sering besar dengan QR kecil di tengah, jadi dicoba beberapa ukuran.
    for (const sisi of [1000, 1600, 600]) {
      const skala = Math.min(1, sisi / Math.max(img.naturalWidth, img.naturalHeight));
      const k = el('canvas', { width: Math.round(img.naturalWidth * skala), height: Math.round(img.naturalHeight * skala) }), c = k.getContext('2d', { willReadFrequently: true });
      c.fillStyle = '#fff';
      c.fillRect(0, 0, k.width, k.height);
      c.drawImage(img, 0, 0, k.width, k.height);
      const hasil = window.jsQR(c.getImageData(0, 0, k.width, k.height).data, k.width, k.height);
      if (hasil && hasil.data.startsWith('000201')) return hasil.data;
    }
  } catch { /* pustaka atau gambar gagal dimuat: QRIS tetap bisa dipakai tanpa nominal otomatis */ }
  return '';
}
async function pilihGambarBayar(ambil) {
  const f = $('formBayar');
  pesanSalah(f, '');
  try {
    const gambar = await ambil(), teks = await bacaQr(gambar);
    gambarBayar = gambar;
    teksBayar = teks;
    $('byQris').checked = true;
    $('isiBayar').replaceChildren(pratinjauBayar(gambar, 'Belum tersimpan. Tekan Simpan pembayaran.', teks ? 'QR terbaca. Nominal akan terisi otomatis untuk pembeli.' : QR_TAK_TERBACA, !teks));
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
    await admin('adminSimpanBayar', { metode, ...(gambarBayar && { gambar: gambarBayar }), ...(teksBayar && { teks: teksBayar }) });
    $('byBerkas').value = '';
    kabar(metode === 'qris' ? 'Tersimpan. Paket member sekarang dibayar lewat QRIS kamu.' : 'Tersimpan. Paket member sekarang dibayar lewat Midtrans.');
    await MUAT.bayar();
  });
};

// ---------- kontak admin ----------
function tampilKontak(k) {
  $('kWa').value = k.wa;
  $('kTiktok').value = k.tiktok && '@' + k.tiktok;
  const uji = (teks, href) => el('a', { href, target: '_blank', rel: 'noopener', class: 'me-3' }, teks);
  $('ujiKontak').replaceChildren(...[k.wa && uji('Coba WhatsApp', 'https://wa.me/' + k.wa), k.tiktok && uji('Coba TikTok', 'https://www.tiktok.com/@' + k.tiktok)].filter(Boolean));
}
$('formKontak').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget;
  jalankan(f, f.querySelector('[type=submit]'), 'Menyimpan...', async () => {
    const k = await admin('adminSimpanKontak', { wa: $('kWa').value, tiktok: $('kTiktok').value });
    tampilKontak(k);
    kabar(k.wa || k.tiktok ? 'Kontak tersimpan. Coba tautannya untuk memastikan akunnya benar.' : 'Kontak dikosongkan. Tombol hubungi admin tidak tampil ke pembeli.');
  });
};

// ---------- ACC otomatis dari notifikasi HP ----------
const HASIL_KABAR = { lunas: 'Cocok, kuota ditambahkan', sudah: 'Pesanannya sudah lunas sebelumnya', tak_cocok: 'Tidak ada pesanan yang pas', ragu: 'Bukan uang masuk yang jelas, tidak diproses' };
const salinan = (label, teks) => {
  const id = 'salin' + label.replace(/\W/g, ''), kotak = el('textarea', { class: 'form-control', id, readonly: '', rows: teks.split('\n').length + 1, spellcheck: 'false' });
  kotak.value = teks;
  return el('div', { class: 'mb-3' }, el('label', { class: 'form-label', for: id }, label), kotak, el('button', { type: 'button', class: 'btn btn-garis mt-2', onclick: async e => {
    const t = e.currentTarget;
    try { await navigator.clipboard.writeText(teks); t.textContent = 'Tersalin'; } catch { kotak.select(); t.textContent = 'Salin manual'; }
  } }, 'Salin'));
};
const SEBAB_GAGAL = {
  kunci: 'kuncinya salah. Tekan Buat kunci baru, lalu ganti seluruh Badan konten di MacroDroid dengan isi kiriman yang baru',
  kosong: 'isinya kosong. Isi tab Badan konten di MacroDroid dengan isi kiriman',
  format: 'isinya tidak memuat KABAR-HP. Badan konten di MacroDroid harus sama persis dengan isi kiriman'
};
function tampilAcc(r, kunci) {
  const status = !r.aktif ? 'Belum aktif. Semua pembayaran QRIS menunggu persetujuan kamu.'
    : r.terakhir ? `Aktif. HP terakhir mengirim kabar ${tanggal(r.terakhir)}.` : 'Kunci sudah dibuat, tetapi HP belum pernah mengirim kabar yang benar.';
  return el('div', {}, el('p', { class: 'fw-bold' }, status),
    r.aktif && r.gagal && el('p', { class: 'perhatian' }, `Ada kiriman yang ditolak ${tanggal(r.gagal.waktu)}: ${SEBAB_GAGAL[r.gagal.sebab] || r.gagal.sebab}.`),
    kunci && el('div', {}, el('p', { class: 'perhatian' }, 'Kunci ini hanya tampil sekali. Jangan dibagikan, karena pemegangnya bisa menyetujui pesanan.'),
      el('ol', {}, ...[
        'Pasang MacroDroid dari Play Store di HP yang ada aplikasi DANA-nya, lalu beri izin akses notifikasi.',
        'Buat makro baru. Pemicu: Notifikasi diterima, pilih aplikasi DANA saja.',
        'Tindakan: HTTP Request, metode POST. Tempel alamat di bawah, dan pilih jenis konten text/plain.',
        'Buka tab Badan konten, hapus isi lamanya, lalu tempel seluruh isi kiriman di bawah tanpa mengubahnya. Bagian dalam kurung kurawal diisi sendiri oleh MacroDroid.',
        'Simpan, jalankan Uji tindakan sekali, lalu tekan Periksa sambungan di sini.',
        'Matikan penghemat baterai untuk MacroDroid dan DANA supaya tetap jalan saat layar mati.'
      ].map(x => el('li', { class: 'mb-2' }, x))),
      salinan('Alamat', window.KONFIG.API_URL), salinan('Isi kiriman', `KABAR-HP ${kunci}\n{not_title} {notification}`)),
    el('div', { class: 'd-flex flex-wrap gap-2 mb-3' },
      el('button', { type: 'button', class: r.aktif ? 'btn btn-garis' : 'btn btn-utama', onclick: () => r.aktif ? tanyaHapus('Buat kunci baru?', 'Kunci di HP yang sekarang langsung tidak berlaku.', 'Isi kiriman di MacroDroid harus diganti dengan yang baru.', 'Buat kunci baru', buatKunciHp) : buatKunciHp().catch(e => kabar(e.message)) }, r.aktif ? 'Buat kunci baru' : 'Aktifkan ACC otomatis'),
      r.aktif && el('button', { type: 'button', class: 'btn btn-garis', onclick: async () => {
        try {
          const baru = await admin('adminKabar');
          $('isiAcc').replaceChildren(tampilAcc(baru, kunci));
          kabar(baru.gagal ? 'Kiriman HP sampai, tetapi ditolak. Sebabnya ada di bawah.' : baru.terakhir ? 'HP sudah tersambung.' : 'Belum ada kiriman apa pun dari HP. Periksa alamat, metode POST, dan koneksi internetnya.');
        } catch (e) { kabar(e.message); }
      } }, 'Periksa sambungan'),
      r.aktif && el('button', { type: 'button', class: 'btn btn-outline-danger', onclick: () => tanyaHapus('Matikan ACC otomatis?', 'Kunci di HP tidak berlaku lagi.', 'Pembayaran QRIS kembali menunggu persetujuan kamu.', 'Matikan', async () => {
        await admin('adminKunciHp', { matikan: true });
        kabar('ACC otomatis dimatikan.');
        MUAT.acc();
      }) }, 'Matikan')),
    r.daftar.length > 0 && el('h3', { class: 'h5' }, 'Kabar terbaru dari HP'),
    r.daftar.length > 0 && tabel(['Waktu', 'Isi notifikasi', 'Hasil'], r.daftar.map(k => [tanggal(k.waktu), k.teks, el('span', {}, HASIL_KABAR[k.hasil] || k.hasil, k.order_id && kecil(k.order_id))])));
}
async function buatKunciHp() {
  const { kunci } = await admin('adminKunciHp');
  kabar('Kunci dibuat. Ikuti langkahnya di HP.');
  $('isiAcc').replaceChildren(tampilAcc(await admin('adminKabar'), kunci));
}

// ---------- transaksi ----------
const perluDisetujui = t => t.metode === 'qris' && t.status === 'pending' && Boolean(t.dikonfirmasi);
const pembeli = t => el('span', {}, el('strong', {}, t.nama), kecil(t.no_wa || t.email));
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
$('formHapusUjian').onsubmit = e => {
  e.preventDefault();
  const f = e.currentTarget, d = Object.fromEntries(new FormData(f)), tulisan = id => $(id).selectedOptions[0].textContent;
  jalankan(f, f.querySelector('[type=submit]'), 'Menghitung...', async () => {
    const n = await admin('adminHapusUjian', { ...d, cek: true });
    if (!n.hasil && !n.sesi && !n.transaksi) throw new Error('Tidak ada ujian selesai yang cocok dengan pilihan ini.');
    tanyaHapus('Hapus data ujian ini?', `Kuis: ${tulisan('huPaket')}\nPeserta: ${tulisan('huPeserta')}\nSelesai: ${tulisan('huHari').toLowerCase()}\n\nYang dihapus: ${n.hasil} nilai dan ${n.sesi} sesi ujian${n.transaksi ? `, beserta ${n.transaksi} catatan kuis gratis` : ''}.`,
      'Nilai dan pembahasannya hilang juga dari riwayat peserta, dan kuota yang sudah terpakai tidak kembali. Data yang dihapus tidak bisa dikembalikan.', 'Hapus data ujian', async () => {
        const r = await admin('adminHapusUjian', d);
        kabar(`Terhapus ${r.hasil} nilai dan ${r.sesi} sesi ujian.`);
        MUAT.hasil();
      });
  });
};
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
function isiForm(id, data) {
  for (const [k, v] of Object.entries(data)) $(id).elements[k].value = v ?? '';
  pesanSalah($(id), '');
}
/** Formulir di dalam dialog: simpan(isian) dijalankan, lalu dialog ditutup, kabar tampil, dan tabnya dimuat ulang. */
function pasangForm(idForm, idModal, tab, simpan) {
  $(idForm).onsubmit = e => {
    e.preventDefault();
    const f = e.currentTarget;
    jalankan(f, f.querySelector('[type=submit]'), 'Menyimpan...', async () => {
      const teks = await simpan(Object.fromEntries(new FormData(f)));
      tutup(idModal);
      kabar(teks);
      MUAT[tab]();
    });
  };
}
function bukaTransaksi(t) {
  sedangUbah = t;
  $('ketTransaksi').textContent = `${paketTransaksi(t)}, ${rupiah(t.amount)}, ${statusTransaksi(t).toLowerCase()}. Nomor pesanan ${t.order_id}.`;
  isiForm('formTransaksi', { nama: t.nama, email: t.email, no_wa: t.no_wa });
  modal('modalTransaksi').show();
}
pasangForm('formTransaksi', 'modalTransaksi', 'transaksi', async d => {
  await admin('adminUbahTransaksi', { ...d, order_id: sedangUbah.order_id });
  return `Data pembeli ${d.nama} tersimpan.`;
});
function hapusTransaksi(t) {
  const catatan = ['Transaksi yang dihapus tidak bisa dikembalikan.'];
  if (t.status === 'paid' && t.tipe === 'member') catatan.unshift('Kuota member tidak berubah. Kalau kuotanya perlu dikurangi, ubah di tab Member.');
  if (t.status === 'paid' && t.kode_promo) catatan.push(`Kode ${t.kode_promo} dihitung belum terpakai oleh pembeli ini.`);
  if (t.status !== 'paid' && !t.metode) catatan.push('Kalau pembeli masih sempat membayar tagihannya, kuotanya tidak akan bertambah.');
  if (perluDisetujui(t)) catatan.push('Pembeli sudah menyatakan membayar, jadi cek dulu uang masuknya.');
  if (t.access_token) catatan.push('Tautan kuis yang belum dibuka tidak bisa dipakai lagi. Nilai yang sudah ada tetap tersimpan.');
  tanyaHapus('Hapus transaksi ini?', `${t.nama} - ${paketTransaksi(t)}\n${rupiah(t.amount)}, ${statusTransaksi(t).toLowerCase()}`, catatan.join(' '), 'Hapus transaksi', async () => {
    await admin('adminHapusTransaksi', { order_id: t.order_id });
    kabar(`Transaksi ${t.nama} dihapus.`);
    MUAT.transaksi();
  });
}

// ---------- pesanan manual ----------
let calonMember = [], refManual = '';
$('btnManual').onclick = async () => {
  const dijual = paket.filter(p => p.tipe === 'member');
  if (!dijual.length) return kabar('Buat paket kuota member dulu di tab Paket dan harga.');
  refManual = crypto.randomUUID(); // satu per formulir, supaya kirim ulang tidak menambah kuota dua kali
  $('mnPaket').replaceChildren(...dijual.map(p => el('option', { value: p.package_id }, `${p.nama_paket}, ${p.jumlah_kuota} kuota`)));
  isiForm('formManual', { amount: dijual[0].harga });
  $('mnCari').value = '';
  calonMember = [];
  $('mnMember').replaceChildren();
  $('ketMnMember').textContent = 'Memuat member...';
  modal('modalManual').show();
  await cariCalon();
};
let keCalon = 0, jedaCalon;
async function cariCalon() {
  const ini = ++keCalon;
  try {
    const r = await admin('adminMember', { cari: $('mnCari').value });
    if (ini !== keCalon) return;
    calonMember = r;
    const lama = $('mnMember').value;
    $('mnMember').replaceChildren(el('option', { value: '' }, r.length ? 'Pilih member' : 'Tidak ada yang cocok'), ...r.slice(0, 100).map(m => el('option', { value: m.user_id }, `${m.nama} (${m.email})`)));
    $('mnMember').value = r.some(m => m.user_id === lama) ? lama : r.length === 1 ? r[0].user_id : '';
    ketCalon();
  } catch (e) { if (ini === keCalon) $('ketMnMember').textContent = e.message; }
}
function ketCalon() {
  const m = calonMember.find(x => x.user_id === $('mnMember').value);
  $('ketMnMember').textContent = m ? `Kuota sekarang ${m.kuota_tryout}.` : calonMember.length ? `${calonMember.length} member ditemukan.` : 'Member harus terdaftar dulu. Tambahkan di tab Member.';
}
$('mnCari').onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); }; // Enter mencari, bukan menyimpan
$('mnCari').oninput = () => {
  // Pilihan lama dilepas dulu, supaya pesanan tidak masuk ke hasil pencarian sebelumnya.
  keCalon++;
  $('mnMember').value = '';
  $('ketMnMember').textContent = 'Mencari...';
  clearTimeout(jedaCalon);
  jedaCalon = setTimeout(cariCalon, 400);
};
$('mnMember').onchange = ketCalon;
$('mnPaket').onchange = () => { $('mnJumlah').value = paket.find(p => p.package_id === $('mnPaket').value).harga; };
pasangForm('formManual', 'modalManual', 'transaksi', async d => {
  if (!d.user_id) throw new Error('Pilih member dulu.');
  const nama = $('mnMember').selectedOptions[0].textContent, r = await admin('adminPesananManual', { ...d, ref: refManual });
  return `Pesanan ${nama} tersimpan. Kuotanya sekarang ${r.kuota_tryout}.`;
});

// ---------- nilai peserta ----------
function bukaHasil(r) {
  sedangUbah = r;
  $('ketHasil').textContent = `${r.nama_paket}, selesai ${tanggal(r.waktu_selesai)}.`;
  isiForm('formHasil', { nama: r.nama, skor_twk: r.skor_twk, skor_tiu: r.skor_tiu, skor_tkp: r.skor_tkp });
  for (const [id, kkm] of [['ket_hTwk', r.kkm_twk], ['ket_hTiu', r.kkm_tiu], ['ket_hTkp', r.kkm_tkp]]) $(id).textContent = kkm == null ? '' : 'Passing Grade ' + kkm;
  modal('modalHasil').show();
}
pasangForm('formHasil', 'modalHasil', 'hasil', async d => {
  const r = await admin('adminUbahHasil', { ...d, result_id: sedangUbah.result_id });
  return `Nilai ${d.nama} tersimpan: total ${r.total_skor}, ${r.status_lulus.toLowerCase()}.`;
});
function hapusHasil(r) {
  tanyaHapus('Hapus nilai ini?', `${r.nama} - ${r.nama_paket}\nTotal ${r.total_skor}, ${r.status_lulus.toLowerCase()}`,
    'Nilai, jawaban, dan pembahasannya hilang dari riwayat peserta dan tidak bisa dikembalikan. Kuota yang sudah terpakai tidak kembali.', 'Hapus nilai', async () => {
      await admin('adminHapusHasil', { result_id: r.result_id });
      kabar(`Nilai ${r.nama} dihapus.`);
      MUAT.hasil();
    });
}
function hitungUlang(r) {
  tanyaHapus('Hitung ulang nilai ini?', `${r.nama} - ${r.nama_paket}`, 'Jawaban peserta dinilai lagi dengan kunci yang sekarang. Passing Grade tetap yang tercatat saat ujian selesai.' + (r.diubah ? ' Nilai yang kamu ubah sendiri akan diganti hasil hitungan.' : ''), 'Hitung ulang', async () => {
    const n = await admin('adminHitungUlang', { result_id: r.result_id });
    kabar(n.berubah ? `Nilai ${r.nama} sudah diperbarui.` : `Nilai ${r.nama} sudah sesuai kunci, tidak ada yang berubah.`);
    MUAT.hasil();
  }, true);
}
$('btnHitungUlang').onclick = () => {
  const package_id = DAFTAR.hasil.nilaiSaring();
  tanyaHapus('Hitung ulang semua nilai paket ini?', 'Semua jawaban peserta dinilai lagi dengan kunci yang sekarang. Passing Grade tetap yang tercatat saat ujian selesai.',
    'Nilai yang diubah tangan dan nilai yang soalnya sudah dihapus dilewati.', 'Hitung ulang', async () => {
      const n = await admin('adminHitungUlang', { package_id });
      kabar(`${n.dihitung} nilai dihitung ulang, ${n.berubah} berubah${n.dilewati ? `, ${n.dilewati} dilewati` : ''}.`);
      MUAT.hasil();
    }, true);
};

// ---------- member ----------
$('btnMemberBaru').onclick = () => bukaMember(null);
function bukaMember(m) {
  sedangUbah = m;
  $('judulMember').textContent = m ? 'Ubah member' : 'Tambah member';
  $('kotakSandiBaru').hidden = Boolean(m);
  isiForm('formMember', { nama: m?.nama, email: m?.email, no_wa: m?.no_wa, kuota_tryout: m ? m.kuota_tryout : 0, password: '' });
  modal('modalMember').show();
}
pasangForm('formMember', 'modalMember', 'member', async ({ password, kuota_tryout, ...d }) => {
  // Kuota hanya dikirim kalau diubah, supaya pembelian yang masuk selagi formulir terbuka tidak tertimpa.
  if (!sedangUbah) Object.assign(d, { password, kuota_tryout });
  else if (Number(kuota_tryout) !== sedangUbah.kuota_tryout || kuota_tryout === '') Object.assign(d, { user_id: sedangUbah.user_id, kuota_tryout, kuota_awal: sedangUbah.kuota_tryout });
  else d.user_id = sedangUbah.user_id;
  await admin('adminSimpanMember', { member: d });
  return `Member ${d.nama} tersimpan.`;
});
// ---------- permintaan reset password ----------
async function muatReset() {
  let r;
  try { r = await admin('adminReset'); } catch { return; } // daftar member tetap bisa dipakai
  const baru = r.filter(x => !x.dikirim).length;
  document.querySelector('[data-muat=member]').textContent = 'Member' + (baru ? ` (${baru})` : '');
  $('isiReset').hidden = !r.length;
  $('isiReset').replaceChildren(el('h2', { class: 'h4' }, 'Permintaan reset password'),
    tabel(['Member', 'Diminta', 'Status', ''], r.map(x => [
      pembeli(x), tanggal(x.created_at), x.dikirim ? `Link dibuat ${tanggal(x.dikirim)}, belum dipakai` : el('strong', {}, 'Belum dikirimi link'),
      el('div', { class: 'd-flex gap-2' }, el('button', { type: 'button', class: 'btn btn-utama', onclick: () => bukaLink(x) }, x.dikirim ? 'Kirim lagi' : 'Kirim link'),
        el('button', { type: 'button', class: 'btn btn-garis', onclick: async e => {
          e.currentTarget.disabled = true;
          try { await admin('adminAbaikanReset', { user_id: x.user_id }); } catch (salah) { kabar(salah.message); }
          muatReset();
        } }, 'Abaikan'))
    ])), el('h2', { class: 'h4 mt-5' }, 'Semua member'));
}
/** Alamat kirimnya selalu dari data akun, bukan dari orang yang meminta. */
async function bukaLink(m) {
  let r;
  kabar('');
  try { r = await admin('adminLinkReset', { user_id: m.user_id }); } catch (e) { return kabar(e.message); }
  const link = new URL('./#reset=' + r.token_reset, location.href).href;
  const pesan = `Halo ${r.nama}, silakan buka tautan berikut untuk membuat kata sandi baru Tryout CPNS:\n${link}\n\nTautan berlaku ${r.jam} jam dan hanya untuk satu kali. Jika Anda tidak memintanya, abaikan pesan ini.`;
  const kirim = (teks, href, gaya) => el('a', { class: 'btn ' + gaya, href, target: '_blank', rel: 'noopener' }, teks);
  $('ketLink').textContent = `${r.nama}\nEmail terdaftar: ${r.email}\nWhatsApp terdaftar: ${r.no_wa || 'tidak ada, kirim lewat email saja'}`;
  $('pesanLink').textContent = pesan;
  $('tombolLink').replaceChildren(...[
    r.wa && kirim('Kirim lewat WhatsApp', `https://wa.me/${r.wa}?text=${encodeURIComponent(pesan)}`, 'btn-utama'),
    kirim('Kirim lewat email', `mailto:${encodeURIComponent(r.email).replace('%40', '@')}?subject=${encodeURIComponent('Reset kata sandi Tryout CPNS')}&body=${encodeURIComponent(pesan)}`, r.wa ? 'btn-garis' : 'btn-utama'),
    el('button', { type: 'button', class: 'btn btn-garis', onclick: async e => {
      const t = e.currentTarget;
      try { await navigator.clipboard.writeText(pesan); t.textContent = 'Tersalin'; } catch { t.textContent = 'Salin manual dari kotak di atas'; }
    } }, 'Salin pesan')
  ].filter(Boolean));
  modal('modalLink').show();
  muatReset();
}
function bukaSandi(m) {
  sedangUbah = m;
  $('ketSandi').textContent = `${m.nama} (${m.email})`;
  isiForm('formSandi', { password: '' });
  modal('modalSandi').show();
}
pasangForm('formSandi', 'modalSandi', 'member', async d => {
  await admin('adminSandiMember', { user_id: sedangUbah.user_id, password: d.password });
  return `Password ${sedangUbah.nama} sudah diganti.`;
});
/** Tanpa huruf dan angka yang mirip (0/o, 1/l/i), supaya mudah dibacakan lewat telepon. */
document.querySelectorAll('[data-acak]').forEach(b => {
  b.onclick = () => { $(b.dataset.acak).value = [...crypto.getRandomValues(new Uint8Array(10))].map(x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join(''); };
});
function hapusMember(m) {
  tanyaHapus(`Hapus ${m.nama}?`, `${m.email}\nAkun dan sisa ${m.kuota_tryout} kuotanya hilang, dan member ini tidak bisa masuk lagi.`,
    'Transaksi dan nilainya tetap tersimpan. Pesanan yang belum lunas tidak akan bisa menambah kuota. Akun yang dihapus tidak bisa dikembalikan.', 'Hapus member', async () => {
      await admin('adminHapusMember', { user_id: m.user_id });
      kabar(`Member ${m.nama} dihapus.`);
      MUAT.member();
    });
}
async function salinLink(t, tombol) {
  const url = new URL('ujian#' + t.access_token, location.href).href;
  try { await navigator.clipboard.writeText(url); tombol.textContent = 'Tersalin'; } catch { kabar('Link ujian: ' + url); }
}

tampil(Boolean(token()));
