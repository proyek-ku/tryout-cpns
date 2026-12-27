// Passing Grade SKD 2026, KepmenPANRB 674/2026, kebutuhan umum. Dipakai panel admin untuk mengisi paket.
const STANDAR_SKD = { menit: 100, soal: { TWK: 30, TIU: 35, TKP: 45 }, kkm: { TWK: 65, TIU: 80, TKP: 166 } };
const BAGIAN = ['TWK', 'TIU', 'TKP'];
const POIN_MAKS = 5; // per soal, sama untuk ketiga bagian

/** Passing Grade untuk jumlah soal ini dengan proporsi resmi. TWK dan TIU naik ke kelipatan 5 (poinnya selalu 5), TKP ke bilangan bulat. */
function kkmStandar(jumlah) {
  return Object.fromEntries(BAGIAN.map(k => {
    const kelipatan = k === 'TKP' ? 1 : POIN_MAKS;
    return [k, Math.ceil(jumlah[k] * STANDAR_SKD.kkm[k] / (STANDAR_SKD.soal[k] * kelipatan)) * kelipatan];
  }));
}

/** @return {{singkat, lengkap}[]} kosong kalau paketnya sudah sesuai standar. soal boleh kosong (server lama). */
function peringatanPaket({ tipe, soal, durasi, kkm }) {
  if (tipe === 'member' || !soal) return [];
  const hasil = [], tulis = o => BAGIAN.map(k => `${k} ${o[k]}`).join(', '), standar = kkmStandar(soal);
  if (tipe === 'ujian') {
    if (BAGIAN.some(k => soal[k] !== STANDAR_SKD.soal[k])) hasil.push({ singkat: 'Bukan 30/35/45', lengkap: `Susunan soalnya ${tulis(soal)}. Susunan SKD resmi: ${tulis(STANDAR_SKD.soal)}.` });
    if (durasi !== STANDAR_SKD.menit) hasil.push({ singkat: 'Bukan 100 menit', lengkap: `Durasi SKD resmi ${STANDAR_SKD.menit} menit.` });
  }
  if (BAGIAN.some(k => kkm[k] < standar[k])) hasil.push({ singkat: 'Passing Grade di bawah standar', lengkap: `Passing Grade di bawah standar. Untuk jumlah soal ini standarnya ${tulis(standar)}.` });
  const mustahil = BAGIAN.filter(k => soal[k] && kkm[k] > soal[k] * POIN_MAKS);
  if (mustahil.length) hasil.push({ singkat: 'Passing Grade terlalu tinggi', lengkap: `Passing Grade ${mustahil.join(' dan ')} melebihi nilai tertinggi yang bisa dicapai, jadi tidak ada peserta yang bisa lulus.` });
  return hasil;
}

if (typeof module !== 'undefined') module.exports = { STANDAR_SKD, kkmStandar, peringatanPaket };
