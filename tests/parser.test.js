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

// ---------- susunan dari berkas Word ----------
const { susunSoal } = require('../assets/js/baca-word.js');
const b = (teks, x = {}) => ({ teks, gambar: [], ...x }), g = (teks, ...sumber) => b(teks, { gambar: sumber.map(s => ({ sumber: s, potong: [0, 0, 0, 0] })) });
const opsi = (...isi) => isi.map((t, i) => b(`${'ABCDE'[i]}. ${t}`)), baca = baris => { const r = susunSoal(baris); return { ...r, soal: parseSoal(r.teks) }; };
test('Word format Aiken: tanpa baris kosong antarsoal, petunjuk di atas header diabaikan, nomor otomatis dibuang', () => {
  const r = baca([b('Judul'), b('[TWK]'), b('Satu?', { nomor: '1' }), ...opsi('a', 'b', 'c', 'd', 'e'), b('ANSWER: B'), b('PEMBAHASAN: Karena.'), b('Dua?', { nomor: '2' }), ...opsi('f', 'g', 'h', 'i', 'j'), b('ANSWER: E'),
    b('[TKP]'), b('Tiga?'), ...opsi('a [1]', 'b [2]', 'c [3]', 'd [4]', 'e [5]'), b('Empat?'), ...opsi('a [5]', 'b [4]', 'c [3]', 'd [2]', 'e [1]'), b('PEMBAHASAN: Aspek.')]);
  assert.deepEqual(r.soal.map(s => [s.kategori, s.pertanyaan, s.kunci, s.pembahasan, s.salah.length]), [['TWK', 'Satu?', 'B', 'Karena.', 0], ['TWK', 'Dua?', 'E', '', 0], ['TKP', 'Tiga?', '', '', 0], ['TKP', 'Empat?', '', 'Aspek.', 0]]);
  assert.deepEqual(r.soal[3].poin, { A: 5, B: 4, C: 3, D: 2, E: 1 });
});
test('Word format Aiken: pembahasan beberapa paragraf tidak menjadi soal kalau antarsoal ada baris kosong', () => {
  const r = baca([b('[TIU]'), b('Satu?'), ...opsi('a', 'b', 'c', 'd', 'e'), b('ANSWER: A'), b('PEMBAHASAN: Awal.'), b('Lanjutan.'), b(''), b('Dua?'), ...opsi('a', 'b', 'c', 'd', 'e'), b('ANSWER: C')]);
  assert.deepEqual(r.soal.map(s => [s.pertanyaan, s.pembahasan]), [['Satu?', 'Awal.\nLanjutan.'], ['Dua?', '']]);
});
test('Word bergambar: gambar menempel ke soalnya, pilihan bergambar diberi label', () => {
  const r = baca([b('[TIU]'), b('Pola?'), g('', 'p.png'), b('ANSWER: C'), b('Huruf?'), g('', 'q.png'), ...'ABCDE'.split('').map(h => g(h + '.', h + '.png')), b('ANSWER: D'), b(''), b('Tanpa huruf?'), g('', '1.png', '2.png', '3.png', '4.png', '5.png', '6.png'), b('ANSWER: E')]);
  assert.deepEqual(r.soal.map(s => [s.pertanyaan, s.berkas, s.kunci, s.salah.length]), [['Pola?', 'word-001.png', 'C', 0], ['Huruf?', 'word-002.png', 'D', 0], ['Tanpa huruf?', 'word-003.png', 'E', 0]]);
  assert.deepEqual(r.gambar.map(x => x.bagian.map(y => y.sumber + ':' + y.label).join()), ['p.png:', 'q.png:,A.png:A,B.png:B,C.png:C,D.png:D,E.png:E', '1.png:,2.png:A,3.png:B,4.png:C,5.png:D,6.png:E']);
  assert.equal(r.catatan.length, 1); assert.match(r.catatan[0], /Soal 3/);
});
test('Word susunan paket tryout: kunci, skor TKP, dan pembahasan diambil dari belakang', () => {
  const judul = t => b(t, { judul: true });
  const r = baca([judul('Petunjuk'), b('1. Kerjakan semua soal.'), judul('Tes Wawasan Kebangsaan (1-2)'), b('Pancasila'), b('1. Satu?'), ...opsi('a', 'b', 'c', 'd', 'e'), b('NKRI'), b('2. Perhatikan pernyataan berikut.'), b('1. Pertama'), b('Manakah?'), ...opsi('a', 'b', 'c', 'd', 'e'),
    judul('Tes Intelegensia Umum (3)'), b('3. Pola?'), g('', 'p.png'), b('Pilih salah satu gambar A-E.'), judul('Tes Karakteristik Pribadi (4-5)'), b('4. Sikap?'), ...opsi('a', 'b', 'c', 'd', 'e'), b('5. Lagi?'), ...opsi('a', 'b', 'c', 'd', 'e'),
    judul('Kunci Jawaban'), b('No | Kunci', { sel: [['No', 'Kunci', 'No', 'Kunci']] }), b('', { sel: [['1', 'E', '2', 'D']] }), judul('Pembahasan'), judul('TWK'), b('1. TWK · Pancasila'), b('[SOAL SIMULASI]'), b('Kunci: E. e'), b('Alasan satu.'), b('2. TWK · NKRI'), b('Alasan dua.'),
    judul('TIU'), b('3. TIU · Figural'), b('Kunci: Gambar C'), b('Diputar.'), judul('TKP'), b('4. TKP · Pelayanan'), b('Skor: A=1 · B=5 · C=3 · D=2 · E=4   (terbaik: B)'), b('Alasan empat.'), b('5. Skor 5: B. Skor: A = 3, B = 5, C = 4, D = 1, E = 2. Alasan lima.'), judul('Sumber Video'), b('Tautan')]);
  assert.equal(r.jenis, 'paket');
  assert.deepEqual(r.soal.map(s => [s.kategori, s.kunci, Object.values(s.poin).join(''), s.pembahasan, s.salah.length]), [['TWK', 'E', '', 'Alasan satu.', 0], ['TWK', 'D', '', 'Alasan dua.', 0], ['TIU', 'C', '', 'Diputar.', 0], ['TKP', '', '15324', 'Alasan empat.', 0], ['TKP', '', '35412', 'Alasan lima.', 0]]);
  assert.deepEqual(r.soal.map(s => s.grup), ['Pilar Negara', 'Pilar Negara', 'Figural Serial', 'Pelayanan', '']);
  assert.equal(r.soal[1].pertanyaan, 'Perhatikan pernyataan berikut.\n1. Pertama\nManakah?'); assert.equal(r.soal[0].opsi.E, 'e');
});
test('Word tanpa susunan yang dikenali ditolak dengan penjelasan', () => { assert.throws(() => susunSoal([b('Surat undangan'), b('Dengan hormat')]), /tidak dikenali/); });
test('GRUP berlaku sampai GRUP atau header berikutnya, dan terbaca dari Word maupun paket tryout', () => {
  const satu = '\nSoal?\nA. a\nB. b\nC. c\nD. d\nE. e\nANSWER: A\n';
  assert.deepEqual(parseSoal('[TWK]\nGRUP: Nasionalisme' + satu + satu + 'TOPIK: Integritas' + satu + '[TIU]' + satu).map(s => [s.kategori, s.grup, s.salah.length]), [['TWK', 'Nasionalisme', 0], ['TWK', 'Nasionalisme', 0], ['TWK', 'Integritas', 0], ['TIU', '', 0]]);
  const w = baca([b('[TIU]'), b('Grup: Figural Serial'), b('Pola?'), g('', 'p.png'), b('ANSWER: C'), b('Dua?'), ...opsi('a', 'b', 'c', 'd', 'e'), b('ANSWER: A')]);
  assert.deepEqual(w.soal.map(s => [s.grup, s.pertanyaan, s.salah.length]), [['Figural Serial', 'Pola?', 0], ['Figural Serial', 'Dua?', 0]]);
  const { grupBaku } = require('../assets/js/baca-word.js');
  for (const [k, dari, jadi] of [['TIU', 'Numerik – Untung Rugi', 'Numerik Soal Cerita'], ['TIU', 'Figural – Matriks 3×3 (versi teks)', 'Figural Matriks'], ['TIU', 'Verbal – Memperlemah Argumen', 'Verbal Analitis'], ['TIU', 'Numerik – Pola Bilangan Linear', 'Numerik Deret'], ['TWK', 'UUD 1945', 'Pilar Negara'], ['TKP', 'Jejaring Kerja', 'Jejaring Kerja'], ['TKP', '', '']]) assert.equal(grupBaku(k, dari), jadi, dari);
});
