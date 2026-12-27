const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('crypto');
const buat = require('./gas-palsu');
const SERVER_KEY = 'SERVER-KEY-UJI', KEY = 'SIGNATURE-KEY-UJI';
const opsi = { A: '1/2', B: '=1+1', C: '10', D: 'd', E: 'e' };
const TWK = { kategori: 'TWK', pertanyaan: 'P1', opsi, kunci: 'B', pembahasan: 'RAHASIA' };
const TIU = { ...TWK, kategori: 'TIU', kunci: 'A' };
const TKP = { kategori: 'TKP', pertanyaan: 'P3', opsi, poin: { A: 3, B: 5, C: 1, D: 4, E: 2 } };

function siap() {
  const w = buat();
  Object.assign(w.props, { MIDTRANS_SERVER_KEY: SERVER_KEY, MIDTRANS_SIGNATURE_KEY: KEY, ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'rahasia-admin' });
  w.ctx.setupDatabase(); w.ctx.isiPaketContoh();
  w.admin = w.post({ action: 'adminLogin', username: 'admin', password: 'rahasia-admin' }).data.token;
  for (const package_id of ['KUIS-01', 'UJIAN-01']) {
    const r = w.post({ action: 'adminImportSoal', token: w.admin, package_id, soal: [TKP, TWK, TIU] });
    assert.deepEqual(r, { ok: true, data: { tersimpan: 3 } });
  }
  return w;
}
const notif = (id, amount, x = {}) => {
  const n = { order_id: id, status_code: '200', gross_amount: amount + '.00', transaction_status: 'settlement', ...x };
  n.signature_key = x.signature_key || crypto.createHash('sha512').update(n.order_id + n.status_code + n.gross_amount + KEY).digest('hex');
  return n;
};
const tamu = (w, x = {}) => w.post({ action: 'checkoutGuest', package_id: 'KUIS-01', nama: 'Budi', no_wa: '081234567890', ...x });
const member = w => w.post({ action: 'registrasi', nama: 'Sari', email: 'Sari@Mail.com', password: 'password1' }).data.token;
const beli = (w, x = {}) => w.post({ action: 'checkoutMember', token: w.member ||= member(w), package_id: 'MEMBER-1X', ...x });
const simpan = (w, paket) => w.post({ action: 'adminSimpanPaket', token: w.admin, paket });
const paketAdmin = (w, id) => w.post({ action: 'adminPaket', token: w.admin }).data.find(p => p.package_id === id);
const kode = r => r.error && r.error.kode;

test('harga dibaca dari sheet, bukan dari browser', () => {
  const w = siap(); beli(w, { harga: 1, amount: 1, gross_amount: 1 });
  const f = w.fetches[0];
  assert.match(f.url, /^https:\/\/app\.sandbox\.midtrans\.com\/snap\/v1\/transactions$/);
  assert.equal(JSON.parse(f.o.payload).transaction_details.gross_amount, 15000);
  assert.equal(w.baris('Transactions')[0].amount, 15000);
});
test('kuis tamu langsung terbuka tanpa Midtrans, dan tamu tidak bisa membuka tipe lain', () => {
  const w = siap(), { access_token } = tamu(w).data;
  assert.equal(w.post({ action: 'muatUjian', access_token }).data.soal.length, 3);
  for (const package_id of ['UJIAN-01', 'MEMBER-1X']) assert.equal(kode(tamu(w, { package_id })), 'PAKET');
  assert.equal(w.fetches.length, 0);
});
test('harga: guest dan ujian harus 0, member harus berbayar', () => {
  const w = siap();
  for (const id of ['KUIS-01', 'UJIAN-01']) {
    const p = paketAdmin(w, id);
    for (const harga of [15000, '1', '', null, -1]) assert.equal(kode(simpan(w, { ...p, harga })), 'INPUT');
    assert.ok(simpan(w, { ...p, harga: '0' }).ok);
  }
  assert.equal(kode(simpan(w, { ...paketAdmin(w, 'MEMBER-1X'), harga: 0 })), 'INPUT');
  assert.equal(kode(simpan(w, { ...paketAdmin(w, 'KUIS-01'), tipe: 'gratis' })), 'INPUT');
});
test('kuis tamu lama yang berharga atau harganya kosong ditolak, tidak digratiskan', () => {
  const w = siap(), h = w.sheets.Packages.d, kolom = h[0].indexOf('harga');
  for (const harga of [15000, '']) {
    h[1][kolom] = harga;
    assert.equal(kode(tamu(w, { harga: 0 })), 'HARGA');
  }
  assert.equal(w.fetches.length, 0); assert.equal(w.baris('Transactions').length, 0);
});
test('data lama: order tamu berbayar tetap bisa lunas dan dikerjakan', () => {
  const w = siap(), order = { order_id: 'TRX-LAMA', snap_token: 'snap-lama' };
  w.ctx.tabel_('Transactions').tambah([{ ...order, tipe: 'guest', nama: 'Budi', no_wa: '081234567890', package_id: 'KUIS-01', amount: 15000, status: 'pending', created_at: '2026-12-01T10:00:00+07:00' }]);
  w.post(notif('TRX-LAMA', 15000));
  const { access_token, status } = w.post({ action: 'cekPembayaran', ...order }).data;
  assert.equal(status, 'paid');
  assert.ok(simpan(w, { ...paketAdmin(w, 'KUIS-01'), tipe: 'ujian' }).ok); // link lama tetap jalan walau tipenya diubah
  assert.equal(w.post({ action: 'muatUjian', access_token }).data.soal.length, 3);
  assert.equal(w.post({ action: 'selesaiUjian', access_token, jawaban: {} }).data.total_skor, 0);
});
test('data lama: sesi member di kuis guest bisa dilanjutkan tanpa kuota, riwayat dan pembahasan tetap ada', () => {
  const w = siap(), token = member(w), { user_id } = w.baris('Users')[0], access_token = 'a'.repeat(48);
  w.ctx.tabel_('Sessions').tambah([{ access_token, order_id: 'UJIAN-LAMA', user_id, nama: 'Sari', package_id: 'KUIS-01', waktu_mulai: new Date().toISOString(), waktu_batas: new Date(Date.now() + 3600e3).toISOString(), status: 'berjalan' }]);
  const mulai = () => w.post({ action: 'mulaiUjianMember', token, package_id: 'KUIS-01' });
  assert.deepEqual(mulai().data, { access_token, lanjutan: true });
  assert.ok(w.post({ action: 'selesaiUjian', access_token, jawaban: {} }).ok);
  const [r] = w.post({ action: 'riwayat', token }).data;
  assert.equal(r.nama_paket, 'Kuis Gratis SKD');
  assert.equal(w.post({ action: 'pembahasan', token, result_id: r.result_id }).data.soal.length, 3);
  assert.equal(kode(mulai()), 'PAKET'); // sesi baru di kuis gratis ditolak
});
test('QRIS: awal dari Drive, bisa diganti gambar besar, dihapus, lalu dipasang lagi', () => {
  const w = siap(), aksi = (action, d = {}, token = w.admin) => w.post({ action, token, ...d }), tampil = () => w.post({ action: 'qris' }).data;
  const besar = 'data:image/jpeg;base64,' + 'Ab+/'.repeat(50000) + 'AA==', kecil = 'data:image/png;base64,iVBORw0=';
  const bukanAdmin = member(w);
  delete w.sheets.Settings; // database lama belum punya tab ini
  assert.match(tampil().gambar, /^https:\/\/lh3\.googleusercontent\.com\/d\//);
  for (const a of ['adminSimpanQris', 'adminHapusQris']) assert.equal(kode(aksi(a, { gambar: kecil }, bukanAdmin)), 'LOGIN');
  for (const g of ['', 'https://x.id/a.jpg', 'data:image/svg+xml;base64,AAAA', kecil + '"', 'data:image/jpeg;base64,' + 'A'.repeat(700000)]) assert.equal(kode(aksi('adminSimpanQris', { gambar: g })), 'INPUT');
  assert.ok(aksi('adminSimpanQris', { gambar: besar }).ok); assert.equal(tampil().gambar, besar);
  assert.ok(w.baris('Settings').every(b => String(b.nilai).length < 50000));
  assert.ok(aksi('adminSimpanQris', { gambar: kecil }).ok); assert.deepEqual(tampil(), { gambar: kecil, unduh: kecil }); assert.equal(w.baris('Settings').length, 2);
  assert.ok(aksi('adminHapusQris').ok); assert.equal(tampil().gambar, '');
  assert.ok(aksi('adminSimpanQris', { gambar: besar }).ok); assert.equal(tampil().gambar, besar);
});
test('mode production memakai host production', () => {
  const w = siap(); w.props.MIDTRANS_IS_PRODUCTION = 'true'; beli(w);
  assert.match(w.fetches[0].url, /^https:\/\/app\.midtrans\.com\//);
});
test('webhook palsu ditolak', () => {
  const w = siap(), t = beli(w).data;
  w.post(notif(t.order_id, 15000, { signature_key: 'a'.repeat(128) }));
  assert.equal(w.baris('Transactions')[0].status, 'pending');
});
test('webhook dibalas langsung tanpa redirect ContentService', () => {
  const w = siap(), t = beli(w).data;
  assert.equal(w.post(notif(t.order_id, 15000)).jenis, 'html');
});
test('nominal beda, fraud challenge, dan status 201 tidak dianggap lunas', () => {
  for (const [a, x] of [[1, {}], [15000, { transaction_status: 'capture', fraud_status: 'challenge' }], [15000, { status_code: '201' }], [15000, { transaction_status: 'deny' }]]) {
    const w = siap(), t = beli(w).data; w.post(notif(t.order_id, a, x));
    assert.equal(w.baris('Transactions')[0].status, 'pending');
  }
});
test('status paid tidak turun jadi expire; expire bisa jadi paid', () => {
  const w = siap(), t = beli(w).data;
  w.post(notif(t.order_id, 15000, { transaction_status: 'expire', status_code: '202' })); assert.equal(w.baris('Transactions')[0].status, 'expire');
  w.post(notif(t.order_id, 15000)); assert.equal(w.baris('Transactions')[0].status, 'paid');
  w.post(notif(t.order_id, 15000, { transaction_status: 'expire', status_code: '202' })); assert.equal(w.baris('Transactions')[0].status, 'paid');
});
test('alur tamu: ujian tanpa kunci, skor server, kirim ulang aman', () => {
  const w = siap(), { access_token } = tamu(w).data;
  const u = w.post({ action: 'muatUjian', access_token }).data;
  assert.doesNotMatch(JSON.stringify(u), /poin|pembahasan|RAHASIA|kunci/i);
  assert.deepEqual(u.soal.map(s => s.kategori), ['TWK', 'TIU', 'TKP']);
  assert.deepEqual(u.soal[0].opsi, opsi); // "1/2", "=1+1", "10" tidak berubah
  const [a, b, c] = u.soal.map(s => s.question_id);
  w.geser = 60000;
  assert.equal(w.post({ action: 'muatUjian', access_token }).data.waktu_batas, u.waktu_batas); // refresh tidak reset timer
  const h = w.post({ action: 'selesaiUjian', access_token, jawaban: { [a]: 'B', [b]: 'C', [c]: 'D', palsu: 'A' } }).data;
  assert.deepEqual([h.skor_twk, h.skor_tiu, h.skor_tkp, h.total_skor, h.status_lulus], [5, 0, 4, 9, 'Tidak Lulus']);
  const h2 = w.post({ action: 'selesaiUjian', access_token, jawaban: { [a]: 'B', [b]: 'A', [c]: 'B' } }).data;
  assert.deepEqual(h2, h); assert.equal(w.baris('Results').length, 1);
  assert.equal(w.post({ action: 'muatUjian', access_token }).data.selesai, true);
});
test('lulus hanya kalau ketiga passing grade tercapai', () => {
  const w = siap();
  assert.ok(simpan(w, { ...paketAdmin(w, 'KUIS-01'), passing_twk: 5, passing_tiu: 5, passing_tkp: 5 }).ok);
  for (const [tkp, harap] of [['B', 'Lulus'], ['D', 'Tidak Lulus']]) {
    const { access_token } = tamu(w).data;
    const [a, b, c] = w.post({ action: 'muatUjian', access_token }).data.soal.map(s => s.question_id);
    assert.equal(w.post({ action: 'selesaiUjian', access_token, jawaban: { [a]: 'B', [b]: 'A', [c]: tkp } }).data.status_lulus, harap);
  }
});
test('jawaban ditolak setelah batas waktu + toleransi', () => {
  const w = siap(), { access_token } = tamu(w).data; w.post({ action: 'muatUjian', access_token });
  w.geser = 116 * 60000;
  assert.equal(kode(w.post({ action: 'selesaiUjian', access_token, jawaban: {} })), 'WAKTU');
});
test('webhook hilang: cekPembayaran bertanya ke Midtrans', () => {
  const w = siap(), t = beli(w).data; w.statusMidtrans[t.order_id] = notif(t.order_id, 15000);
  assert.equal(w.post({ action: 'cekPembayaran', ...t }).data.status, 'paid');
});
test('member: paket sekali ujian lewat Midtrans, wajib login, menambah 1 kuota', () => {
  const w = siap(), t = beli(w).data, cek = snap_token => w.post({ action: 'cekPembayaran', order_id: t.order_id, snap_token });
  assert.equal(kode(cek('tebak')), 'TRANSAKSI'); assert.equal(cek(t.snap_token).data.status, 'pending');
  w.post(notif(t.order_id, 15000));
  assert.deepEqual(cek(t.snap_token).data, { status: 'paid', tipe: 'member', access_token: '' });
  assert.equal(w.post({ action: 'profil', token: w.member }).data.kuota_tryout, 1);
  assert.equal(kode(beli(w, { token: '' })), 'LOGIN');
  for (const package_id of ['KUIS-01', 'UJIAN-01']) assert.equal(kode(beli(w, { package_id })), 'PAKET');
});
test('member: webhook ganda menambah kuota sekali, ujian memotong satu', () => {
  const w = siap(), token = member(w);
  assert.equal(kode(w.post({ action: 'mulaiUjianMember', token, package_id: 'UJIAN-01' })), 'KUOTA');
  const t = w.post({ action: 'checkoutMember', token, package_id: 'MEMBER-5X' }).data;
  w.post(notif(t.order_id, 60000)); w.post(notif(t.order_id, 60000));
  assert.equal(w.post({ action: 'profil', token }).data.kuota_tryout, 5);
  for (const package_id of ['KUIS-01', 'MEMBER-5X', undefined]) assert.equal(kode(w.post({ action: 'mulaiUjianMember', token, package_id })), 'PAKET');
  const s1 = w.post({ action: 'mulaiUjianMember', token, package_id: 'UJIAN-01' }).data, s2 = w.post({ action: 'mulaiUjianMember', token, package_id: 'UJIAN-01' }).data;
  assert.equal(s1.access_token, s2.access_token);
  assert.equal(w.post({ action: 'profil', token }).data.kuota_tryout, 4);
  w.post({ action: 'selesaiUjian', access_token: s1.access_token, jawaban: {} });
  const [r] = w.post({ action: 'riwayat', token }).data;
  assert.match(JSON.stringify(w.post({ action: 'pembahasan', token, result_id: r.result_id }).data), /RAHASIA/);
  const lain = w.post({ action: 'registrasi', nama: 'Lain', email: 'l@m.id', password: 'password1' }).data.token;
  assert.equal(kode(w.post({ action: 'pembahasan', token: lain, result_id: r.result_id })), 'HASIL');
});
test('login: email ganda, password salah, blokir, password tidak tersimpan polos', () => {
  const w = siap(); member(w);
  assert.equal(kode(w.post({ action: 'registrasi', nama: 'Sari', email: 'sari@mail.com', password: 'password1' })), 'EMAIL');
  assert.ok(w.post({ action: 'login', email: 'sari@mail.com', password: 'password1' }).ok);
  assert.doesNotMatch(JSON.stringify(w.sheets.Users.d), /password1/);
  for (let i = 0; i < 5; i++) assert.equal(kode(w.post({ action: 'login', email: 'sari@mail.com', password: 'x' })), 'LOGIN');
  assert.equal(kode(w.post({ action: 'login', email: 'sari@mail.com', password: 'password1' })), 'BLOKIR');
});
test('aksi admin menolak token member, token palsu, dan tanpa token', () => {
  const w = siap(), m = member(w);
  for (const token of [m, '', 'a.b', w.admin.slice(0, -1) + (w.admin.endsWith('0') ? '1' : '0')])
    assert.equal(kode(w.post({ action: 'adminTransaksi', token })), 'LOGIN');
  assert.equal(kode(w.post({ action: 'constructor' })), 'AKSI');
  assert.equal(kode(w.post('bukan json')), 'FORMAT');
});
test('import: satu soal salah membatalkan semua', () => {
  const w = siap(), { E: _, ...empat } = opsi;
  for (const s of [{ ...TWK, opsi: empat }, { ...TKP, poin: { ...TKP.poin, A: 6 } }, { ...TWK, kunci: 'F' }])
    assert.equal(kode(w.post({ action: 'adminImportSoal', token: w.admin, package_id: 'KUIS-01', soal: [TWK, s] })), 'SOAL');
  assert.equal(w.baris('Questions').length, 6);
});
test('ubah dan hapus soal; rumus dari user tidak pernah jadi rumus; nol WA tetap ada', () => {
  const w = siap();
  const q = w.post({ action: 'adminSoal', token: w.admin, package_id: 'KUIS-01' }).data[0];
  assert.ok(w.post({ action: 'adminUbahSoal', token: w.admin, question_id: q.question_id, soal: { ...TWK, pertanyaan: 'baru' } }).ok);
  assert.ok(w.post({ action: 'adminHapusSoal', token: w.admin, question_id: q.question_id }).ok);
  assert.equal(w.baris('Questions').length, 5);
  tamu(w, { nama: '=HYPERLINK("x")' });
  const t = w.baris('Transactions')[0];
  assert.equal(t.nama, '=HYPERLINK("x")'); assert.equal(t.no_wa, '081234567890');
});
test('Snap gagal: transaksi ditutup dan pesan aman', () => {
  const w = siap(); w.snapGagal = true;
  assert.equal(kode(beli(w)), 'MIDTRANS'); assert.equal(w.baris('Transactions')[0].status, 'expire');
});
// ---------- kode promo ----------
const adminBaru = w => w.post({ action: 'adminLogin', username: 'admin', password: 'rahasia-admin' }).data.token; // token admin hanya 8 jam
const promo = (w, x = {}) => w.post({ action: 'adminSimpanPromo', token: w.admin, promo: { kode: 'hemat10', jenis: 'persen', besar: 10, package_id: '', maks_pakai: 0, berlaku_sampai: '', status: 'aktif', ...x } });
const lunasi = (w, t) => w.post(notif(t.order_id, t.amount));

test('promo: potongan persen dan rupiah dihitung server, harga dari browser diabaikan', () => {
  const w = siap();
  assert.ok(promo(w).ok);
  assert.deepEqual(w.post({ action: 'cekPromo', token: w.member = member(w), kode: ' Hemat10 ' }).data.harga, { 'MEMBER-1X': 13500, 'MEMBER-5X': 54000, 'MEMBER-10X': 90000 });
  const t = beli(w, { kode_promo: 'hemat10', amount: 1, harga: 1 }).data;
  assert.equal(t.amount, 13500);
  assert.equal(JSON.parse(w.fetches[0].o.payload).transaction_details.gross_amount, 13500);
  const trx = w.baris('Transactions')[0];
  assert.deepEqual([trx.amount, trx.kode_promo, trx.potongan], [13500, 'HEMAT10', 1500]);
  lunasi(w, t);
  assert.equal(w.post({ action: 'profil', token: w.member }).data.kuota_tryout, 1);
  assert.ok(promo(w, { kode: 'POTONG5RB', jenis: 'rupiah', besar: 5000, package_id: 'MEMBER-5X' }).ok);
  assert.deepEqual(w.post({ action: 'cekPromo', token: w.member, kode: 'potong5rb' }).data.harga, { 'MEMBER-5X': 55000 });
  assert.equal(kode(beli(w, { kode_promo: 'POTONG5RB' })), 'PROMO'); // bukan untuk paket 1x
});
test('promo: sekali per akun, batas pemakaian, kedaluwarsa, nonaktif, dan sisa bayar minimal', () => {
  const w = siap();
  assert.ok(promo(w, { maks_pakai: 1 }).ok);
  lunasi(w, beli(w, { kode_promo: 'HEMAT10' }).data);
  assert.equal(kode(beli(w, { kode_promo: 'HEMAT10' })), 'PROMO'); // akun yang sama
  const lain = w.post({ action: 'registrasi', nama: 'Lain', email: 'l@m.id', password: 'password1' }).data.token;
  assert.equal(kode(beli(w, { token: lain, kode_promo: 'HEMAT10' })), 'PROMO'); // jatah habis
  assert.equal(w.post({ action: 'adminPromo', token: w.admin }).data[0].terpakai, 1);
  assert.ok(promo(w, { kode: 'LAMA', berlaku_sampai: '2026-01-01' }).ok);
  assert.ok(promo(w, { kode: 'MATI', status: 'nonaktif' }).ok);
  assert.ok(promo(w, { kode: 'HABIS', jenis: 'rupiah', besar: 15000 }).ok);
  for (const k of ['LAMA', 'MATI', 'TIDAKADA']) assert.equal(kode(beli(w, { token: lain, kode_promo: k })), 'PROMO');
  beli(w, { token: lain, package_id: 'MEMBER-1X', kode_promo: 'HABIS' });
  const t = w.baris('Transactions').at(-1); assert.deepEqual([t.amount, t.potongan], [1000, 14000]); // potongan penuh menyisakan Rp1.000
  assert.ok(beli(w, { token: lain, package_id: 'MEMBER-5X', kode_promo: 'HABIS' }).ok);
});
test('promo: kode 99% dan 100% menjadikan semua paket Rp1.000', () => {
  const w = siap(); w.member = member(w); const harga = k => w.post({ action: 'cekPromo', token: w.member, kode: k }).data.harga;
  for (const besar of [99, 100]) {
    assert.ok(promo(w, { kode: 'KHUSUS', besar }).ok);
    assert.deepEqual(harga('KHUSUS'), { 'MEMBER-1X': 1000, 'MEMBER-5X': 1000, 'MEMBER-10X': 1000 });
  }
});
test('promo: checkout ulang dengan pesanan sendiri yang masih menunggu tidak terblokir', () => {
  const w = siap(); assert.ok(promo(w, { maks_pakai: 1 }).ok);
  assert.ok(beli(w, { kode_promo: 'HEMAT10' }).ok);
  assert.ok(beli(w, { kode_promo: 'HEMAT10' }).ok);
  const lain = w.post({ action: 'registrasi', nama: 'Lain', email: 'l@m.id', password: 'password1' }).data.token;
  assert.equal(kode(beli(w, { token: lain, kode_promo: 'HEMAT10' })), 'PROMO'); // dipesan orang lain, tunggu 24 jam
  w.geser = 25 * 3600e3;
  assert.ok(beli(w, { token: w.post({ action: 'login', email: 'l@m.id', password: 'password1' }).data.token, kode_promo: 'HEMAT10' }).ok);
});
test('promo: tebakan kode dibatasi, wajib login, dan validasi admin', () => {
  const w = siap(), token = member(w);
  assert.equal(kode(w.post({ action: 'cekPromo', kode: 'X' })), 'LOGIN');
  for (let i = 0; i < 10; i++) assert.equal(kode(w.post({ action: 'cekPromo', token, kode: 'TEBAK' + i })), 'PROMO');
  assert.ok(promo(w).ok);
  assert.equal(kode(w.post({ action: 'cekPromo', token, kode: 'HEMAT10' })), 'BLOKIR');
  for (const x of [{ kode: 'a b' }, { kode: '=1+1' }, { jenis: 'gratis' }, { besar: 101 }, { besar: 0 }, { package_id: 'KUIS-01' }, { berlaku_sampai: '31-12-2026' }, { maks_pakai: -1 }])
    assert.equal(kode(promo(w, x)), 'INPUT', JSON.stringify(x));
  assert.equal(kode(w.post({ action: 'adminSimpanPromo', token, promo: {} })), 'LOGIN');
  assert.ok(promo(w, { besar: 20 }).ok); // kode sama = ubah, bukan tambah
  assert.deepEqual(w.post({ action: 'adminPromo', token: w.admin }).data.map(p => [p.kode, p.besar]), [['HEMAT10', 20]]);
  assert.ok(w.post({ action: 'adminHapusPromo', token: w.admin, kode: 'hemat10' }).ok);
  assert.equal(w.baris('Promos').length, 0);
});
test('promo: database lama tanpa tab Promos dan kolom baru tetap jalan, setup menambah kolom', () => {
  const w = siap(), t = w.sheets.Transactions.d;
  delete w.sheets.Promos; t[0] = t[0].slice(0, 12);
  assert.ok(beli(w).ok);
  assert.equal(kode(beli(w, { kode_promo: 'HEMAT10' })), 'PROMO');
  w.ctx.setupDatabase();
  assert.equal(t[0].slice(12).join(), 'kode_promo,potongan,metode,dikonfirmasi'); assert.ok(w.sheets.Promos);
});

// ---------- bersihkan data tamu ----------
test('hapus data tamu: hanya tamu gratis yang lama, ujian berjalan dan data member aman', () => {
  const w = siap(), hapus = x => w.post({ action: 'adminHapusTamu', token: adminBaru(w), hari: 30, ...x });
  const lama = tamu(w, { nama: '=Lama' }).data.access_token; w.post({ action: 'muatUjian', access_token: lama }); w.post({ action: 'selesaiUjian', access_token: lama, jawaban: {} });
  const belumMulai = tamu(w).data.access_token;
  w.geser = 31 * 86400e3;
  const berjalan = tamu(w).data.access_token; w.post({ action: 'muatUjian', access_token: berjalan });
  const baru = tamu(w).data.access_token;
  const m = beli(w).data; lunasi(w, m);
  const s = w.post({ action: 'mulaiUjianMember', token: w.member, package_id: 'UJIAN-01' }).data; w.post({ action: 'selesaiUjian', access_token: s.access_token, jawaban: {} });
  const awal = ['Transactions', 'Sessions', 'Results'].map(n => w.baris(n).length);
  assert.deepEqual(hapus({ cek: true }).data, { transaksi: 2, sesi: 1, hasil: 1 });
  assert.deepEqual(['Transactions', 'Sessions', 'Results'].map(n => w.baris(n).length), awal); // cek tidak menghapus
  assert.deepEqual(hapus().data, { transaksi: 2, sesi: 1, hasil: 1 });
  for (const a of [lama, belumMulai]) assert.equal(kode(w.post({ action: 'muatUjian', access_token: a })), 'TOKEN');
  for (const a of [berjalan, baru]) assert.equal(w.post({ action: 'muatUjian', access_token: a }).data.selesai, false);
  assert.equal(w.post({ action: 'riwayat', token: w.member }).data.length, 1);
  assert.equal(w.baris('Transactions').find(t => t.tipe === 'member').status, 'paid');
  assert.equal(w.baris('Transactions').find(t => t.tipe === 'guest').no_wa, '081234567890'); // nol di depan tetap ada setelah ditulis ulang
  assert.deepEqual(hapus().data, { transaksi: 0, sesi: 0, hasil: 0 });
});
test('hapus data tamu: sesi tamu yang masih berjalan tidak dihapus walau transaksinya lama', () => {
  const w = siap(), a = tamu(w).data.access_token;
  w.geser = 2 * 86400e3; w.post({ action: 'muatUjian', access_token: a });
  assert.deepEqual(w.post({ action: 'adminHapusTamu', token: adminBaru(w), hari: 1 }).data, { transaksi: 0, sesi: 0, hasil: 0 });
  for (const hari of [0, -1, 'x', 4000]) assert.equal(kode(w.post({ action: 'adminHapusTamu', token: adminBaru(w), hari })), 'INPUT');
  assert.equal(kode(w.post({ action: 'adminHapusTamu', token: member(w), hari: 1 })), 'LOGIN');
});
// ---------- gambar soal figural (Google Drive) ----------
const PNG = 'data:image/png;base64,iVBORw0KGgoA' + 'AAAA'.repeat(3000), PNG2 = 'data:image/png;base64,iVBORw0KGgoB' + 'BBBB'.repeat(10) + 'AAA=';
const KOSONG = { A: '', B: '', C: '', D: '', E: '' };
const FIGURAL = { kategori: 'TIU', pertanyaan: 'Pola manakah?', opsi: KOSONG, kunci: 'C', gambar: PNG };
const impor = (w, soal, package_id = 'KUIS-01') => w.post({ action: 'adminImportSoal', token: w.admin, package_id, soal });
const soalAdmin = (w, id = 'KUIS-01') => w.post({ action: 'adminSoal', token: w.admin, package_id: id }).data;
const ubahSoal = (w, question_id, soal) => w.post({ action: 'adminUbahSoal', token: w.admin, question_id, soal });
const berkas = w => Object.values(w.drive.berkas).filter(f => f.mimeType !== 'application/vnd.google-apps.folder');
const aktif = w => berkas(w).filter(f => !f.trashed);
const figural = (w, id) => soalAdmin(w, id).find(q => q.pertanyaan === 'Pola manakah?');

test('gambar soal: disimpan privat di folder Drive, muatUjian ringan, gambar diambil per soal lewat token sesi', () => {
  const w = siap();
  assert.ok(impor(w, [FIGURAL]).ok); assert.ok(impor(w, [{ ...FIGURAL, gambar: PNG2 }], 'UJIAN-01').ok);
  const folder = Object.values(w.drive.berkas).filter(f => f.mimeType === 'application/vnd.google-apps.folder');
  assert.equal(folder.length, 1); assert.equal(folder[0].name, 'Gambar Soal Tryout CPNS'); assert.equal(w.props.FOLDER_GAMBAR_ID, folder[0].id);
  assert.equal(berkas(w).length, 2); assert.ok(berkas(w).every(f => f.parents[0] === folder[0].id && f.mimeType === 'image/png'));
  assert.equal(w.drive.izin, 0); // tidak pernah dibagikan
  const q = figural(w); assert.match(q.gambar_url, /^drive:/);
  const { access_token } = tamu(w).data, u = w.post({ action: 'muatUjian', access_token }).data, f = u.soal.find(s => s.question_id === q.question_id);
  assert.deepEqual([f.ada_gambar, f.gambar_url, f.opsi], [true, '', KOSONG]);
  assert.doesNotMatch(JSON.stringify(u), new RegExp(q.gambar_url.slice(6) + '|drive:|poin|pembahasan|RAHASIA|kunci', 'i'));
  assert.equal(u.soal.filter(s => s.ada_gambar).length, 1);
  const ambil = x => w.post({ action: 'gambarSoal', access_token, ...x });
  assert.equal(ambil({ question_id: q.question_id }).data.gambar, PNG);
  const lain = soalAdmin(w, 'UJIAN-01').find(x => x.gambar_url).question_id;
  for (const x of [{ question_id: lain }, { question_id: q.question_id, access_token: 'b'.repeat(48) }, { question_id: q.question_id, access_token: '' }, { question_id: soalAdmin(w)[0].question_id }])
    assert.ok(['TOKEN', 'GAMBAR'].includes(kode(ambil(x))), JSON.stringify(x));
  assert.equal(w.post({ action: 'adminGambarSoal', token: w.admin, question_id: lain }).data.gambar, PNG2);
  assert.equal(kode(w.post({ action: 'adminGambarSoal', token: member(w), question_id: lain })), 'LOGIN');
});
test('gambar soal: isi berkas diperiksa server, soal tanpa gambar wajib teks opsi, import yang gagal tidak meninggalkan berkas', () => {
  const w = siap(), awal = w.baris('Questions').length;
  for (const gambar of ['data:image/svg+xml;base64,PHN2Zz4=', 'https://x.id/a.png', 'data:image/png;base64,PGh0bWw+PC9odG1sPg==', 'data:image/png;base64,iVBORw0KGgo"><b', 'data:image/png;base64,iVBORw0KGgo' + 'A'.repeat(1400000), 'data:text/html;base64,iVBORw0KGgo'])
    assert.equal(kode(impor(w, [FIGURAL, { ...FIGURAL, gambar }])), 'SOAL', gambar.slice(0, 40));
  for (const x of [{ gambar: undefined }, { gambar: undefined, gambar_url: 'drive:' + 'x'.repeat(20) }]) assert.equal(kode(impor(w, [{ ...FIGURAL, ...x }])), 'SOAL');
  assert.equal(berkas(w).length, 0); assert.equal(w.baris('Questions').length, awal);
  assert.equal(kode(impor(w, [FIGURAL], 'TIDAK-ADA')), 'PAKET');
  assert.equal(aktif(w).length, 0); // terunggah lalu dipindah ke sampah
  for (const gambar of ['data:image/jpeg;base64,/9j/4AAQ', 'data:image/webp;base64,UklGRgAAAABXRUJQ']) assert.ok(impor(w, [{ ...FIGURAL, gambar }]).ok, gambar);
  assert.deepEqual(aktif(w).map(f => f.mimeType), ['image/jpeg', 'image/webp']);
  assert.ok(impor(w, [{ ...FIGURAL, gambar: undefined, gambar_url: 'https://x.id/lama.png' }]).ok); // alamat https lama tetap berlaku
});
test('gambar soal: ganti, pertahankan, hapus, dan ganti ke https memindah berkas lama ke sampah', () => {
  const w = siap(); impor(w, [FIGURAL, { ...FIGURAL, pertanyaan: 'Kedua?' }]);
  const a = figural(w), b = soalAdmin(w).find(q => q.pertanyaan === 'Kedua?'), id = u => u.slice(6);
  assert.ok(ubahSoal(w, a.question_id, { ...FIGURAL, gambar: PNG2 }).ok);
  const a2 = figural(w); assert.notEqual(a2.gambar_url, a.gambar_url);
  assert.equal(w.drive.berkas[id(a.gambar_url)].trashed, true); // ke sampah, tidak dihapus permanen
  assert.equal(w.post({ action: 'adminGambarSoal', token: w.admin, question_id: a.question_id }).data.gambar, PNG2);
  assert.ok(ubahSoal(w, a.question_id, { ...FIGURAL, gambar: undefined, pertanyaan: 'Pola manakah?', gambar_url: '' }).ok); // tanpa field gambar = gambar lama tetap
  assert.equal(figural(w).gambar_url, a2.gambar_url); assert.equal(w.drive.berkas[id(a2.gambar_url)].trashed, false);
  assert.equal(kode(ubahSoal(w, a.question_id, { ...FIGURAL, gambar: '' })), 'INPUT'); // dihapus padahal opsi kosong
  assert.equal(w.drive.berkas[id(a2.gambar_url)].trashed, false);
  assert.ok(ubahSoal(w, a.question_id, { ...FIGURAL, gambar: undefined, gambar_url: 'https://x.id/baru.png' }).ok);
  assert.equal(figural(w).gambar_url, 'https://x.id/baru.png'); assert.equal(w.drive.berkas[id(a2.gambar_url)].trashed, true);
  assert.ok(w.post({ action: 'adminHapusSoal', token: w.admin, question_id: b.question_id }).ok);
  assert.equal(w.drive.berkas[id(b.gambar_url)].trashed, true);
  assert.equal(kode(ubahSoal(w, a.question_id, { ...FIGURAL, gambar: undefined, gambar_url: b.gambar_url })), 'INPUT'); // ID Drive dari browser ditolak
  assert.equal(figural(w).question_id, a.question_id);
});
test('gambar soal: pembahasan member mengambil gambar lewat hasilnya sendiri', () => {
  const w = siap(); impor(w, [FIGURAL], 'UJIAN-01');
  lunasi(w, beli(w).data);
  const s = w.post({ action: 'mulaiUjianMember', token: w.member, package_id: 'UJIAN-01' }).data;
  w.post({ action: 'selesaiUjian', access_token: s.access_token, jawaban: {} });
  assert.equal(kode(w.post({ action: 'gambarSoal', access_token: s.access_token, question_id: figural(w, 'UJIAN-01').question_id })), 'GAMBAR'); // ujian selesai
  const [r] = w.post({ action: 'riwayat', token: w.member }).data, p = w.post({ action: 'pembahasan', token: w.member, result_id: r.result_id }).data;
  const q = p.soal.find(x => x.ada_gambar), ambil = token => w.post({ action: 'gambarPembahasan', token, result_id: r.result_id, question_id: q.question_id });
  assert.equal(ambil(w.member).data.gambar, PNG);
  assert.equal(kode(ambil(w.post({ action: 'registrasi', nama: 'Lain', email: 'l@m.id', password: 'password1' }).data.token)), 'HASIL');
});
test('hasil membawa jumlah soal tiap bagian untuk menggambar nilai tertinggi', () => {
  const w = siap(), token = tamu(w).data.access_token, buka = () => w.post({ action: 'muatUjian', access_token: token }).data;
  assert.equal(buka().soal.length, 3);
  assert.deepEqual(w.post({ action: 'selesaiUjian', access_token: token, jawaban: {} }).data.soal, { TWK: 1, TIU: 1, TKP: 1 });
  assert.deepEqual(buka().hasil.soal, { TWK: 1, TIU: 1, TKP: 1 }); assert.equal(buka().hasil.package_id, 'KUIS-01');
  assert.deepEqual(w.get({ action: 'daftarPaket' }).data.find(p => p.package_id === 'KUIS-01').soal, { TWK: 1, TIU: 1, TKP: 1 });
});
test('daftarPaket publik dan setup ulang tidak menimpa data', () => {
  const w = siap(); w.ctx.setupDatabase();
  assert.deepEqual(w.get({ action: 'daftarPaket' }).data.map(p => [p.package_id, p.tipe, p.harga, p.jumlah_soal]), 
    [['KUIS-01', 'guest', 0, 3], ['UJIAN-01', 'ujian', 0, 3], ['MEMBER-1X', 'member', 15000, 0], ['MEMBER-5X', 'member', 60000, 0], ['MEMBER-10X', 'member', 100000, 0]]);
});

// ---------- bayar paket lewat QRIS pemilik ----------
const QR = 'data:image/png;base64,iVBORw0=', QR2 = 'data:image/jpeg;base64,' + 'Ab+/'.repeat(30000);
const aturBayar = (w, x = {}) => w.post({ action: 'adminSimpanBayar', token: adminBaru(w), metode: 'qris', gambar: QR, ...x });
const putuskan = (w, order_id, setuju = true) => w.post({ action: 'adminPutuskanQris', token: adminBaru(w), order_id, setuju });
const konfirmasi = (w, order_id, token = w.member) => w.post({ action: 'konfirmasiQris', token, order_id });
const cekBayar = (w, t) => w.post({ action: 'cekPembayaran', order_id: t.order_id, snap_token: t.snap_token });
const kuota = w => w.post({ action: 'profil', token: w.member }).data.kuota_tryout;
const orangLain = (w, email = 'l@m.id') => w.post({ action: 'registrasi', nama: 'Lain', email, password: 'password1' }).data.token;

test('QRIS paket: bawaan tetap Midtrans, admin saja yang bisa mengganti, gambar wajib, QRIS ikhlas tidak ikut berubah', () => {
  const w = siap(), ikhlas = w.post({ action: 'qris' }).data, bayar = () => w.post({ action: 'adminBayar', token: w.admin }).data;
  assert.deepEqual(bayar(), { metode: 'midtrans', gambar: '', nominal_otomatis: false, merchant: '' });
  assert.equal(kode(aturBayar(w, { gambar: undefined })), 'INPUT'); // belum ada gambar
  assert.equal(kode(aturBayar(w, { gambar: 'https://x.id/a.png' })), 'INPUT');
  assert.equal(kode(aturBayar(w, { metode: 'tunai' })), 'INPUT');
  assert.equal(bayar().metode, 'midtrans');
  assert.ok(!beli(w).data.metode); assert.equal(w.fetches.length, 1);
  for (const action of ['adminBayar', 'adminSimpanBayar', 'adminPutuskanQris']) assert.equal(kode(w.post({ action, token: w.member, metode: 'qris', gambar: QR })), 'LOGIN');
  assert.ok(aturBayar(w, { gambar: QR2 }).ok); assert.deepEqual([bayar().metode, bayar().gambar], ['qris', QR2]);
  assert.deepEqual(w.post({ action: 'qris' }).data, ikhlas);
  assert.ok(w.post({ action: 'adminSimpanQris', token: w.admin, gambar: QR }).ok);
  assert.ok(w.post({ action: 'adminHapusQris', token: w.admin }).ok);
  assert.equal(bayar().gambar, QR2); // menghapus QRIS ikhlas tidak menghapus QRIS paket
  assert.equal(kode(w.post({ action: 'qrisPaket' })), 'LOGIN'); assert.equal(w.post({ action: 'qrisPaket', token: w.member }).data.gambar, QR2);
  assert.ok(aturBayar(w, { metode: 'midtrans', gambar: undefined }).ok); assert.ok(!beli(w).data.metode);
});
// QRIS buatan untuk uji: susunannya seperti QRIS statis, merchant-nya tidak nyata.
const tlv = (id, isi) => id + String(isi.length).padStart(2, '0') + isi;
const tutupQris = (w, isi) => isi + '6304' + w.ctx.crc16_(isi + '6304');
const isiQris = tlv('00', '01') + tlv('01', '11') + tlv('26', tlv('00', 'ID.CO.CONTOH.WWW') + tlv('01', '936000000000000001') + tlv('03', 'UMI')) + tlv('52', '8299') + tlv('53', '360');
const ekorQris = tlv('58', 'ID') + tlv('59', 'TOKO UJI') + tlv('60', 'MEDAN') + tlv('61', '20111');
const uraikan = teks => { const o = {}; for (let i = 0; i < teks.length;) { const n = Number(teks.slice(i + 2, i + 4)); o[teks.slice(i, i + 2)] = teks.slice(i + 4, i + 4 + n); i += 4 + n; } return o; };

test('QRIS bernominal: CRC baku, nominal dari server termasuk promo dan kode unik, tujuan tidak berubah', () => {
  const w = siap(), statis = tutupQris(w, isiQris + ekorQris); assert.equal(w.ctx.crc16_('123456789'), '29B1');
  assert.ok(aturBayar(w, { teks: statis }).ok);
  assert.deepEqual((({ nominal_otomatis, merchant }) => [nominal_otomatis, merchant])(w.post({ action: 'adminBayar', token: w.admin }).data), [true, 'TOKO UJI']);
  assert.ok(w.post({ action: 'adminSimpanPromo', token: w.admin, promo: { kode: 'HEMAT20', jenis: 'persen', besar: 20, package_id: '', maks_pakai: 0, berlaku_sampai: '', status: 'aktif' } }).ok);
  const t = beli(w, { package_id: 'MEMBER-5X', kode_promo: 'HEMAT20', amount: 1 }).data;
  assert.deepEqual([t.harga, t.potongan, t.kode_promo], [48000, 12000, 'HEMAT20']); assert.ok(t.amount > 48000 && t.amount <= 48499);
  const ambil = (token, order_id = t.order_id) => w.post({ action: 'qrisPaket', token, order_id, amount: 1 }).data, teks = ambil(w.member).teks, lama = uraikan(statis), baru = uraikan(teks);
  assert.equal(baru['54'], String(t.amount)); assert.equal(baru['01'], '12'); assert.equal(teks.slice(-4), w.ctx.crc16_(teks.slice(0, -4)));
  for (const id of ['00', '26', '52', '53', '58', '59', '60', '61']) assert.equal(baru[id], lama[id], id);
  assert.ok(teks.indexOf(tlv('53', '360') + tlv('54', String(t.amount)) + tlv('58', 'ID')) > 0);
  // Pesanan orang lain, pesanan yang tidak ada, dan tanpa order_id tidak mendapat QR bernominal.
  assert.equal(ambil(orangLain(w)).teks, ''); assert.equal(ambil(w.member, 'TIDAK-ADA').teks, ''); assert.equal(w.post({ action: 'qrisPaket', token: w.member }).data.teks, '');
});
test('QRIS bernominal: isi QR yang rusak atau sudah bernominal ditolak, gambar baru tanpa isi mematikan nominal otomatis', () => {
  const w = siap(), statis = tutupQris(w, isiQris + ekorQris), otomatis = () => w.post({ action: 'adminBayar', token: w.admin }).data.nominal_otomatis;
  for (const teks of [statis.slice(0, -1) + 'x', statis.replace('TOKO UJI', 'TOKO LAN'), 'https://contoh.id', '000201', tutupQris(w, isiQris + tlv('54', '5000') + ekorQris), tutupQris(w, isiQris.replace(tlv('53', '360'), tlv('53', '840')) + ekorQris)]) {
    assert.equal(kode(aturBayar(w, { teks })), 'INPUT', teks);
  }
  assert.ok(aturBayar(w).ok); assert.equal(otomatis(), false);
  assert.ok(aturBayar(w, { gambar: undefined, teks: statis }).ok); assert.equal(otomatis(), true); // gambar lama, isinya menyusul
  assert.ok(aturBayar(w, { gambar: undefined, metode: 'midtrans' }).ok); assert.equal(otomatis(), true);
  assert.ok(aturBayar(w, { gambar: QR2 }).ok); assert.equal(otomatis(), false);
});
test('QRIS paket: kuota hanya bertambah setelah admin setuju, dan hanya sekali', () => {
  const w = siap(); aturBayar(w);
  const t = beli(w, { package_id: 'MEMBER-5X', amount: 1, harga: 1 }).data;
  assert.equal(t.metode, 'qris'); assert.equal(t.harga, 60000); assert.ok(t.amount > 60000 && t.amount <= 60499); assert.equal(w.fetches.length, 0);
  assert.equal(cekBayar(w, t).data.status, 'pending');
  assert.equal(kode(w.post({ action: 'cekPembayaran', order_id: t.order_id, snap_token: 'tebak' })), 'TRANSAKSI');
  assert.equal(kode(konfirmasi(w, t.order_id, orangLain(w))), 'TRANSAKSI');
  assert.deepEqual(konfirmasi(w, t.order_id).data, { status: 'pending' });
  assert.deepEqual([cekBayar(w, t).data.status, cekBayar(w, t).data.dikonfirmasi, kuota(w)], ['pending', true, 0]);
  w.post(notif(t.order_id, t.amount)); assert.equal(kuota(w), 0); // webhook tidak bisa melunasi pesanan QRIS
  assert.equal(kode(w.post({ action: 'adminSinkronTransaksi', token: w.admin, order_id: t.order_id })), 'TRANSAKSI');
  assert.equal(kode(putuskan(w, t.order_id, 'ya')), 'INPUT'); assert.equal(kuota(w), 0);
  assert.equal(putuskan(w, t.order_id).data.status, 'paid'); assert.equal(kuota(w), 5);
  assert.equal(kode(putuskan(w, t.order_id)), 'TRANSAKSI'); assert.equal(kode(putuskan(w, t.order_id, false)), 'TRANSAKSI');
  assert.equal(konfirmasi(w, t.order_id).data.status, 'paid'); assert.equal(kuota(w), 5);
  assert.equal(cekBayar(w, t).data.status, 'paid');
});
test('riwayat pembelian: hanya milik sendiri, terbaru di depan, dan token bayar hanya untuk yang masih bisa dibayar', () => {
  const w = siap(); w.member = member(w); const beliku = (token = w.member) => w.post({ action: 'riwayatBeli', token }).data;
  assert.deepEqual(beliku(), []); assert.equal(kode(w.post({ action: 'riwayatBeli' })), 'LOGIN');
  const m = beli(w).data; aturBayar(w); assert.ok(promo(w).ok);
  const q = beli(w, { package_id: 'MEMBER-5X', kode_promo: 'HEMAT10' }).data; tamu(w); beli(w, { token: orangLain(w) });
  let r = beliku(); assert.deepEqual(r.map(x => [x.nama_paket, x.metode, x.status, x.jumlah_kuota]), [['Paket 5x Tryout', 'qris', 'pending', 5], ['Sekali Ujian', 'midtrans', 'pending', 1]]);
  assert.deepEqual([r[0].order_id, r[0].snap_token, r[0].harga, r[0].amount, r[0].potongan, r[0].kode_promo], [q.order_id, q.snap_token, 54000, q.amount, 6000, 'HEMAT10']); assert.equal(r[1].snap_token, m.snap_token);
  putuskan(w, q.order_id); [r] = beliku(); assert.equal(r.status, 'paid'); assert.ok(!('snap_token' in r)); for (const k of ['email', 'no_wa', 'user_id', 'access_token']) assert.ok(!(k in r), k);
  w.geser = 25 * 3600e3; assert.deepEqual(beliku().map(x => x.order_id), [q.order_id]); // yang tidak dibayar 24 jam hilang
});
test('pesanan tidak dibayar: hilang dari member dan admin setelah 24 jam, barisnya dihapus setelah 7 hari', () => {
  const w = siap(); w.member = member(w); const m = beli(w).data; aturBayar(w); const kunci = kunciHp(w), a = beli(w).data, b = beli(w, { package_id: 'MEMBER-5X' }).data; konfirmasi(w, b.order_id);
  const c = beli(w, { package_id: 'MEMBER-10X' }).data; putuskan(w, c.order_id); tamu(w);
  const masuk = () => w.post({ action: 'login', email: 'sari@mail.com', password: 'password1' }).data.token;
  const punyaku = () => w.post({ action: 'riwayatBeli', token: masuk() }).data.map(x => x.order_id).sort(), diAdmin = () => { delete w.cache.bersih_pesanan; return w.post({ action: 'adminTransaksi', token: adminBaru(w) }).data.filter(x => x.tipe === 'member').map(x => x.order_id).sort(); };
  assert.equal(punyaku().length, 4); assert.equal(diAdmin().length, 4);
  w.geser = 25 * 3600e3; const sisa = [b.order_id, c.order_id].sort(); assert.deepEqual(punyaku(), sisa); assert.deepEqual(diAdmin(), sisa); assert.equal(w.baris('Transactions').length, 5);
  assert.equal(kabarHp(w, kunci, `Pembayaran Masuk ${rp(a.amount)} diterima di TOKO UJI`).isi, 'lunas'); assert.ok(punyaku().includes(a.order_id)); // telat masuk tetap dikenali
  w.geser = 8 * 86400e3; assert.equal(diAdmin().length, 3); assert.ok(!w.baris('Transactions').some(x => x.order_id === m.order_id)); assert.equal(w.baris('Transactions').length, 4); // tamu, lunas, dan yang menunggu admin tetap ada
});
test('batalkan pesanan: hanya milik sendiri yang belum dikonfirmasi, dan tagihan yang tetap dibayar masih menambah kuota', () => {
  const w = siap(); w.member = member(w); const batal = (order_id, token = w.member) => w.post({ action: 'batalPesanan', token, order_id }), m = beli(w).data; aturBayar(w); const q = beli(w, { package_id: 'MEMBER-5X' }).data;
  assert.equal(kode(batal(m.order_id, orangLain(w))), 'TRANSAKSI'); assert.equal(kode(w.post({ action: 'batalPesanan', order_id: m.order_id })), 'LOGIN');
  assert.equal(batal(m.order_id).data.status, 'expire'); assert.deepEqual(w.post({ action: 'riwayatBeli', token: w.member }).data.map(x => x.order_id), [q.order_id]);
  konfirmasi(w, q.order_id); assert.equal(kode(batal(q.order_id)), 'TRANSAKSI'); putuskan(w, q.order_id); assert.equal(batal(q.order_id).data.status, 'paid'); assert.equal(kuota(w), 5);
  w.post(notif(m.order_id, 15000)); assert.equal(kuota(w), 6);
});
// ---------- ACC otomatis dari notifikasi HP ----------
const rp = n => 'Rp' + String(n).replace(/\B(?=(\d{3})+$)/g, '.');
const kunciHp = w => w.post({ action: 'adminKunciHp', token: adminBaru(w) }).data.kunci;
const kabarHp = (w, kunci, teks) => w.post(`KABAR-HP ${kunci}\n${teks}`);
const catatan = w => w.post({ action: 'adminKabar', token: adminBaru(w) }).data;

test('ACC otomatis: nominal yang sama persis melunasi satu kali, kiriman ulang tidak menambah kuota', () => {
  const w = siap(); aturBayar(w); w.member = member(w); const kunci = kunciHp(w); assert.match(kunci, /^[0-9a-f]{40}$/);
  const t = beli(w, { package_id: 'MEMBER-5X' }).data, acc = () => w.post({ action: 'qrisPaket', token: w.member, order_id: t.order_id }).data.acc_otomatis;
  assert.equal(acc(), false); assert.equal(kabarHp(w, kunci, 'tes sambungan').isi, 'tersambung'); assert.equal(acc(), true); assert.equal(catatan(w).daftar.length, 0);
  assert.equal(kabarHp(w, kunci, `DANA Bisnis\nKamu "menerima" pembayaran ${rp(t.amount + 1)} dari BUDI`).isi, 'tak_cocok'); assert.equal(kuota(w), 0);
  assert.equal(kabarHp(w, kunci, `DANA Bisnis\nKamu "menerima" pembayaran ${rp(t.amount)} dari BUDI`).isi, 'lunas');
  assert.deepEqual([kuota(w), cekBayar(w, t).data.status], [5, 'paid']);
  assert.equal(kabarHp(w, kunci, `Kamu menerima ${rp(t.amount)}`).isi, 'sudah'); assert.equal(kuota(w), 5);
  assert.equal(kode(putuskan(w, t.order_id)), 'TRANSAKSI'); assert.equal(kuota(w), 5);
  assert.deepEqual(catatan(w).daftar.map(k => k.hasil), ['sudah', 'lunas', 'tak_cocok']); assert.equal(catatan(w).daftar[1].order_id, t.order_id);
});
test('ACC otomatis: bentuk notifikasi DANA Bisnis yang asli dikenali', () => {
  const w = siap(); aturBayar(w); w.member = member(w); const kunci = kunciHp(w), t = beli(w).data;
  assert.equal(kabarHp(w, kunci, `Pembayaran Masuk ${rp(t.amount)} diterima di TOKO UJI`).isi, 'lunas'); assert.equal(kuota(w), 1);
});
test('ACC otomatis: sebab kiriman ditolak terlihat admin, tanpa menyimpan isinya, dan hilang setelah berhasil', () => {
  const w = siap(); aturBayar(w); w.member = member(w); const gagal = () => (catatan(w).gagal || {}).sebab;
  w.post(''); assert.equal(gagal(), undefined); // belum aktif: tidak dicatat
  const kunci = kunciHp(w), lama = 'a'.repeat(40);
  for (const [isi, sebab] of [['', 'kosong'], ['Pembayaran Masuk', 'format'], [`KABAR-HP ${lama}\nhalo`, 'kunci'], ['KABAR-HP', 'kunci']]) { w.post(isi); assert.equal(gagal(), sebab, isi); }
  assert.ok(!JSON.stringify([w.cache, w.sheets]).includes(lama)); assert.equal(catatan(w).terakhir, '');
  kabarHp(w, kunci, '{not_title} {notification}'); assert.equal(gagal(), undefined); assert.ok(catatan(w).terakhir);
});
test('ACC otomatis: baris baru hilang, terkirim sebagai formulir, atau terbungkus JSON tetap terbaca', () => {
  const w = siap(); aturBayar(w); w.member = member(w); const kunci = kunciHp(w);
  const bentuk = [n => `KABAR-HP ${kunci}Pembayaran Masuk ${n} diterima di TOKO`, n => encodeURIComponent(`KABAR-HP ${kunci}\nPembayaran Masuk ${n} diterima di TOKO`), n => `KABAR-HP+${kunci}%0APembayaran+Masuk+${n}+diterima`, n => JSON.stringify({ text: `KABAR-HP ${kunci}\nPembayaran Masuk ${n} diterima di TOKO` }), n => JSON.stringify(`KABAR-HP ${kunci.toUpperCase()} ${n} diterima`)];
  bentuk.forEach((f, i) => { const t = beli(w).data, r = w.post(f(rp(t.amount))); assert.equal(r.isi, 'lunas', String(i)); assert.equal(kuota(w), i + 1); });
  assert.ok(w.post({ action: 'login', email: 'KABAR-HP@x.id', password: 'x' }).error.kode); // permintaan biasa tidak ikut terbaca sebagai kabar
});
test('ACC otomatis: kunci salah, belum aktif, diganti, atau dimatikan tidak melunasi apa pun, dan kuncinya tidak pernah dibaca ulang', () => {
  const w = siap(); aturBayar(w); w.member = member(w); const t = beli(w).data, isi = `Kamu menerima ${rp(t.amount)}`;
  for (const k of ['', 'null', 'undefined', 'x']) assert.equal(kabarHp(w, k, isi).isi, 'kunci salah');
  for (const action of ['adminKunciHp', 'adminKabar']) assert.equal(kode(w.post({ action, token: w.member })), 'LOGIN');
  const lama = kunciHp(w), baru = kunciHp(w); assert.notEqual(lama, baru); assert.equal(kabarHp(w, lama, isi).isi, 'kunci salah');
  assert.ok(!JSON.stringify([catatan(w), w.sheets]).includes(baru));
  assert.equal(w.post({ action: 'adminKunciHp', token: adminBaru(w), matikan: true }).data.kunci, ''); assert.equal(catatan(w).aktif, false);
  for (const k of [baru, '']) assert.equal(kabarHp(w, k, isi).isi, 'kunci salah');
  assert.equal(kuota(w), 0);
});
test('ACC otomatis: permintaan uang, uang keluar, iklan, dan lebih dari satu nominal hanya dicatat', () => {
  const w = siap(); aturBayar(w); w.member = member(w); const t = beli(w).data, n = rp(t.amount), kunci = kunciHp(w);
  for (const teks of [`BUDI meminta ${n} dari kamu, menunggu diterima`, `Kamu mengirim ${n}, sudah diterima BUDI`, `Kamu membayar ${n}`, `Klaim bonus ${n} masuk ke saldo`, `Kamu menerima Rp1 dari BUDI: ${n}`, `Pembayaran ${n} gagal diterima`, n]) {
    assert.equal(kabarHp(w, kunci, teks).isi, 'ragu', teks);
  }
  assert.equal(kuota(w), 0); assert.equal(putuskan(w, t.order_id).data.status, 'paid'); // admin tetap bisa menyetujui
});
test('ACC otomatis: hanya pesanan QRIS yang masih baru dan tidak ditolak', () => {
  const w = siap(), m = beli(w).data; aturBayar(w); const kunci = kunciHp(w);
  assert.equal(kabarHp(w, kunci, 'Kamu menerima Rp15.000').isi, 'tak_cocok'); // pesanan Midtrans
  assert.equal(w.baris('Transactions').find(x => x.order_id === m.order_id).status, 'pending');
  const a = beli(w).data; putuskan(w, a.order_id, false); assert.equal(kabarHp(w, kunci, `Kamu menerima ${rp(a.amount)}`).isi, 'tak_cocok');
  const b = beli(w).data; w.geser = 26 * 3600e3; cekBayar(w, b); assert.equal(cekBayar(w, b).data.status, 'expire');
  assert.equal(kabarHp(w, kunci, `Kamu menerima ${rp(b.amount)}`).isi, 'lunas'); // telat bayar sehari masih dikenali
  w.member = w.post({ action: 'login', email: 'sari@mail.com', password: 'password1' }).data.token; const c = beli(w, { package_id: 'MEMBER-5X' }).data; w.geser += 4 * 86400e3; assert.equal(kabarHp(w, kunci, `Kamu menerima ${rp(c.amount)}`).isi, 'tak_cocok');
});
test('ACC otomatis: membaca berbagai tulisan rupiah', () => {
  const w = siap(), n = t => [...w.ctx.nominalDi_(t)];
  assert.deepEqual(n('Rp48.332'), [48332]); assert.deepEqual(n('Rp 48.332,00'), [48332]); assert.deepEqual(n('IDR 48,332.00'), [48332]); assert.deepEqual(n('Rp. 1015.'), [1015]);
  assert.deepEqual(n('Rp100.250, saldo Rp1.500.000'), [100250, 1500000]); assert.deepEqual(n('Rp5.000 dan Rp5000'), [5000]); assert.deepEqual(n('kode 48332'), []);
});
test('QRIS paket: pesanan Midtrans dan kuis tamu tidak bisa disetujui manual', () => {
  const w = siap(), m = beli(w).data; tamu(w); aturBayar(w);
  assert.equal(kode(putuskan(w, m.order_id)), 'TRANSAKSI'); assert.equal(kode(konfirmasi(w, m.order_id)), 'TRANSAKSI');
  assert.equal(kode(putuskan(w, w.baris('Transactions')[1].order_id)), 'TRANSAKSI'); assert.equal(kode(putuskan(w, undefined)), 'TRANSAKSI');
  w.post(notif(m.order_id, 15000)); assert.equal(kuota(w), 1); // pesanan Midtrans lama tetap bisa lunas
});
test('QRIS paket: nominal selalu berbeda, beli ulang memakai pesanan yang sama, dan paket 100 ribu tidak lewat batas bebas biaya', () => {
  const w = siap(); aturBayar(w); w.member = member(w);
  const a = beli(w).data, b = beli(w).data; assert.deepEqual([b.order_id, b.amount], [a.order_id, a.amount]);
  const s = beli(w, { package_id: 'MEMBER-10X' }).data; assert.ok(s.amount < 100000 && s.amount >= 99501, s.amount);
  const nominal = new Set([a.amount]);
  for (let i = 0; i < 40; i++) nominal.add(beli(w, { token: orangLain(w, `u${i}@m.id`) }).data.amount);
  assert.equal(nominal.size, 41);
  w.ctx.KONFIG.KODE_UNIK_MAKS = 1; assert.equal(beli(w, { package_id: 'MEMBER-5X' }).data.amount, 60001);
  assert.equal(kode(beli(w, { token: orangLain(w), package_id: 'MEMBER-5X' })), 'SIBUK');
});
test('QRIS paket: ditolak dan kedaluwarsa bisa dikonfirmasi ulang, yang sudah dikonfirmasi tidak kedaluwarsa', () => {
  const w = siap(); aturBayar(w);
  const t = beli(w).data; konfirmasi(w, t.order_id);
  assert.equal(putuskan(w, t.order_id, false).data.status, 'ditolak'); assert.equal(cekBayar(w, t).data.status, 'ditolak'); assert.equal(kuota(w), 0);
  assert.equal(konfirmasi(w, t.order_id).data.status, 'pending');
  const lima = beli(w, { package_id: 'MEMBER-5X' }).data;
  w.geser = 25 * 3600e3;
  assert.equal(cekBayar(w, t).data.status, 'pending'); assert.equal(cekBayar(w, lima).data.status, 'expire');
  assert.equal(konfirmasi(w, lima.order_id).data.status, 'pending');
  assert.equal(putuskan(w, lima.order_id).data.status, 'paid'); assert.equal(kuota(w), 5);
});
test('QRIS paket: promo dipotong sebelum kode unik dan tetap sekali per akun', () => {
  const w = siap(); aturBayar(w); assert.ok(promo(w, { maks_pakai: 1 }).ok);
  const t = beli(w, { kode_promo: 'HEMAT10' }).data;
  assert.equal(t.harga, 13500); assert.ok(t.amount > 13500 && t.amount <= 13999);
  const trx = w.baris('Transactions')[0]; assert.deepEqual([trx.kode_promo, trx.potongan, trx.metode], ['HEMAT10', 1500, 'qris']);
  konfirmasi(w, t.order_id); w.geser = 2 * 86400e3;
  assert.equal(kode(beli(w, { token: orangLain(w), kode_promo: 'HEMAT10' })), 'PROMO'); // jatah dipegang pesanan yang menunggu admin
  putuskan(w, t.order_id); assert.equal(kode(beli(w, { kode_promo: 'HEMAT10' })), 'PROMO');
});
