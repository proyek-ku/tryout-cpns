const test = require('node:test'), assert = require('node:assert/strict');
const { parseSoal } = require('../assets/js/parser-aiken.js');
const TWK = '[TWK]\nPertanyaan nomor satu di sini?\nA. Opsi A\nB. Opsi B\nC. Opsi C\nD. Opsi D\nE. Opsi E\nANSWER: B\nPEMBAHASAN: Penjelasan singkat.';
const TKP = '[TKP]\nStudi kasus?\nA. a [3]\nB. b [5]\nC. c [1]\nD. d [4]\nE. e [2]\nPEMBAHASAN: Aspek.';
const ambil = ({ kategori, pertanyaan, opsi, kunci, poin, pembahasan, salah }) => ({ kategori, pertanyaan, opsi, kunci, poin, pembahasan, salah });
test('format TWK dan TKP dari spesifikasi', () => {
  const [a, b] = parseSoal(TWK + '\n\n' + TKP);
  assert.deepEqual(ambil(a), { kategori: 'TWK', pertanyaan: 'Pertanyaan nomor satu di sini?', opsi: { A: 'Opsi A', B: 'Opsi B', C: 'Opsi C', D: 'Opsi D', E: 'Opsi E' }, kunci: 'B', poin: {}, pembahasan: 'Penjelasan singkat.', salah: [] });
  assert.deepEqual(ambil(b), { kategori: 'TKP', pertanyaan: 'Studi kasus?', opsi: { A: 'a', B: 'b', C: 'c', D: 'd', E: 'e' }, kunci: '', poin: { A: 3, B: 5, C: 1, D: 4, E: 2 }, pembahasan: 'Aspek.', salah: [] });
});
test('Windows newline, huruf kecil, A), pembahasan opsional, teks beberapa baris', () => {
  const [s] = parseSoal('[tiu]\r\nBaris satu\r\n\r\nBaris dua\r\na) 1/2\r\nb) 2\r\nlanjutan b\r\nc) 3\r\nd) 4\r\ne) 5\r\nanswer: c');
  assert.equal(s.pertanyaan, 'Baris satu\n\nBaris dua'); assert.equal(s.opsi.B, '2\nlanjutan b'); assert.equal(s.kunci, 'C'); assert.deepEqual(s.salah, []);
});
test('satu header untuk beberapa soal; paragraf pembahasan tidak jadi soal', () => {
  const satu = TWK.replace('[TWK]\n', ''), r = parseSoal('[TWK]\n' + satu + '\n\n' + satu + '\n\nParagraf kedua.');
  assert.equal(r.length, 2); assert.equal(r[0].pembahasan, 'Penjelasan singkat.'); assert.equal(r[1].pembahasan, 'Penjelasan singkat.\n\nParagraf kedua.');
  const t = TKP.replace('[TKP]\n', '').replace('\nPEMBAHASAN: Aspek.', ''); assert.deepEqual(parseSoal('[TKP]\n' + t + '\n\n' + t).map(s => s.salah), [[], []]);
});
test('figural: GAMBAR nama berkas memulai soal baru, opsi boleh tidak ditulis', () => {
  const r = parseSoal('[TIU]\nGAMBAR: figural-01.png\nPola manakah yang tepat?\nANSWER: C\nPEMBAHASAN: Diputar 90 derajat.\nGAMBAR: Figural 02.PNG\nLanjutan pola?\nA.\nB.\nC.\nD.\nE.\nANSWER: a\n\nGAMBAR: https://contoh.id/f3.png\nYang berbeda?\nANSWER: E');
  assert.deepEqual(r.map(s => [s.berkas, s.gambar_url, s.kunci, s.salah.length]), [['figural-01.png', '', 'C', 0], ['Figural 02.PNG', '', 'A', 0], ['', 'https://contoh.id/f3.png', 'E', 0]]);
  assert.deepEqual(r[0].opsi, { A: '', B: '', C: '', D: '', E: '' }); assert.equal(r[0].pembahasan, 'Diputar 90 derajat.');
  assert.match(parseSoal('[TIU]\nTanpa gambar?\nANSWER: C')[0].salah.join(), /Opsi A, B, C, D, E belum ada/);
  assert.match(parseSoal(TWK.replace('B. Opsi B', 'B.'))[0].salah.join(), /Opsi B belum ada/);
});
test('kesalahan ditandai', () => {
  const s = t => parseSoal(t)[0].salah.join('|');
  assert.match(s(TWK.replace('E. Opsi E\n', '')), /Opsi E belum ada/);
  assert.match(s(TWK.replace('ANSWER: B\n', '')), /ANSWER belum ada/);
  assert.match(s(TWK.replace('ANSWER: B', 'ANSWER: F')), /harus A sampai E/);
  assert.match(s(TKP.replace('[5]', '[6]')), /Bobot opsi B/); assert.match(s(TKP.replace(' [5]', '')), /Bobot opsi B/);
  assert.match(s(TWK.replace('[TWK]\n', '')), /Belum ada header/);
  assert.deepEqual(parseSoal(TKP.replace('[5]', '[4]'))[0].catatan, ['Ada bobot yang sama']); assert.deepEqual(parseSoal(''), []);
});
