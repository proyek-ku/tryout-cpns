// Server lokal: halaman statis + Code.gs asli di atas tiruan Google dan Midtrans. Jalankan: node tests/server.js
// Seperti GitHub Pages, /ujian membuka ujian.html.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const w = require('./gas-palsu')(), akar = path.join(__dirname, '..');
Object.assign(w.props, { MIDTRANS_SERVER_KEY: 'uji-server', MIDTRANS_SIGNATURE_KEY: 'uji-tanda', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin-lokal-uji' });
w.ctx.setupDatabase(); w.ctx.isiPaketContoh();
const opsi = { A: 'Pilihan A', B: '<b>B</b>', C: '1/2', D: 'Pilihan D', E: 'Pilihan E' };
const token = w.post({ action: 'adminLogin', username: 'admin', password: 'admin-lokal-uji' }).data.token;
if (!process.env.TANPA_SOAL) for (const package_id of ['KUIS-01', 'UJIAN-01']) w.post({ action: 'adminImportSoal', token, package_id, soal: [
  { kategori: 'TWK', pertanyaan: 'Contoh TWK <img src=x onerror=window.kena=1>', opsi, kunci: 'B', pembahasan: 'Penjelasan TWK' },
  { kategori: 'TIU', pertanyaan: 'Contoh TIU', opsi, kunci: 'C', pembahasan: 'Penjelasan TIU' },
  { kategori: 'TKP', pertanyaan: 'Contoh TKP', opsi, poin: { A: 3, B: 5, C: 1, D: 4, E: 2 }, pembahasan: '' }] });
const jenis = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const server = module.exports = http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/exec') {
    let b = ''; q.on('data', c => b += c).on('end', () => { s.setHeader('Content-Type', 'application/json'); s.end(JSON.stringify(q.method === 'POST' ? w.post(b) : w.get(Object.fromEntries(u.searchParams)))); });
  } else if (u.pathname === '/uji/lunas') { // meniru webhook untuk transaksi terakhir
    const t = w.baris('Transactions').at(-1), n = { order_id: t.order_id, status_code: '200', gross_amount: t.amount + '.00', transaction_status: 'settlement' };
    n.signature_key = crypto.createHash('sha512').update(n.order_id + '200' + n.gross_amount + 'uji-tanda').digest('hex'); s.end(w.post(n).isi);
  } else if (u.pathname === '/assets/js/config.js') {
    s.setHeader('Content-Type', 'text/javascript'); s.end("window.KONFIG={API_URL:'/exec',MIDTRANS_CLIENT_KEY:'uji',SNAP_JS:'/uji/snap.js'}");
  } else if (u.pathname === '/uji/snap.js') {
    s.setHeader('Content-Type', 'text/javascript'); s.end('window.snap={pay:(t,c)=>{window.snapUji={t,c}}}');
  } else {
    let f = path.join(akar, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
    if (!path.extname(f)) f += '.html';
    if (!f.startsWith(akar) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { s.statusCode = 404; return s.end('404'); }
    s.setHeader('Content-Type', jenis[path.extname(f)] || 'application/octet-stream'); s.end(fs.readFileSync(f));
  }
});
if (require.main === module) server.listen(process.env.PORT || 8080, () => console.log('http://localhost:' + (process.env.PORT || 8080)));
