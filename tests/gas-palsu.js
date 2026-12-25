// Tiruan layanan Google Apps Script untuk menjalankan Code.gs di Node.
const fs = require('fs'), vm = require('vm'), crypto = require('crypto'), path = require('path');
const buf = v => typeof v === 'string' ? Buffer.from(v, 'utf8') : Buffer.from(v.map(b => b & 255));
const signed = b => Array.from(b, x => x > 127 ? x - 256 : x);

// Meniru cara Sheets menafsirkan nilai yang ditulis lewat setValues
function tafsir(v) {
  if (typeof v !== 'string') return v;
  if (v[0] === "'") return v.slice(1);
  if (v[0] === '=') return '#RUMUS';
  if (/^\+?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (/^\d+\/\d+$/.test(v)) return new Date(0);
  return v;
}
class Sheet {
  constructor() { this.d = []; }
  getLastRow() { return this.d.length; }
  setFrozenRows() {}
  deleteRow(r) { this.d.splice(r - 1, 1); }
  deleteRows(r, n) { this.d.splice(r - 1, n); }
  getMaxRows() { return this.d.length + 100; }
  getRange(r, c, n, m) {
    const s = this, rng = {
      getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => (s.d[r - 1 + i] || [])[c - 1 + j] ?? '')),
      setValues(v) {
        if (v.length !== n || v.some(x => x.length !== m)) throw Error('ukuran range salah');
        v.forEach((row, i) => { s.d[r - 1 + i] = row.map(tafsir); }); return rng;
      }, setFontWeight: () => rng };
    return rng;
  }
}
module.exports = function buat() {
  const w = { props: {}, sheets: {}, cache: {}, fetches: [], statusMidtrans: {}, snapGagal: false, geser: 0, terkunci: false };
  class Tgl extends Date { constructor(...a) { a.length ? super(...a) : super(Date.now() + w.geser); } static now() { return Date.now() + w.geser; } }
  const ss = { setSpreadsheetTimeZone() {}, getSheetByName: n => w.sheets[n] || null, insertSheet: n => (w.sheets[n] = new Sheet()) };
  const keluar = (jenis, isi) => ({ jenis, isi, setMimeType() { return this; } });
  const ctx = {
    console: { log() {}, warn() {}, error(...a) { w.galat = a.join(' '); } }, Date: Tgl,
    SpreadsheetApp: { openById: () => ss, getActiveSpreadsheet: () => ss, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => w.props[k] ?? null, setProperty: (k, v) => { w.props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => w.cache[k] ?? null, put: (k, v) => { w.cache[k] = v; }, remove: k => { delete w.cache[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock() { if (w.terkunci) throw Error('kunci bersarang'); return (w.terkunci = true); }, releaseLock() { w.terkunci = false; } }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => keluar('content', t) },
    HtmlService: { createHtmlOutput: t => keluar('html', t) },
    UrlFetchApp: { fetch(url, o) {
      if (w.terkunci) throw Error('fetch saat mengunci');
      w.fetches.push({ url, o });
      const r = (c, j) => ({ getResponseCode: () => c, getContentText: () => JSON.stringify(j) });
      if (url.includes('/snap/')) return w.snapGagal ? r(401, {}) : r(201, { token: 'snap-' + w.fetches.length });
      const id = decodeURIComponent(url.split('/v2/')[1].split('/')[0]);
      return r(200, w.statusMidtrans[id] || { status_code: '404' });
    } },
    Utilities: {
      DigestAlgorithm: { SHA_512: 'sha512' }, Charset: { UTF_8: 1 }, getUuid: () => crypto.randomUUID(),
      computeDigest: (a, t) => signed(crypto.createHash(a).update(buf(t)).digest()),
      computeHmacSha256Signature: (t, k) => signed(crypto.createHmac('sha256', buf(k)).update(buf(t)).digest()),
      base64Encode: t => buf(t).toString('base64'),
      base64EncodeWebSafe: t => buf(t).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: t => signed(Buffer.from(t, 'base64url')),
      newBlob: v => ({ getBytes: () => signed(buf(v)), getDataAsString: () => buf(v).toString('utf8') }),
      formatDate(d, z, f) {
        const s = new Date(d.getTime() + 7 * 3600e3).toISOString();
        return f.startsWith('yyyy') ? s.slice(0, 19) + '+07:00' : s.slice(2, 19).replace(/\D/g, '');
      }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), ctx);
  w.ctx = ctx;
  w.post = b => { const r = ctx.doPost({ postData: { contents: typeof b === 'string' ? b : JSON.stringify(b) } }); return r.jenis === 'html' ? r : JSON.parse(r.isi); };
  w.get = p => JSON.parse(ctx.doGet({ parameter: p }).isi);
  w.baris = n => { const [h, ...d] = w.sheets[n].d; return d.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
  return w;
};
