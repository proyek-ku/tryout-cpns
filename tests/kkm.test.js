const test = require('node:test'), assert = require('node:assert/strict');
const { kkmStandar, peringatanPaket } = require('../assets/js/kkm.js');
const penuh = { TWK: 30, TIU: 35, TKP: 45 }, kecil = { TWK: 6, TIU: 6, TKP: 8 };
const ujian = (x = {}) => peringatanPaket({ tipe: 'ujian', soal: penuh, durasi: 100, kkm: { TWK: 65, TIU: 80, TKP: 166 }, ...x }).map(p => p.singkat);

test('Passing Grade standar: angka resmi untuk 30/35/45, sebanding untuk paket kecil', () => {
  assert.deepEqual(kkmStandar(penuh), { TWK: 65, TIU: 80, TKP: 166 });
  assert.deepEqual(kkmStandar(kecil), { TWK: 15, TIU: 15, TKP: 30 });
  assert.deepEqual(kkmStandar({ TWK: 0, TIU: 0, TKP: 0 }), { TWK: 0, TIU: 0, TKP: 0 });
});
test('peringatan paket: susunan, durasi, Passing Grade di bawah standar, dan Passing Grade yang mustahil dicapai', () => {
  assert.deepEqual(ujian(), []);
  assert.deepEqual(ujian({ kkm: { TWK: 60, TIU: 80, TKP: 166 } }), ['Passing Grade di bawah standar']);
  assert.deepEqual(ujian({ soal: kecil, kkm: { TWK: 15, TIU: 15, TKP: 30 } }), ['Bukan 30/35/45']);
  assert.deepEqual(ujian({ soal: kecil }), ['Bukan 30/35/45', 'Passing Grade terlalu tinggi']); // 6 soal TWK paling tinggi 30
  assert.deepEqual(ujian({ durasi: 90 }), ['Bukan 100 menit']);
  assert.deepEqual(ujian({ tipe: 'guest', soal: kecil, kkm: { TWK: 15, TIU: 15, TKP: 30 }, durasi: 20 }), []); // kuis gratis memang boleh pendek
  assert.deepEqual(ujian({ tipe: 'member', soal: undefined }), []);
  assert.deepEqual(ujian({ soal: undefined }), []); // server lama belum mengirim jumlah soal
});
