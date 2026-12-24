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
  const r = w.post({ action: 'adminImportSoal', token: w.admin, package_id: 'KUIS-01', soal: [TKP, TWK, TIU] });
  assert.deepEqual(r, { ok: true, data: { tersimpan: 3 } });
  return w;
}
const notif = (id, amount, x = {}) => {
  const n = { order_id: id, status_code: '200', gross_amount: amount + '.00', transaction_status: 'settlement', ...x };
  n.signature_key = x.signature_key || crypto.createHash('sha512').update(n.order_id + n.status_code + n.gross_amount + KEY).digest('hex');
  return n;
};
const tamu = (w, x = {}) => w.post({ action: 'checkoutGuest', package_id: 'KUIS-01', nama: 'Budi', no_wa: '081234567890', ...x });
const member = w => w.post({ action: 'registrasi', nama: 'Sari', email: 'Sari@Mail.com', password: 'password1' }).data.token;
const kode = r => r.error && r.error.kode;

test('harga dibaca dari sheet, bukan dari browser', () => {
  const w = siap(); tamu(w, { harga: 1, amount: 1, gross_amount: 1 });
  const f = w.fetches[0];
  assert.match(f.url, /^https:\/\/app\.sandbox\.midtrans\.com\/snap\/v1\/transactions$/);
  assert.equal(JSON.parse(f.o.payload).transaction_details.gross_amount, 15000);
  assert.equal(w.baris('Transactions')[0].amount, 15000);
});
test('kuis harga 0 langsung terbuka tanpa Midtrans; harga kosong dan paket member tidak bisa gratis', () => {
  const w = siap(), [p, m] = w.post({ action: 'adminPaket', token: w.admin }).data;
  const simpan = paket => w.post({ action: 'adminSimpanPaket', token: w.admin, paket });
  assert.equal(kode(simpan({ ...m, harga: 0 })), 'INPUT'); assert.equal(kode(simpan({ ...p, harga: '' })), 'INPUT');
  assert.equal(tamu(w, { harga: 0 }).data.access_token, undefined); // harga dari browser diabaikan
  const n = w.fetches.length;
  assert.ok(simpan({ ...p, harga: '0' }).ok);
  const { access_token } = tamu(w).data;
  assert.equal(w.fetches.length, n);
  assert.equal(w.post({ action: 'muatUjian', access_token }).data.soal.length, 3);
  const h = w.sheets.Packages.d; h[1][h[0].indexOf('harga')] = '';
  assert.equal(kode(tamu(w)), 'HARGA');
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
  const w = siap(); w.props.MIDTRANS_IS_PRODUCTION = 'true'; tamu(w);
  assert.match(w.fetches[0].url, /^https:\/\/app\.midtrans\.com\//);
});
test('webhook palsu ditolak', () => {
  const w = siap(), t = tamu(w).data;
  w.post(notif(t.order_id, 15000, { signature_key: 'a'.repeat(128) }));
  assert.equal(w.baris('Transactions')[0].status, 'pending');
});
test('webhook dibalas langsung tanpa redirect ContentService', () => {
  const w = siap(), t = tamu(w).data;
  assert.equal(w.post(notif(t.order_id, 15000)).jenis, 'html');
});
test('nominal beda, fraud challenge, dan status 201 tidak dianggap lunas', () => {
  for (const [a, x] of [[1, {}], [15000, { transaction_status: 'capture', fraud_status: 'challenge' }], [15000, { status_code: '201' }], [15000, { transaction_status: 'deny' }]]) {
    const w = siap(), t = tamu(w).data; w.post(notif(t.order_id, a, x));
    assert.equal(w.baris('Transactions')[0].status, 'pending');
  }
});
test('status paid tidak turun jadi expire; expire bisa jadi paid', () => {
  const w = siap(), t = tamu(w).data;
  w.post(notif(t.order_id, 15000, { transaction_status: 'expire', status_code: '202' })); assert.equal(w.baris('Transactions')[0].status, 'expire');
  w.post(notif(t.order_id, 15000)); assert.equal(w.baris('Transactions')[0].status, 'paid');
  w.post(notif(t.order_id, 15000, { transaction_status: 'expire', status_code: '202' })); assert.equal(w.baris('Transactions')[0].status, 'paid');
});
test('alur tamu: bayar, ujian tanpa kunci, skor server, kirim ulang aman', () => {
  const w = siap(), t = tamu(w).data;
  assert.equal(kode(w.post({ action: 'cekPembayaran', order_id: t.order_id, snap_token: 'tebak' })), 'TRANSAKSI');
  assert.equal(w.post({ action: 'cekPembayaran', ...t }).data.access_token, '');
  w.post(notif(t.order_id, 15000));
  const { access_token } = w.post({ action: 'cekPembayaran', ...t }).data;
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
  const p = w.post({ action: 'adminPaket', token: w.admin }).data[0];
  assert.ok(w.post({ action: 'adminSimpanPaket', token: w.admin, paket: { ...p, passing_twk: 5, passing_tiu: 5, passing_tkp: 5 } }).ok);
  for (const [tkp, harap] of [['B', 'Lulus'], ['D', 'Tidak Lulus']]) {
    const t = tamu(w).data; w.post(notif(t.order_id, 15000));
    const { access_token } = w.post({ action: 'cekPembayaran', ...t }).data;
    const [a, b, c] = w.post({ action: 'muatUjian', access_token }).data.soal.map(s => s.question_id);
    assert.equal(w.post({ action: 'selesaiUjian', access_token, jawaban: { [a]: 'B', [b]: 'A', [c]: tkp } }).data.status_lulus, harap);
  }
});
test('jawaban ditolak setelah batas waktu + toleransi', () => {
  const w = siap(), t = tamu(w).data; w.post(notif(t.order_id, 15000));
  const { access_token } = w.post({ action: 'cekPembayaran', ...t }).data; w.post({ action: 'muatUjian', access_token });
  w.geser = 116 * 60000;
  assert.equal(kode(w.post({ action: 'selesaiUjian', access_token, jawaban: {} })), 'WAKTU');
});
test('webhook hilang: cekPembayaran bertanya ke Midtrans', () => {
  const w = siap(), t = tamu(w).data; w.statusMidtrans[t.order_id] = notif(t.order_id, 15000);
  assert.equal(w.post({ action: 'cekPembayaran', ...t }).data.status, 'paid');
});
test('member: webhook ganda menambah kuota sekali, ujian memotong satu', () => {
  const w = siap(), token = member(w);
  assert.equal(kode(w.post({ action: 'mulaiUjianMember', token, package_id: 'KUIS-01' })), 'KUOTA');
  const t = w.post({ action: 'checkoutMember', token, package_id: 'MEMBER-5X' }).data;
  w.post(notif(t.order_id, 60000)); w.post(notif(t.order_id, 60000));
  assert.equal(w.post({ action: 'profil', token }).data.kuota_tryout, 5);
  const s1 = w.post({ action: 'mulaiUjianMember', token, package_id: 'KUIS-01' }).data, s2 = w.post({ action: 'mulaiUjianMember', token, package_id: 'KUIS-01' }).data;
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
  assert.equal(w.baris('Questions').length, 3);
});
test('ubah dan hapus soal; rumus dari user tidak pernah jadi rumus; nol WA tetap ada', () => {
  const w = siap();
  const q = w.post({ action: 'adminSoal', token: w.admin, package_id: 'KUIS-01' }).data[0];
  assert.ok(w.post({ action: 'adminUbahSoal', token: w.admin, question_id: q.question_id, soal: { ...TWK, pertanyaan: 'baru' } }).ok);
  assert.ok(w.post({ action: 'adminHapusSoal', token: w.admin, question_id: q.question_id }).ok);
  assert.equal(w.baris('Questions').length, 2);
  tamu(w, { nama: '=HYPERLINK("x")' });
  const t = w.baris('Transactions')[0];
  assert.equal(t.nama, '=HYPERLINK("x")'); assert.equal(t.no_wa, '081234567890');
});
test('Snap gagal: transaksi ditutup dan pesan aman', () => {
  const w = siap(); w.snapGagal = true;
  assert.equal(kode(tamu(w)), 'MIDTRANS'); assert.equal(w.baris('Transactions')[0].status, 'expire');
});
test('daftarPaket publik dan setup ulang tidak menimpa data', () => {
  const w = siap(); w.ctx.setupDatabase();
  assert.deepEqual(w.get({ action: 'daftarPaket' }).data.map(p => [p.package_id, p.harga, p.jumlah_soal]), [['KUIS-01', 15000, 3], ['MEMBER-5X', 60000, 0]]);
});
