const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const server = require('./server');
const akar = path.join(__dirname, '..'), baca = f => fs.readFileSync(path.join(akar, f), 'utf8');
const HALAMAN = ['index.html', 'ujian.html', 'admin.html', 'materi.html'];
const PESERTA = ['index.html', 'ujian.html', 'materi.html', 'assets/js/index.js', 'assets/js/ujian.js', 'assets/js/api.js'];
let url;
test.before(() => new Promise(ok => server.listen(0, () => { url = 'http://localhost:' + server.address().port; ok(); })));
test.after(() => { server.closeAllConnections(); server.close(); });
const buka = async p => { const r = await fetch(url + p); return { status: r.status, jenis: r.headers.get('content-type'), isi: await r.text() }; };

test('alamat tanpa ekstensi membuka halaman yang sama dengan .html', async () => {
  for (const [pendek, lama] of [['/', '/index.html'], ['/ujian', '/ujian.html'], ['/admin', '/admin.html'], ['/materi', '/materi.html']]) {
    const a = await buka(pendek), b = await buka(lama);
    assert.equal(a.status, 200); assert.equal(a.jenis, 'text/html'); assert.equal(a.isi, b.isi);
  }
  assert.equal((await buka('/tidak-ada')).status, 404); assert.equal((await buka('/..%2f..%2fetc%2fpasswd')).status, 404);
});
test('tautan internal tidak memakai .html', () => {
  for (const f of [...PESERTA, 'admin.html', 'assets/js/admin.js', 'manifest.webmanifest']) {
    assert.doesNotMatch(baca(f), /["'`](\.?\/)?(index|ujian|admin|materi)\.html/, f);
  }
});
test('sapaan peserta selalu Anda', () => {
  for (const f of PESERTA) assert.doesNotMatch(baca(f), /\b(kamu|aku|nggak|gak|banget)\b|\b(jawaban|skor|bagian|hasil|nama|tugas|akun|perangkat|koneksi)mu\b/i, f);
});
test('teks dukungan sesuai permintaan pemilik', () => {
  const s = baca('assets/js/ujian.js');
  assert.ok(s.includes("'Dukung kami seikhlasnya'"));
  assert.ok(s.includes("'Kuis ini gratis untuk semua orang. Jika bermanfaat, Anda dapat memberikan dukungan dengan nominal berapa pun melalui QRIS berikut. Dukungan ini bersifat sukarela dan tidak memengaruhi hasil Anda.'"));
});
test('semua aset memakai ?v= yang sama', () => {
  const versi = [...HALAMAN, 'assets/js/api.js'].flatMap(f => [...baca(f).matchAll(/assets\/[\w\/.-]+\.(?:js|css|svg)(\?v=\d+)?/g)].map(m => m[1]));
  assert.ok(versi.length > 10); assert.equal(new Set(versi).size, 1, String(new Set(versi)));
});
test('manifest bisa dipasang: ikon 192, 512, dan maskable benar-benar ada', async () => {
  const m = JSON.parse((await buka('/manifest.webmanifest')).isi);
  assert.deepEqual([m.start_url, m.scope, m.display], ['./', './', 'standalone']);
  const ukuran = [];
  for (const i of m.icons) {
    const png = fs.readFileSync(path.join(akar, i.src)), lebar = png.readUInt32BE(16), tinggi = png.readUInt32BE(20);
    assert.equal(png.toString('latin1', 1, 4), 'PNG'); assert.equal(`${lebar}x${tinggi}`, i.sizes);
    ukuran.push(i.sizes + ' ' + (i.purpose || 'any'));
  }
  for (const u of ['192x192 any', '512x512 any', '512x512 maskable']) assert.ok(ukuran.includes(u), u);
  for (const f of ['index.html', 'ujian.html']) { assert.match(baca(f), /rel="manifest"/); assert.match(baca(f), /name="theme-color"/); assert.match(baca(f), /viewport-fit=cover/); }
});
test('berkas SVG sah sebagai XML: komentar tidak memuat dua tanda hubung', () => {
  for (const f of ['logo', 'ikon']) for (const [, isi] of baca(`assets/img/${f}.svg`).matchAll(/<!--([\s\S]*?)-->/g)) assert.doesNotMatch(isi, /--/, f);
});
test('ikon yang dipanggil halaman ada di ikon.svg, dan tidak ada service worker', () => {
  const ada = new Set([...baca('assets/img/ikon.svg').matchAll(/<symbol id="([\w-]+)"/g)].map(m => m[1]));
  for (const n of ['logo', 'twk', 'tiu', 'tkp', 'waktu', 'soal', 'kuota', 'bayar']) assert.ok(ada.has(n), n);
  const semua = [...HALAMAN, 'assets/js/index.js', 'assets/js/ujian.js', 'assets/js/api.js'].map(baca).join('\n');
  for (const m of semua.matchAll(/ikon\.svg\?v=\d+#([\w-]+)|ikon\('([\w-]+)'\)/g)) assert.ok(ada.has(m[1] || m[2]), m[0]);
  assert.doesNotMatch(semua, /serviceWorker|innerHTML/);
});
test('daftar isi materi menuju bab yang ada', () => {
  const s = baca('materi.html'), menu = [...s.matchAll(/<li><a href="#([\w-]+)"/g)].map(m => m[1]);
  assert.equal(menu.length, 7);
  for (const id of menu) assert.ok(s.includes(`<section id="${id}"`), id);
});
test('pustaka dan font dari situs sendiri, bukan CDN yang bisa terblokir, dan berkasnya ada', () => {
  const semua = [...HALAMAN, 'assets/css/style.css', 'assets/js/index.js', 'assets/js/admin.js', 'assets/js/api.js', 'assets/js/baca-word.js'].map(baca).join('\n');
  assert.doesNotMatch(semua, /jsdelivr|cdnjs|unpkg|googleapis|gstatic/);
  const dipakai = new Set([...semua.matchAll(/pustaka\/([\w.-]+\.(?:js|css|woff2))/g)].map(m => m[1]));
  assert.equal(dipakai.size, 8, [...dipakai].join()); for (const f of dipakai) assert.ok(fs.existsSync(path.join(akar, 'assets/pustaka', f)), f);
});
test('istilah di layar adalah Passing Grade, bukan KKM', () => {
  for (const f of [...HALAMAN, 'assets/js/index.js', 'assets/js/ujian.js', 'assets/js/api.js', 'assets/js/admin.js', 'assets/js/kkm.js']) assert.doesNotMatch(baca(f), /\bKKM\b/, f);
});
