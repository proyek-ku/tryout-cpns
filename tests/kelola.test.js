// Kelola data dari admin: KKM, paket, soal, transaksi, nilai, dan member. Semua lewat doPost, seperti browser.
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('crypto');
const buat = require('./gas-palsu');
const KEY = 'SIGNATURE-KEY-UJI', opsi = { A: 'a', B: 'b', C: 'c', D: 'd', E: 'e' };
const TWK = { kategori: 'TWK', pertanyaan: 'P1', opsi, kunci: 'B' }, TIU = { ...TWK, kategori: 'TIU', kunci: 'A' };
const TKP = { kategori: 'TKP', pertanyaan: 'P3', opsi, poin: { A: 3, B: 5, C: 1, D: 4, E: 2 } };
const PNG = 'data:image/png;base64,iVBORw0KGgoA' + 'AAAA'.repeat(30);
const kode = r => r.error && r.error.kode;

function siap() {
  const w = buat();
  Object.assign(w.props, { MIDTRANS_SERVER_KEY: 'S', MIDTRANS_SIGNATURE_KEY: KEY, ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'rahasia-admin' });
  w.ctx.setupDatabase(); w.ctx.isiPaketContoh();
  const token = w.post({ action: 'adminLogin', username: 'admin', password: 'rahasia-admin' }).data.token;
  w.admin = (action, d = {}) => w.post({ action, token, ...d });
  for (const package_id of ['KUIS-01', 'UJIAN-01']) assert.ok(w.admin('adminImportSoal', { package_id, soal: [TWK, TIU, TKP] }).ok);
  const r = w.post({ action: 'registrasi', nama: 'Sari', email: 'sari@mail.com', no_wa: '081234567890', password: 'password1' }).data;
  w.member = (action, d = {}) => w.post({ action, token: r.token, ...d });
  w.userId = w.baris('Users')[0].user_id;
  return w;
}
const paket = (w, id) => w.admin('adminPaket').data.find(p => p.package_id === id);
const aturPaket = (w, id, x) => { const r = w.admin('adminSimpanPaket', { paket: { ...paket(w, id), ...x } }); assert.ok(r.ok, JSON.stringify(r)); };
const kuota = w => w.member('profil').data.kuota_tryout;
const isiKuota = (w, n) => { const b = w.sheets.Users.d; b[1][b[0].indexOf('kuota_tryout')] = n; };
const mulai = (w, package_id = 'UJIAN-01') => w.member('mulaiUjianMember', { package_id });
/** Mengerjakan UJIAN-01. Pilihan bawaan bernilai 5 / 5 / 4. */
function kerjakan(w, pilih = ['B', 'A', 'D']) {
  if (kuota(w) < 1) isiKuota(w, 1);
  const { access_token } = mulai(w).data, soal = w.post({ action: 'muatUjian', access_token }).data.soal;
  const r = w.post({ action: 'selesaiUjian', access_token, jawaban: Object.fromEntries(soal.map((s, i) => [s.question_id, pilih[i]])) });
  return { ...r.data, access_token };
}
const webhook = (w, id, amount) => {
  const n = { order_id: id, status_code: '200', gross_amount: amount + '.00', transaction_status: 'settlement' };
  n.signature_key = crypto.createHash('sha512').update(n.order_id + n.status_code + n.gross_amount + KEY).digest('hex');
  return w.post(n);
};
const kkm = h => [h.kkm_twk, h.kkm_tiu, h.kkm_tkp];

// ---------- KKM ----------
test('KKM dicatat saat ujian selesai, jadi mengubah paket tidak mengubah hasil lama', () => {
  const w = siap(); aturPaket(w, 'UJIAN-01', { passing_twk: 5, passing_tiu: 5, passing_tkp: 4 });
  const h = kerjakan(w);
  assert.deepEqual([kkm(h), h.status_lulus], [[5, 5, 4], 'Lulus']);
  aturPaket(w, 'UJIAN-01', { passing_twk: 65, passing_tiu: 80, passing_tkp: 166 });
  const [r] = w.member('riwayat').data;
  assert.deepEqual([kkm(r), r.status_lulus], [[5, 5, 4], 'Lulus']);
  assert.deepEqual(kkm(w.member('pembahasan', { result_id: r.result_id }).data.hasil), [5, 5, 4]);
  assert.deepEqual(kkm(w.post({ action: 'muatUjian', access_token: h.access_token }).data.hasil), [5, 5, 4]);
});
test('KKM: hasil lama tanpa kolom memakai passing paketnya, KKM 0 tidak dianggap kosong', () => {
  const w = siap(); kerjakan(w);
  const d = w.sheets.Results.d; d.forEach((b, i) => { d[i] = b.slice(0, 12); }); // tab dari versi sebelum KKM
  assert.deepEqual(kkm(w.member('riwayat').data[0]), [65, 80, 166]);
  w.ctx.setupDatabase();
  assert.equal(d[0].slice(12).join(), 'kkm_twk,kkm_tiu,kkm_tkp,diubah');
  aturPaket(w, 'UJIAN-01', { passing_twk: 0, passing_tiu: 0, passing_tkp: 0 });
  assert.deepEqual(kkm(kerjakan(w)), [0, 0, 0]);
  aturPaket(w, 'UJIAN-01', { passing_twk: 65 });
  assert.equal(w.member('riwayat').data[0].kkm_twk, 0);
});

// ---------- paket ----------
test('hapus paket: ditolak selama aktif atau ada ujian berjalan; soal dan gambar hilang, nilai dan nama paket tetap', () => {
  const w = siap(), hapus = () => w.admin('adminHapusPaket', { package_id: 'UJIAN-01' });
  assert.ok(w.admin('adminImportSoal', { package_id: 'UJIAN-01', soal: [{ ...TIU, gambar: PNG }] }).ok);
  assert.equal(kode(hapus()), 'PAKET');
  kerjakan(w); isiKuota(w, 1); const { access_token } = mulai(w).data;
  aturPaket(w, 'UJIAN-01', { status: 'nonaktif' });
  assert.equal(kode(hapus()), 'PAKET'); assert.equal(w.baris('Questions').length, 7);
  w.post({ action: 'selesaiUjian', access_token, jawaban: {} });
  assert.deepEqual(hapus().data, { soal: 4 });
  assert.equal(paket(w, 'UJIAN-01'), undefined);
  assert.ok(w.baris('Questions').every(q => q.package_id === 'KUIS-01'));
  assert.ok(Object.values(w.drive.berkas).filter(f => f.mimeType === 'image/png').every(f => f.trashed));
  const [r] = w.member('riwayat').data;
  assert.equal(r.nama_paket, 'Tryout SKD Member 1'); assert.deepEqual(kkm(r), [65, 80, 166]);
  assert.equal(w.admin('adminHasil').data[0].nama_paket, 'Tryout SKD Member 1');
  assert.deepEqual(w.member('pembahasan', { result_id: r.result_id }).data.soal, []);
  assert.equal(kode(hapus()), 'PAKET'); // sudah tidak ada
});
test('paket yang dihapus tidak bisa dihidupkan, diisi soal, dibuka, atau dipakai promo', () => {
  const w = siap(), lama = paket(w, 'KUIS-01'), kuotaLama = paket(w, 'MEMBER-1X');
  const { access_token } = w.post({ action: 'checkoutGuest', package_id: 'KUIS-01', nama: 'Budi', no_wa: '081234567890' }).data; // belum mulai
  const t = w.member('checkoutMember', { package_id: 'MEMBER-1X' }).data;
  for (const p of [lama, kuotaLama]) { aturPaket(w, p.package_id, { status: 'nonaktif' }); assert.ok(w.admin('adminHapusPaket', { package_id: p.package_id }).ok); }
  assert.equal(kode(w.admin('adminSimpanPaket', { paket: lama })), 'PAKET');
  assert.equal(kode(w.admin('adminImportSoal', { package_id: 'KUIS-01', soal: [TWK] })), 'PAKET');
  assert.equal(kode(w.post({ action: 'muatUjian', access_token })), 'PAKET');
  assert.equal(kode(w.admin('adminSimpanPromo', { promo: { kode: 'HEMAT', jenis: 'persen', besar: 10, package_id: 'MEMBER-1X', maks_pakai: 0, status: 'aktif' } })), 'INPUT');
  assert.ok(!w.get({ action: 'daftarPaket' }).data.some(p => ['KUIS-01', 'MEMBER-1X'].includes(p.package_id)));
  webhook(w, t.order_id, 15000); assert.equal(kuota(w), 1); // tagihan yang sudah telanjur dibuat tetap menambah kuota
  assert.equal(w.admin('adminTransaksi').data.find(x => x.order_id === t.order_id).nama_paket, 'Sekali Ujian');
});
test('adminPaket membawa jumlah soal per kategori untuk menghitung KKM standar', () => {
  const w = siap(); w.admin('adminImportSoal', { package_id: 'UJIAN-01', soal: [TWK, TKP, TKP] });
  assert.deepEqual(paket(w, 'UJIAN-01').soal, { TWK: 2, TIU: 1, TKP: 3 }); assert.deepEqual(paket(w, 'MEMBER-1X').soal, { TWK: 0, TIU: 0, TKP: 0 });
});

// ---------- soal ----------
test('hapus beberapa soal sekaligus beserta gambarnya, soal lain tidak berubah', () => {
  const w = siap(); w.admin('adminImportSoal', { package_id: 'KUIS-01', soal: [{ ...TIU, pertanyaan: '=1+1', gambar: PNG }, { ...TWK, pertanyaan: '0123' }] });
  const soal = w.admin('adminSoal', { package_id: 'KUIS-01' }).data, buang = soal.filter(q => q.pertanyaan !== '0123').map(q => q.question_id);
  const lain = w.admin('adminSoal', { package_id: 'UJIAN-01' }).data;
  for (const question_ids of [[], 'x', ['TIDAK-ADA']]) assert.ok(kode(w.admin('adminHapusSoal', { question_ids })), JSON.stringify(question_ids));
  assert.deepEqual(w.admin('adminHapusSoal', { question_ids: [...buang, buang[0], 'TIDAK-ADA'] }).data, { terhapus: 4 });
  assert.deepEqual(w.admin('adminSoal', { package_id: 'KUIS-01' }).data, soal.filter(q => q.pertanyaan === '0123'));
  assert.deepEqual(w.admin('adminSoal', { package_id: 'UJIAN-01' }).data, lain);
  assert.ok(Object.values(w.drive.berkas).filter(f => f.mimeType === 'image/png').every(f => f.trashed));
});

// ---------- transaksi ----------
const manual = (w, x = {}) => w.admin('adminPesananManual', { user_id: w.userId, package_id: 'MEMBER-5X', amount: 60000, ref: 'form-0001', ...x });
const trx = w => w.admin('adminTransaksi').data;
test('pesanan manual: langsung lunas dan menambah kuota, kirim ulang formulir yang sama tidak menggandakan', () => {
  const w = siap(), a = manual(w);
  assert.equal(a.data.kuota_tryout, 5); assert.equal(manual(w).data.order_id, a.data.order_id); assert.equal(kuota(w), 5);
  const [t] = trx(w);
  assert.deepEqual([t.metode, t.status, t.amount, t.nama, t.nama_paket, t.no_wa], ['manual', 'paid', 60000, 'Sari', 'Paket 5x Tryout', '081234567890']);
  assert.ok(manual(w, { ref: 'form-0002', package_id: 'MEMBER-1X', amount: '10000' }).ok); assert.equal(kuota(w), 6);
  assert.equal(kode(manual(w, { amount: 50000 })), 'TRANSAKSI'); assert.equal(kuota(w), 6); // formulir lama, isinya sudah beda
  assert.equal(w.fetches.length, 0);
  assert.equal(kode(w.admin('adminSinkronTransaksi', { order_id: t.order_id })), 'TRANSAKSI');
  assert.equal(kode(w.admin('adminPutuskanQris', { order_id: t.order_id, setuju: true })), 'TRANSAKSI');
});
test('pesanan manual: member, paket kuota, nominal, dan ref wajib sah, dan yang ditolak tidak meninggalkan baris', () => {
  const w = siap();
  for (const [x, k] of [[{ user_id: 'USR-X' }, 'MEMBER'], [{ user_id: '' }, 'MEMBER'], [{ package_id: 'UJIAN-01' }, 'PAKET'], [{ package_id: 'KUIS-01' }, 'PAKET'], [{ package_id: '' }, 'PAKET'], [{ amount: -1 }, 'INPUT'], [{ amount: '' }, 'INPUT'], [{ amount: 1.5 }, 'INPUT'], [{ ref: '' }, 'INPUT']])
    assert.equal(kode(manual(w, x)), k, JSON.stringify(x));
  assert.equal(w.baris('Transactions').length, 0); assert.equal(kuota(w), 0);
});
test('ubah transaksi: hanya nama, email, dan no WA; status, nominal, dan kuota tidak bisa diubah dari sini', () => {
  const w = siap(), t = w.member('checkoutMember', { package_id: 'MEMBER-1X' }).data;
  const ubah = x => w.admin('adminUbahTransaksi', { order_id: t.order_id, nama: 'Sari Dewi', email: 'BARU@mail.com', no_wa: '0812-0000-0000', ...x });
  assert.ok(ubah({ status: 'paid', amount: 1, metode: 'manual', user_id: 'X' }).ok);
  const b = w.baris('Transactions')[0];
  assert.deepEqual([b.nama, b.email, b.no_wa, b.status, b.amount, b.metode, b.user_id], ['Sari Dewi', 'baru@mail.com', '081200000000', 'pending', 15000, '', w.userId]);
  assert.equal(kuota(w), 0);
  for (const x of [{ nama: '' }, { email: 'salah' }, { no_wa: 'abc' }]) assert.equal(kode(ubah(x)), 'INPUT');
  assert.equal(kode(ubah({ order_id: 'X' })), 'TRANSAKSI');
  webhook(w, t.order_id, 15000); assert.equal(kuota(w), 1); // tetap lunas lewat webhook
});
test('hapus transaksi lunas tidak mengubah kuota', () => {
  const w = siap(); manual(w); const [t] = trx(w);
  assert.deepEqual(w.admin('adminHapusTransaksi', { order_id: t.order_id }).data, { terhapus: 1 });
  assert.equal(trx(w).length, 0); assert.equal(kuota(w), 5);
  assert.equal(kode(w.admin('adminHapusTransaksi', { order_id: t.order_id })), 'TRANSAKSI');
});

// ---------- nilai ----------
const hasil = w => w.admin('adminHasil').data;
test('ubah nilai: total dan status dihitung server dari KKM yang tercatat, lalu ditandai', () => {
  const w = siap(); aturPaket(w, 'UJIAN-01', { passing_twk: 10, passing_tiu: 5, passing_tkp: 4 });
  const { result_id } = kerjakan(w); aturPaket(w, 'UJIAN-01', { passing_twk: 65 });
  assert.equal(hasil(w)[0].diubah, '');
  const ubah = x => w.admin('adminUbahHasil', { result_id, nama: 'Sari D', skor_twk: 10, skor_tiu: 5, skor_tkp: 4, total_skor: 999, status_lulus: 'Tidak Lulus', kkm_twk: 0, ...x });
  assert.ok(ubah().ok);
  const [h] = hasil(w); assert.deepEqual([h.nama, h.total_skor, h.status_lulus, h.kkm_twk], ['Sari D', 19, 'Lulus', 10]); assert.match(h.diubah, /^\d{4}-/);
  assert.ok(ubah({ skor_tkp: 3 }).ok); assert.equal(hasil(w)[0].status_lulus, 'Tidak Lulus');
  for (const x of [{ skor_twk: -1 }, { skor_tiu: '' }, { skor_tkp: 1.5 }, { nama: '' }]) assert.equal(kode(ubah(x)), 'INPUT');
  assert.equal(kode(ubah({ result_id: 'X' })), 'HASIL');
  assert.equal('diubah' in w.member('riwayat').data[0], false); // catatan untuk admin saja
});
test('hapus nilai: tautan ujian lama tidak error dan tidak bisa dinilai ulang', () => {
  const w = siap(), h = kerjakan(w);
  assert.ok(w.admin('adminHapusHasil', { result_id: h.result_id }).ok);
  assert.equal(w.member('riwayat').data.length, 0); assert.equal(kuota(w), 0);
  assert.equal(kode(w.post({ action: 'muatUjian', access_token: h.access_token })), 'HASIL');
  assert.equal(kode(w.post({ action: 'selesaiUjian', access_token: h.access_token, jawaban: {} })), 'HASIL');
  assert.equal(w.baris('Results').length, 0);
  assert.equal(kode(w.admin('adminHapusHasil', { result_id: h.result_id })), 'HASIL');
});
test('hitung ulang memakai kunci terbaru dan KKM yang tercatat', () => {
  const w = siap(); aturPaket(w, 'UJIAN-01', { passing_twk: 5, passing_tiu: 5, passing_tkp: 4 });
  const h = kerjakan(w, ['C', 'A', 'D']); assert.equal(h.status_lulus, 'Tidak Lulus');
  const q = w.admin('adminSoal', { package_id: 'UJIAN-01' }).data[0];
  w.admin('adminUbahSoal', { question_id: q.question_id, soal: { ...TWK, kunci: 'C' } }); aturPaket(w, 'UJIAN-01', { passing_twk: 65 });
  assert.deepEqual(w.admin('adminHitungUlang', { result_id: h.result_id }).data, { dihitung: 1, berubah: 1, dilewati: 0 });
  const [r] = hasil(w); assert.deepEqual([r.skor_twk, r.total_skor, r.status_lulus, r.kkm_twk], [5, 14, 'Lulus', 5]);
});
test('hitung ulang satu paket melewati nilai yang diubah tangan dan yang soalnya sudah dihapus', () => {
  const w = siap(), a = kerjakan(w), b = kerjakan(w), soal = w.admin('adminSoal', { package_id: 'UJIAN-01' }).data;
  w.admin('adminUbahHasil', { result_id: a.result_id, nama: 'Sari', skor_twk: 100, skor_tiu: 5, skor_tkp: 4 });
  w.admin('adminUbahSoal', { question_id: soal[0].question_id, soal: { ...TWK, kunci: 'C' } });
  assert.deepEqual(w.admin('adminHitungUlang', { package_id: 'UJIAN-01' }).data, { dihitung: 1, berubah: 1, dilewati: 1 });
  const cari = id => hasil(w).find(h => h.result_id === id);
  assert.equal(cari(a.result_id).skor_twk, 100); assert.equal(cari(b.result_id).skor_twk, 0);
  assert.ok(w.admin('adminHitungUlang', { result_id: a.result_id }).ok); // dipilih sendiri: kembali ke hitungan server
  assert.deepEqual([cari(a.result_id).skor_twk, cari(a.result_id).diubah], [0, '']);
  w.admin('adminHapusSoal', { question_id: soal[1].question_id });
  assert.equal(kode(w.admin('adminHitungUlang', { result_id: b.result_id })), 'SOAL'); assert.equal(cari(b.result_id).skor_tiu, 5);
  assert.deepEqual(w.admin('adminHitungUlang', { package_id: 'UJIAN-01' }).data, { dihitung: 0, berubah: 0, dilewati: 2 });
  for (const x of [{}, { result_id: 'X' }]) assert.equal(kode(w.admin('adminHitungUlang', x)), 'HASIL');
});

// ---------- member ----------
const simpanMember = (w, x) => w.admin('adminSimpanMember', { member: x });
const masuk = (w, email, password) => w.post({ action: 'login', email, password });
test('member: daftar tanpa hash, tambah, ubah, dan email tetap unik', () => {
  const w = siap(), daftar = () => w.admin('adminMember').data;
  assert.doesNotMatch(JSON.stringify(daftar()), /password|v1\$/);
  assert.deepEqual([daftar()[0].email, daftar()[0].no_wa, daftar()[0].kuota_tryout], ['sari@mail.com', '081234567890', 0]);
  const baru = { nama: 'Budi', email: 'Budi@Mail.com', no_wa: '', kuota_tryout: 3, password: 'sandi-budi' };
  for (const x of [{ password: 'pendek' }, { password: undefined }, { nama: '' }, { email: '' }, { kuota_tryout: -1 }, { kuota_tryout: 'x' }]) assert.equal(kode(simpanMember(w, { ...baru, ...x })), 'INPUT', JSON.stringify(x));
  const { user_id } = simpanMember(w, baru).data;
  assert.equal(masuk(w, 'budi@mail.com', 'sandi-budi').data.profil.kuota_tryout, 3);
  assert.equal(kode(simpanMember(w, { ...baru, email: 'SARI@mail.com' })), 'EMAIL');
  assert.equal(kode(simpanMember(w, { user_id, nama: 'Budi', email: 'sari@mail.com' })), 'EMAIL');
  assert.ok(simpanMember(w, { user_id, nama: 'Budi S', email: 'budi@mail.com', no_wa: '081111111111', kuota_awal: 3, kuota_tryout: 7, password: 'tidak-dipakai' }).ok);
  assert.deepEqual(masuk(w, 'budi@mail.com', 'sandi-budi').data.profil, { nama: 'Budi S', email: 'budi@mail.com', no_wa: '081111111111', kuota_tryout: 7, paket_aktif: '', kontak: { wa: '', tiktok: '' } });
  assert.equal(kode(simpanMember(w, { user_id: 'X', nama: 'Budi', email: 'x@m.id' })), 'MEMBER');
  assert.equal(daftar().length, 2);
});
test('member: kuota yang berubah selagi formulir terbuka tidak tertimpa', () => {
  const w = siap(), m = { user_id: w.userId, nama: 'Sari', email: 'sari@mail.com', no_wa: '' };
  manual(w); // kuota jadi 5 setelah formulir dibuka dengan kuota 0
  assert.equal(kode(simpanMember(w, { ...m, kuota_awal: 0, kuota_tryout: 2 })), 'KUOTA'); assert.equal(kuota(w), 5);
  assert.ok(simpanMember(w, { ...m, nama: 'Sari B' }).ok); assert.equal(kuota(w), 5); // tanpa kuota = tidak disentuh
});
test('member: setel ulang password membuka blokir login, password lama tidak berlaku', () => {
  const w = siap(), setel = x => w.admin('adminSandiMember', { user_id: w.userId, password: 'sandi-baru-1', ...x });
  for (let i = 0; i < 5; i++) masuk(w, 'sari@mail.com', 'salah');
  assert.equal(kode(masuk(w, 'sari@mail.com', 'password1')), 'BLOKIR');
  assert.equal(kode(setel({ password: 'pendek' })), 'INPUT'); assert.equal(kode(setel({ user_id: 'X' })), 'MEMBER');
  assert.doesNotMatch(JSON.stringify(setel()), /sandi|v1\$/);
  assert.ok(masuk(w, 'sari@mail.com', 'sandi-baru-1').ok); assert.equal(kode(masuk(w, 'sari@mail.com', 'password1')), 'LOGIN');
  assert.doesNotMatch(JSON.stringify(w.sheets.Users.d), /sandi-baru-1/);
});
test('member: hapus ditolak saat ujian berjalan, transaksi dan nilai tetap ada', () => {
  const w = siap(), hapus = () => w.admin('adminHapusMember', { user_id: w.userId });
  manual(w); kerjakan(w); const { access_token } = mulai(w).data;
  assert.equal(kode(hapus()), 'MEMBER');
  w.post({ action: 'selesaiUjian', access_token, jawaban: {} });
  assert.ok(hapus().ok); assert.equal(kode(hapus()), 'MEMBER');
  assert.equal(kode(w.member('profil')), 'LOGIN'); assert.equal(w.admin('adminMember').data.length, 0);
  assert.equal(trx(w).length, 1); assert.equal(hasil(w).length, 2);
});
test('pesanan QRIS milik member yang sudah dihapus memberi pesan yang jelas', () => {
  const w = siap(); w.admin('adminSimpanBayar', { metode: 'qris', gambar: 'data:image/png;base64,iVBORw0=' });
  const t = w.member('checkoutMember', { package_id: 'MEMBER-1X' }).data; w.admin('adminHapusMember', { user_id: w.userId });
  assert.equal(kode(w.admin('adminPutuskanQris', { order_id: t.order_id, setuju: true })), 'TRANSAKSI'); assert.equal(w.baris('Transactions')[0].status, 'pending');
});

// ---------- profil ----------
test('profil member: ubah data sendiri, email butuh password, kuota tidak bisa ikut diubah', () => {
  const w = siap(), simpan = x => w.member('simpanProfil', { nama: 'Sari Dewi', email: 'sari@mail.com', no_wa: '0811-2222-333', ...x });
  assert.deepEqual([kode(simpan({ nama: '' })), kode(simpan({ email: 'x' })), kode(simpan({ no_wa: 'abc' }))], ['INPUT', 'INPUT', 'INPUT']);
  const r = simpan({ kuota_tryout: 99, user_id: 'X', paket_aktif: 'Gratis' }).data;
  assert.deepEqual([r.nama, r.no_wa, r.kuota_tryout, r.paket_aktif], ['Sari Dewi', '08112222333', 0, '']); assert.doesNotMatch(JSON.stringify(r), /v1\$|password/);
  assert.equal(kode(simpan({ email: 'baru@mail.com' })), 'SANDI'); assert.equal(kode(simpan({ email: 'baru@mail.com', password: 'salah' })), 'SANDI');
  w.admin('adminSimpanMember', { member: { nama: 'Budi', email: 'budi@mail.com', kuota_tryout: 0, password: 'sandi-budi' } });
  assert.equal(kode(simpan({ email: 'BUDI@mail.com', password: 'password1' })), 'EMAIL');
  assert.equal(simpan({ email: 'Baru@mail.com', password: 'password1' }).data.email, 'baru@mail.com');
  assert.ok(masuk(w, 'baru@mail.com', 'password1').ok); assert.equal(kode(masuk(w, 'sari@mail.com', 'password1')), 'LOGIN');
  assert.equal(kode(w.post({ action: 'simpanProfil', nama: 'Siapa', email: 'a@b.id' })), 'LOGIN');
});
test('profil member: ganti kata sandi, dan tebakan yang salah dibatasi seperti login', () => {
  const w = siap(), ganti = x => w.member('gantiSandi', { password_lama: 'password1', password_baru: 'sandi-baru-2', ...x });
  assert.equal(kode(ganti({ password_baru: 'pendek' })), 'INPUT'); assert.equal(kode(ganti({ password_lama: 'salah' })), 'SANDI');
  assert.ok(ganti().ok); assert.ok(masuk(w, 'sari@mail.com', 'sandi-baru-2').ok); assert.equal(kode(masuk(w, 'sari@mail.com', 'password1')), 'LOGIN');
  for (let i = 0; i < 5; i++) ganti(); // password lamanya sudah tidak berlaku
  assert.equal(kode(ganti({ password_lama: 'sandi-baru-2' })), 'BLOKIR');
});
test('hapus akun sendiri: butuh password, ditolak saat ujian berjalan atau pembayaran diperiksa', () => {
  const w = siap(), hapus = password => w.member('hapusAkun', { password });
  manual(w); const { access_token } = mulai(w).data;
  assert.equal(kode(hapus('salah')), 'SANDI'); assert.equal(kode(hapus('password1')), 'MEMBER');
  w.post({ action: 'selesaiUjian', access_token, jawaban: {} });
  w.admin('adminSimpanBayar', { metode: 'qris', gambar: 'data:image/png;base64,iVBORw0=' });
  const t = w.member('checkoutMember', { package_id: 'MEMBER-1X' }).data; w.member('konfirmasiQris', { order_id: t.order_id });
  assert.equal(kode(hapus('password1')), 'PESANAN'); w.admin('adminPutuskanQris', { order_id: t.order_id, setuju: false });
  assert.ok(hapus('password1').ok); assert.equal(kode(w.member('profil')), 'LOGIN');
  assert.equal(w.admin('adminMember').data.length, 0); assert.equal(trx(w).length, 2); assert.equal(hasil(w).length, 1);
});
test('akun admin: ganti username dan password mematikan sesi admin yang lama', () => {
  const w = siap(), simpan = x => w.admin('adminSimpanProfil', { username: 'andre', password_lama: 'rahasia-admin', password_baru: 'rahasia-baru-1', ...x });
  assert.deepEqual(w.admin('adminProfil').data, { username: 'admin' });
  for (const x of [{ username: 'ab' }, { username: 'a b c' }, { password_baru: 'pendek' }, { password_baru: ' rahasia-baru-1' }]) assert.equal(kode(simpan(x)), 'INPUT', JSON.stringify(x));
  assert.equal(kode(simpan({ password_lama: 'salah' })), 'SANDI'); assert.equal(w.props.ADMIN_USERNAME, 'admin');
  const { token } = simpan().data, login = (username, password) => w.post({ action: 'adminLogin', username, password });
  assert.equal(kode(w.admin('adminProfil')), 'LOGIN'); assert.equal(w.post({ action: 'adminProfil', token }).data.username, 'andre');
  assert.equal(kode(login('admin', 'rahasia-admin')), 'LOGIN'); assert.ok(login('andre', 'rahasia-baru-1').ok);
  assert.ok(w.post({ action: 'adminSimpanProfil', token, username: 'andre2', password_lama: 'rahasia-baru-1' }).ok); assert.ok(login('andre2', 'rahasia-baru-1').ok);
  assert.doesNotMatch(JSON.stringify(w.sheets), /rahasia-baru-1/);
});

// ---------- hapus data ujian ----------
test('hapus data ujian: dihitung dulu, menurut kuis, peserta, dan umur, sedangkan yang berjalan dan pembayaran aman', () => {
  const w = siap(), hapus = x => w.admin('adminHapusUjian', { peserta: 'semua', hari: 0, ...x }).data, jumlah = () => ['Results', 'Sessions', 'Transactions'].map(n => w.baris(n).length);
  manual(w); kerjakan(w);
  const tamu = () => { const { access_token } = w.post({ action: 'checkoutGuest', package_id: 'KUIS-01', nama: 'Tamu', no_wa: '081234567890' }).data; w.post({ action: 'muatUjian', access_token }); return access_token; };
  const t1 = tamu(); w.post({ action: 'selesaiUjian', access_token: t1, jawaban: {} }); const t2 = tamu(), berjalan = mulai(w).data.access_token;
  const awal = jumlah();
  assert.deepEqual(hapus({ cek: true, hari: 1 }), { hasil: 0, sesi: 0, transaksi: 0 }); assert.deepEqual(hapus({ cek: true, package_id: 'UJIAN-01' }), { hasil: 1, sesi: 1, transaksi: 0 });
  assert.deepEqual(hapus({ cek: true }), { hasil: 2, sesi: 2, transaksi: 1 }); assert.deepEqual(jumlah(), awal);
  assert.deepEqual(hapus({ peserta: 'tamu' }), { hasil: 1, sesi: 1, transaksi: 1 }); assert.equal(kode(w.post({ action: 'muatUjian', access_token: t1 })), 'TOKEN');
  assert.equal(w.member('riwayat').data.length, 1); assert.deepEqual(hapus({ peserta: 'member' }), { hasil: 1, sesi: 1, transaksi: 0 }); assert.equal(w.member('riwayat').data.length, 0);
  for (const access_token of [t2, berjalan]) assert.equal(w.post({ action: 'muatUjian', access_token }).data.selesai, false);
  assert.equal(trx(w).filter(t => t.tipe === 'member').length, 1);
  for (const x of [{ peserta: 'x' }, { hari: -1 }, { hari: '' }]) assert.equal(kode(w.admin('adminHapusUjian', { peserta: 'semua', hari: 0, ...x })), 'INPUT', JSON.stringify(x));
  assert.equal(kode(w.member('adminHapusUjian', { peserta: 'semua', hari: 0 })), 'LOGIN');
});

// ---------- lupa kata sandi ----------
test('lupa kata sandi: jawaban sama untuk email asing, link sekali pakai, dan blokir login ikut terbuka', () => {
  const w = siap(), ajukan = email => w.post({ action: 'ajukanReset', email }), reset = (token_reset, password_baru = 'sandi-baru-3') => w.post({ action: 'resetSandi', token_reset, password_baru });
  w.admin('adminSimpanKontak', { wa: '081200000000' });
  assert.deepEqual(w.post({ action: 'kontakAdmin' }).data, { wa: '6281200000000', tiktok: '' });
  assert.deepEqual(ajukan('SARI@mail.com').data, ajukan('asing@mail.com').data); assert.equal(ajukan('x').error.kode, 'INPUT');
  ajukan('sari@mail.com'); assert.deepEqual(w.admin('adminReset').data.map(r => [r.email, r.no_wa, r.dikirim]), [['sari@mail.com', '081234567890', '']]);
  for (let i = 0; i < 5; i++) masuk(w, 'sari@mail.com', 'salah'); assert.equal(kode(masuk(w, 'sari@mail.com', 'password1')), 'BLOKIR');
  const l = w.admin('adminLinkReset', { user_id: w.userId }).data; assert.equal(l.wa, '6281234567890'); assert.doesNotMatch(JSON.stringify(l), /v1\$/);
  assert.ok(w.admin('adminReset').data[0].dikirim); assert.equal(kode(reset(l.token_reset, 'pendek')), 'INPUT');
  for (const t of ['', 'ngawur.x', l.token_reset.slice(0, -1) + (l.token_reset.endsWith('a') ? 'b' : 'a'), w.token, w.post({ action: 'login', email: 'x@x.id', password: 'x' }).data]) assert.equal(kode(reset(t)), 'TAUTAN', String(t));
  const r = reset(l.token_reset).data; assert.equal(r.profil.email, 'sari@mail.com'); assert.equal(w.post({ action: 'profil', token: r.token }).data.nama, r.profil.nama);
  assert.ok(masuk(w, 'sari@mail.com', 'sandi-baru-3').ok); assert.equal(kode(masuk(w, 'sari@mail.com', 'password1')), 'LOGIN');
  assert.equal(kode(reset(l.token_reset, 'sandi-baru-4')), 'TAUTAN'); assert.equal(w.admin('adminReset').data.length, 0);
});
test('lupa kata sandi: link kedaluwarsa, tidak bisa dipakai sebagai token masuk, dan permintaan bisa diabaikan', () => {
  const w = siap(), l = w.admin('adminLinkReset', { user_id: w.userId }).data.token_reset;
  assert.equal(kode(w.post({ action: 'profil', token: l })), 'LOGIN'); assert.equal(kode(w.post({ action: 'adminMember', token: l })), 'LOGIN');
  w.post({ action: 'ajukanReset', email: 'sari@mail.com' }); w.admin('adminAbaikanReset', { user_id: w.userId }); assert.equal(w.admin('adminReset').data.length, 0);
  w.geser += 25 * 3600e3; assert.equal(kode(w.post({ action: 'resetSandi', token_reset: l, password_baru: 'sandi-baru-3' })), 'TAUTAN');
  assert.ok(masuk(w, 'sari@mail.com', 'password1').ok);
  assert.equal(kode(w.post({ action: 'adminLinkReset', user_id: w.userId })), 'LOGIN'); assert.equal(kode(w.member('adminLinkReset', { user_id: w.userId })), 'LOGIN');
});

// ---------- pencarian dan izin ----------
test('pencarian di server menjangkau data yang tidak muat di daftar terbaru', () => {
  const w = siap(), isi = Array.from({ length: 1005 }, (_, i) => ({ order_id: 'T' + i, tipe: 'member', nama: i ? 'Orang ' + i : 'Si Pertama', package_id: 'MEMBER-1X', amount: 1, status: 'paid' }));
  w.ctx.tabel_('Transactions').tambah(isi);
  w.ctx.tabel_('Results').tambah(isi.map((t, i) => ({ result_id: 'H' + i, order_id: t.order_id, nama: t.nama, package_id: 'UJIAN-01', skor_twk: 1, skor_tiu: 1, skor_tkp: 1, total_skor: 3, status_lulus: 'Tidak Lulus' })));
  for (const [aksi, batas] of [['adminTransaksi', 500], ['adminHasil', 1000]]) {
    const semua = w.admin(aksi).data; assert.equal(semua.length, batas); assert.ok(!semua.some(x => x.nama === 'Si Pertama'));
    assert.deepEqual(w.admin(aksi, { cari: ' PERTAMA  si' }).data.map(x => x.nama), ['Si Pertama']);
  }
  assert.equal(w.admin('adminMember', { cari: 'sari 0812' }).data.length, 1); assert.equal(w.admin('adminMember', { cari: 'v1$' }).data.length, 0);
});
test('semua aksi kelola data ditolak tanpa token admin dan tidak mengubah apa pun', () => {
  const w = siap(); manual(w); kerjakan(w); aturPaket(w, 'KUIS-01', { status: 'nonaktif' });
  const [t] = trx(w), [h] = hasil(w), q = w.admin('adminSoal', { package_id: 'KUIS-01' }).data[0], awal = JSON.stringify(w.sheets);
  const isi = { user_id: w.userId, package_id: 'KUIS-01', order_id: t.order_id, result_id: h.result_id, question_ids: [q.question_id], nama: 'X', email: 'x@m.id', password: 'password2', amount: 1, ref: 'form-0009', skor_twk: 1, skor_tiu: 1, skor_tkp: 1, member: { user_id: w.userId, nama: 'X', email: 'x@m.id' } };
  for (const a of ['adminPaket', 'adminHapusPaket', 'adminHapusSoal', 'adminPesananManual', 'adminUbahTransaksi', 'adminHapusTransaksi', 'adminUbahHasil', 'adminHapusHasil', 'adminHitungUlang', 'adminMember', 'adminSimpanMember', 'adminSandiMember', 'adminHapusMember', 'adminProfil', 'adminSimpanProfil']) {
    assert.equal(kode(w.post({ action: a, ...isi })), 'LOGIN', a); assert.equal(kode(w.member(a, isi)), 'LOGIN', a);
  }
  assert.equal(JSON.stringify(w.sheets), awal);
});

// ---------- temuan tinjauan ----------
test('mengubah KKM paket membekukan KKM lama di hasil yang belum mencatatnya, jadi status dan KKM tetap cocok', () => {
  const w = siap(); kerjakan(w);
  const d = w.sheets.Results.d, kolom = d[0].indexOf('kkm_twk'); d[1].splice(kolom, 4, '', '', '', '');
  aturPaket(w, 'UJIAN-01', { passing_twk: 5, passing_tiu: 5, passing_tkp: 3 });
  const [r] = w.member('riwayat').data; assert.deepEqual([kkm(r), r.status_lulus], [[65, 80, 166], 'Tidak Lulus']);
  assert.deepEqual(kkm(kerjakan(w)), [5, 5, 3]);
});
test('mengganti nama saja tidak menandai nilai sebagai diubah, jadi tetap ikut dihitung ulang', () => {
  const w = siap(), h = kerjakan(w);
  assert.ok(w.admin('adminUbahHasil', { result_id: h.result_id, nama: 'Sari Baru', skor_twk: 5, skor_tiu: 5, skor_tkp: 4 }).ok);
  assert.deepEqual([hasil(w)[0].nama, hasil(w)[0].diubah], ['Sari Baru', '']);
  assert.equal(w.admin('adminHitungUlang', { package_id: 'UJIAN-01' }).data.dihitung, 1);
});
test('token member yang akunnya dihapus tidak bisa lagi membuka riwayat dan pembahasan', () => {
  const w = siap(), h = kerjakan(w); w.admin('adminHapusMember', { user_id: w.userId });
  assert.equal(kode(w.member('riwayat')), 'LOGIN'); assert.equal(kode(w.member('pembahasan', { result_id: h.result_id })), 'LOGIN');
});
test('promo untuk paket yang sudah dihapus masih bisa dinonaktifkan', () => {
  const w = siap(), simpan = x => w.admin('adminSimpanPromo', { promo: { kode: 'HEMAT', jenis: 'persen', besar: 10, package_id: 'MEMBER-1X', maks_pakai: 0, status: 'aktif', ...x } });
  assert.ok(simpan().ok); aturPaket(w, 'MEMBER-1X', { status: 'nonaktif' }); w.admin('adminHapusPaket', { package_id: 'MEMBER-1X' });
  assert.ok(simpan({ status: 'nonaktif' }).ok); assert.equal(w.admin('adminPromo').data[0].status, 'nonaktif');
  assert.equal(kode(simpan({ kode: 'LAIN' })), 'INPUT');
});

// ---------- kocok, grup, dan salin soal ----------
const banyak = n => Array.from({ length: n }, (_, i) => ['TWK', 'TIU'].map(kategori => ({ kategori, grup: i % 2 ? 'Ganjil' : 'Genap', pertanyaan: `${kategori} ${i}`, opsi: { A: 'v' + i, B: 'w', C: 'x', D: 'y', E: 'z' }, kunci: 'C' }))).flat()
  .concat(Array.from({ length: n }, (_, i) => ({ kategori: 'TKP', pertanyaan: 'TKP ' + i, opsi, poin: { A: 1, B: 2, C: 3, D: 4, E: 5 } })));
const muat = (w, access_token) => w.post({ action: 'muatUjian', access_token }).data.soal;
const judul = (soal, k) => soal.filter(q => q.kategori === k).map(q => q.pertanyaan).join();
function kuisBanyak(kocok) {
  const w = siap(), { package_id } = w.admin('adminSimpanPaket', { paket: { nama_paket: 'Kuis Kocok', tipe: 'ujian', harga: 0, jumlah_kuota: 1, durasi_menit: 30, passing_twk: 5, passing_tiu: 5, passing_tkp: 5, status: 'aktif', kocok } }).data;
  assert.ok(w.admin('adminImportSoal', { package_id, soal: banyak(12) }).ok); isiKuota(w, 9);
  return { w, package_id };
}
test('kocok: hanya bagian yang dicentang, di dalam bagiannya, berbeda tiap ujian, dan tetap saat dibuka ulang', () => {
  const { w, package_id } = kuisBanyak(['TKP', 'TWK', 'NGAWUR']); assert.equal(paket(w, package_id).kocok, 'TWK TKP');
  const asli = w.admin('adminSoal', { package_id }).data, a = mulai(w, package_id).data.access_token, satu = muat(w, a);
  assert.deepEqual(satu.map(q => q.kategori), asli.map(q => q.kategori)); assert.deepEqual(muat(w, a), satu);
  assert.notEqual(judul(satu, 'TWK'), judul(asli, 'TWK')); assert.notEqual(judul(satu, 'TKP'), judul(asli, 'TKP')); assert.equal(judul(satu, 'TIU'), judul(asli, 'TIU'));
  assert.deepEqual(satu.map(q => q.question_id).sort(), asli.map(q => q.question_id).sort());
  for (const q of satu) { assert.equal(Object.keys(q.opsi).join(''), 'ABCDE'); assert.ok(!('grup' in q)); }
  aturPaket(w, package_id, { kocok: [] }); assert.deepEqual(muat(w, a), satu); // ujian yang berjalan tidak berubah
  aturPaket(w, package_id, { kocok: ['TWK'] }); w.post({ action: 'selesaiUjian', access_token: a, jawaban: {} });
  assert.notEqual(judul(muat(w, mulai(w, package_id).data.access_token), 'TWK'), judul(satu, 'TWK'));
});
test('kocok pilihan: huruf asli tetap dipakai, nilai dan pembahasan tidak berubah', () => {
  const { w, package_id } = kuisBanyak(['TIU', 'OPSI']), access_token = mulai(w, package_id).data.access_token, soal = muat(w, access_token);
  const asli = Object.fromEntries(w.admin('adminSoal', { package_id }).data.map(q => [q.question_id, q]));
  assert.ok(new Set(soal.map(q => Object.keys(q.opsi).join(''))).size > 10);
  for (const q of soal) for (const [h, teks] of Object.entries(q.opsi)) assert.equal(teks, asli[q.question_id]['opsi_' + h.toLowerCase()]);
  const r = w.post({ action: 'selesaiUjian', access_token, jawaban: Object.fromEntries(soal.map(q => [q.question_id, q.kategori === 'TKP' ? 'E' : 'C'])) }).data;
  assert.deepEqual([r.skor_twk, r.skor_tiu, r.skor_tkp], [60, 60, 60]);
  const d = w.member('pembahasan', { result_id: r.result_id }).data; assert.equal(d.opsi_dikocok, true);
  assert.deepEqual(d.soal.map(q => q.question_id), soal.map(q => q.question_id)); assert.ok(d.soal.every(q => Object.keys(q.opsi).join('') === 'ABCDE'));
});
test('kocok pilihan: gambar dan pilihan yang menyebut pilihan lain tidak dikocok', () => {
  const w = siap(), q = o => ({ question_id: 'Q1', opsi: { A: 'satu', B: 'dua', C: 'tiga', D: 'empat', E: 'lima', ...o } });
  const urut = o => new Set(Array.from({ length: 30 }, (_, i) => Object.keys(w.ctx.kocokOpsi_(q(o), { access_token: 't' + i, kocok: 'OPSI' }).opsi).join(''))).size;
  assert.ok(urut({}) > 15); assert.ok(urut({ E: 'Semua pegawai ikut rapat' }) > 15); assert.ok(urut({ A: 'Kelompok A menang' }) > 15);
  for (const E of ['Semua benar', 'Semua jawaban di atas benar', 'Tidak ada yang benar', 'A dan C', 'Jawaban B, D benar', '']) assert.equal(urut({ E }), 1, E);
});
test('kocok: kuis tamu ikut dikocok, admin versi lama tidak menghapus pengaturannya, database lama tetap jalan', () => {
  const w = siap(); aturPaket(w, 'KUIS-01', { kocok: ['TWK', 'OPSI'] });
  const { kocok, ...lama } = paket(w, 'KUIS-01'); assert.equal(kocok, 'TWK OPSI');
  assert.ok(w.admin('adminSimpanPaket', { paket: lama }).ok); assert.equal(paket(w, 'KUIS-01').kocok, 'TWK OPSI');
  const { access_token } = w.post({ action: 'checkoutGuest', package_id: 'KUIS-01', nama: 'Budi', no_wa: '081234567890' }).data; assert.equal(muat(w, access_token).length, 3); assert.equal(w.baris('Sessions')[0].kocok, 'TWK OPSI');
  for (const [tab, kolom] of [['Packages', 'kocok'], ['Questions', 'grup'], ['Sessions', 'kocok']]) { const d = w.sheets[tab].d; assert.equal(d[0].at(-1), kolom); w.sheets[tab].d = d.map(b => b.slice(0, d[0].length - 1)); }
  assert.equal(muat(w, access_token).length, 3); assert.equal(paket(w, 'KUIS-01').kocok, '');
  w.ctx.setupDatabase(); assert.equal(w.sheets.Questions.d[0].at(-1), 'grup');
});
test('grup: satu, banyak, dan dari daftar; soal lain tidak berubah', () => {
  const { w, package_id } = kuisBanyak([]), ambil = () => w.admin('adminSoal', { package_id }).data, soal = ambil(), sebelum = JSON.stringify(ambil().map(({ grup, ...q }) => q));
  assert.equal(soal.filter(q => q.grup === 'Ganjil').length, 12);
  const id = soal.filter(q => q.kategori === 'TKP').map(q => q.question_id);
  assert.deepEqual(w.admin('adminGrupSoal', { question_ids: id, grup: ' 1/2 Profesionalisme ' }).data, { diubah: 12 }); assert.equal(ambil().filter(q => q.grup === '1/2 Profesionalisme').length, 12);
  assert.deepEqual(w.admin('adminGrupSoal', { daftar: [{ question_id: id[0], grup: 'TIK' }, { question_id: id[1], grup: '' }] }).data, { diubah: 2 });
  assert.deepEqual(ambil().filter(q => q.kategori === 'TKP').slice(0, 3).map(q => q.grup), ['TIK', '', '1/2 Profesionalisme']); assert.equal(JSON.stringify(ambil().map(({ grup, ...q }) => q)), sebelum);
  assert.equal(kode(w.admin('adminGrupSoal', { question_ids: [], grup: 'x' })), 'INPUT'); assert.equal(kode(w.member('adminGrupSoal', { question_ids: id, grup: 'x' })), 'LOGIN');
  const { grup, ...isi } = { ...TWK, pertanyaan: 'Diubah' }; assert.ok(w.admin('adminUbahSoal', { question_id: soal[1].question_id, soal: isi }).ok); assert.equal(ambil()[1].grup, 'Ganjil'); // admin versi lama
});
test('salin soal: berdiri sendiri, gambarnya dipakai bersama sampai soal terakhir dihapus', () => {
  const w = siap(), soal = () => w.admin('adminSoal', { package_id: 'KUIS-01' }).data;
  assert.ok(w.admin('adminImportSoal', { package_id: 'UJIAN-01', soal: [{ ...TIU, pertanyaan: 'Pola?', grup: 'Figural', gambar: PNG }] }).ok);
  const asal = w.admin('adminSoal', { package_id: 'UJIAN-01' }).data.find(q => q.grup === 'Figural'), berkas = () => Object.values(w.drive.berkas).find(f => /^soal-/.test(f.name)).trashed;
  assert.deepEqual(w.admin('adminSalinSoal', { question_ids: [asal.question_id], package_id: 'KUIS-01' }).data, { tersalin: 1 });
  const salin = soal().find(q => q.grup === 'Figural'); assert.notEqual(salin.question_id, asal.question_id);
  assert.deepEqual({ ...salin, question_id: 0, package_id: 0 }, { ...asal, question_id: 0, package_id: 0 });
  w.admin('adminHapusSoal', { question_id: asal.question_id }); assert.ok(!berkas()); w.admin('adminHapusSoal', { question_id: salin.question_id }); assert.ok(berkas());
  for (const package_id of ['MEMBER-1X', 'TIDAK-ADA']) assert.equal(kode(w.admin('adminSalinSoal', { question_ids: [soal()[0].question_id], package_id })), 'PAKET');
  assert.equal(kode(w.admin('adminSalinSoal', { question_ids: ['x'], package_id: 'KUIS-01' })), 'SOAL'); assert.equal(kode(w.member('adminSalinSoal', { question_ids: ['x'], package_id: 'KUIS-01' })), 'LOGIN');
});

// ---------- kontak admin ----------
test('kontak admin: dirapikan, hanya untuk member yang masuk, dan bisa dikosongkan', () => {
  const w = siap(), simpan = (wa, tiktok = '') => w.admin('adminSimpanKontak', { wa, tiktok }), kontak = () => w.member('profil').data.kontak;
  assert.deepEqual(kontak(), { wa: '', tiktok: '' });
  for (const [isi, jadi] of [['0812-3456-7890', '6281234567890'], ['+62 812 3456 7890', '6281234567890'], ['81234567890', '6281234567890'], ['6281234567890', '6281234567890'], ['', '']]) assert.equal(simpan(isi).data.wa, jadi, isi);
  for (const [isi, jadi] of [['@bang.andre', 'bang.andre'], ['https://www.tiktok.com/@bang_andre?lang=id', 'bang_andre'], ['bangandre', 'bangandre']]) assert.equal(simpan('', isi).data.tiktok, jadi, isi);
  for (const [wa, tiktok] of [['12345', ''], ['abc', ''], ['', 'a b'], ['', '<script>']]) assert.equal(kode(simpan(wa, tiktok)), 'INPUT', wa + tiktok);
  simpan('081234567890', '@bangandre'); assert.deepEqual(kontak(), { wa: '6281234567890', tiktok: 'bangandre' }); assert.deepEqual(w.post({ action: 'login', email: 'sari@mail.com', password: 'password1' }).data.profil.kontak, kontak());
  assert.ok(!JSON.stringify([w.post({ action: 'daftarPaket' }), w.post({ action: 'qris' })]).includes('6281234567890')); assert.equal(kode(w.member('adminSimpanKontak', { wa: '081', tiktok: '' })), 'LOGIN'); assert.equal(kode(w.post({ action: 'adminKontak' })), 'LOGIN');
  simpan('', ''); assert.deepEqual(kontak(), { wa: '', tiktok: '' });
});
