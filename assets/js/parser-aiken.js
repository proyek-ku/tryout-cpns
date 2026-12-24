/**
 * Mengubah teks format [TWK]/[TIU]/[TKP] menjadi daftar soal.
 * Tiap soal: {kategori, pertanyaan, gambar_url, opsi:{A..E}, kunci, poin:{A..E}, pembahasan, baris, salah:[], catatan:[]}
 * "salah" harus diperbaiki sebelum disimpan, "catatan" hanya pengingat.
 * Satu header berlaku untuk soal-soal berikutnya sampai ada header baru.
 */
function parseSoal(teks) {
  const baris = String(teks).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n');
  const HEADER = /^\[(TWK|TIU|TKP)\]$/i, OPSI = /^([A-E])\s*[.)]\s*(.*)$/i;
  const KUNCI = /^(?:ANSWER|JAWABAN|KUNCI)\s*:\s*(.*)$/i, BAHAS = /^PEMBAHASAN\s*:\s*(.*)$/i, GAMBAR = /^GAMBAR\s*:\s*(.*)$/i;
  const hasil = [];
  let soal = null, kategori = null, isi = null, kosong = false;

  const mulai = no => {
    soal = { kategori, pertanyaan: '', gambar_url: '', opsi: {}, kunci: '', poin: {}, pembahasan: '', baris: no, salah: [], catatan: [] };
    isi = 'pertanyaan';
    hasil.push(soal);
  };
  const sambung = (lama, baru) => lama ? lama + (kosong ? '\n\n' : '\n') + baru : baru;
  // Baris biasa setelah soal lengkap dianggap soal baru hanya kalau sesudahnya ada opsi A.
  const adaSoalLagi = i => {
    for (let j = i; j < baris.length && !HEADER.test(baris[j].trim()); j++) if (/^A\s*[.)]\s*\S/i.test(baris[j].trim())) return true;
    return false;
  };

  baris.forEach((mentah, i) => {
    const b = mentah.trim();
    let m;
    if (!b) { kosong = true; return; }
    if ((m = b.match(HEADER))) {
      kategori = m[1].toUpperCase();
      soal = null;
    } else if (!kategori) {
      if (!hasil.length) hasil.push({ kategori: '', pertanyaan: b, gambar_url: '', opsi: {}, kunci: '', poin: {}, pembahasan: '', baris: i + 1, salah: ['Belum ada header [TWK], [TIU], atau [TKP] di atas soal'], catatan: [] });
    } else {
      const selesai = soal && (soal.kunci || isi === 'pembahasan' || (soal.kategori === 'TKP' && soal.opsi.E !== undefined && /\[\s*\d+\s*\]$/.test(soal.opsi.E)));
      if (soal && (m = b.match(KUNCI)) && isi !== 'pembahasan') { soal.kunci = m[1].trim().replace(/[.)]$/, '').toUpperCase(); isi = 'kunci'; }
      else if (soal && (m = b.match(BAHAS))) { soal.pembahasan = m[1]; isi = 'pembahasan'; }
      else if (soal && isi === 'pertanyaan' && (m = b.match(GAMBAR))) soal.gambar_url = m[1].trim();
      else if (soal && isi !== 'pembahasan' && isi !== 'kunci' && (m = b.match(OPSI)) && (isi !== 'pertanyaan' || m[1].toUpperCase() === 'A') && soal.opsi[m[1].toUpperCase()] === undefined) {
        isi = m[1].toUpperCase();
        soal.opsi[isi] = m[2].trim();
      } else if (!soal || (selesai && kosong && adaSoalLagi(i))) {
        mulai(i + 1);
        if ((m = b.match(GAMBAR))) soal.gambar_url = m[1].trim(); else soal.pertanyaan = b;
      } else if (isi === 'pertanyaan' || isi === 'pembahasan') soal[isi] = sambung(soal[isi], b);
      else if (soal.opsi[isi] !== undefined) soal.opsi[isi] = sambung(soal.opsi[isi], b);
      else soal.salah.push('Baris ' + (i + 1) + ' tidak dikenali: "' + b.slice(0, 40) + '"');
    }
    kosong = false;
  });

  hasil.forEach(s => { if (s.kategori) periksa(s); });
  return hasil;
}

function periksa(s) {
  const HURUF = ['A', 'B', 'C', 'D', 'E'];
  if (!s.pertanyaan) s.salah.push('Pertanyaan kosong');
  if (s.gambar_url && !/^https:\/\//i.test(s.gambar_url)) s.salah.push('Alamat gambar harus diawali https://');
  if (s.kategori === 'TKP') {
    for (const h of HURUF) {
      const m = (s.opsi[h] || '').match(/^([\s\S]*?)\s*\[\s*(-?\d+)\s*\]$/);
      if (m) { s.opsi[h] = m[1]; s.poin[h] = Number(m[2]); }
    }
  }
  const kurang = HURUF.filter(h => !s.opsi[h]);
  if (kurang.length) s.salah.push(`Opsi ${kurang.join(', ')} belum ada (harus 5 opsi)`);
  if (s.kategori === 'TKP') {
    const salahBobot = HURUF.filter(h => s.opsi[h] && !(s.poin[h] >= 1 && s.poin[h] <= 5));
    if (salahBobot.length) s.salah.push(`Bobot opsi ${salahBobot.join(', ')} harus [1] sampai [5]`);
    else if (!kurang.length && new Set(Object.values(s.poin)).size < 5) s.catatan.push('Ada bobot yang sama');
    s.kunci = '';
  } else if (!s.kunci) s.salah.push('Baris ANSWER belum ada');
  else if (!HURUF.includes(s.kunci)) s.salah.push(`ANSWER "${s.kunci}" harus A sampai E`);
}

if (typeof module !== 'undefined') module.exports = { parseSoal };
