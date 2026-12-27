/**
 * Membaca berkas soal Word (.docx) atau teks (.txt) di browser admin, tanpa pustaka luar, lalu menyusunnya menjadi
 * teks format [TWK]/[TIU]/[TKP] untuk parser-aiken.js. Hasilnya masuk ke kotak import supaya bisa diperiksa dulu.
 *
 * Dua susunan yang dikenali:
 *   aiken  tiap soal diawali atau dinaungi header [TWK], [TIU], atau [TKP]
 *   paket  soal bernomor per bagian (Tes Wawasan Kebangsaan, ...), kunci dan pembahasan di belakang
 *
 * "Baris" di sini: { teks, gambar: [{ sumber, potong }], judul, sel, bentuk }. sel = isi tabel, hanya di baris tabel.
 */
const ABJAD = ['A', 'B', 'C', 'D', 'E'];
const NAMA_BAGIAN = [['TWK', /wawasan kebangsaan|^twk\b/i], ['TIU', /intelegen|inteligen|^tiu\b/i], ['TKP', /karakteristik pribadi|^tkp\b/i]];

/** Nama grup disamakan dengan kisi-kisi SKD, karena label di paket tryout jauh lebih rinci ("Numerik – Untung Rugi"). */
function grupBaku(kategori, label) {
  const t = String(label || '').replace(/\(versi teks\)/i, '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (kategori === 'TWK') return /pilar|pancasila|uud|nkri|bhinneka|sejarah/i.test(t) ? 'Pilar Negara' : t.slice(0, 60);
  if (kategori !== 'TIU') return t.slice(0, 60);
  if (/figural/i.test(t)) return 'Figural ' + (/analogi/i.test(t) ? 'Analogi' : /ketidaksamaan/i.test(t) ? 'Ketidaksamaan' : /matriks/i.test(t) ? 'Matriks' : 'Serial');
  if (/analogi/i.test(t)) return 'Verbal Analogi';
  if (/silogisme/i.test(t)) return 'Verbal Silogisme';
  if (/verbal|analitis|argumen|simpulan/i.test(t)) return 'Verbal Analitis';
  if (/deret|pola bilangan/i.test(t)) return 'Numerik Deret';
  if (/perbandingan (kuantitatif|tiga)/i.test(t)) return 'Numerik Perbandingan Kuantitatif';
  if (/pecahan|desimal|berhitung/i.test(t)) return 'Numerik Berhitung';
  return /numerik|cerita/i.test(t) ? 'Numerik Soal Cerita' : t.slice(0, 60);
}

// ---------- menyusun teks (tidak memakai DOM, diuji di Node) ----------
/** @return { teks, jumlah, jenis, gambar: [{ nama, bagian: [{ sumber, potong, label }] }], catatan: [] } */
function susunSoal(baris) {
  const jenis = baris.some(b => /^\[(TWK|TIU|TKP)\]$/i.test(b.teks.trim())) ? 'aiken' : 'paket';
  const soal = (jenis === 'aiken' ? dariAiken : dariPaket)(baris);
  if (!soal.length) throw new Error('Soalnya tidak dikenali. Pakai header [TWK], [TIU], atau [TKP] seperti di contoh, atau susunan paket tryout: soal bernomor per bagian, lalu kunci dan pembahasan di belakang.');
  const gambar = [], catatan = [];
  const teks = soal.map((s, i) => {
    const no = i + 1, isi = [`[${s.kategori}]`];
    if (s.grup) isi.push('GRUP: ' + s.grup);
    if (s.gambar.length) {
      const nama = `word-${String(no).padStart(3, '0')}.png`;
      if (labeliPilihan(s)) catatan.push(`Soal ${no}: lima gambar terakhir diberi label A sampai E sesuai urutannya. Pastikan urutannya benar`);
      gambar.push({ nama, bagian: s.gambar });
      isi.push('GAMBAR: ' + nama);
    }
    if (s.bentuk) catatan.push(`Soal ${no}: ada bentuk, diagram, atau simbol Word yang tidak bisa dibaca. Ubah menjadi gambar dulu kalau itu bagian dari soal`);
    return isi.concat(s.baris.filter(x => !(s.gambar.length && /^GAMBAR\s*:/i.test(x)))).join('\n');
  }).join('\n\n');
  return { teks, jumlah: soal.length, jenis, gambar, catatan };
}

/** Gambar pilihan yang tidak didahului "A.", "B.", dan seterusnya: lima yang terakhir dianggap A sampai E. */
function labeliPilihan(s) {
  const adaOpsi = s.baris.some(x => /^[A-E]\s*[.)]/i.test(x));
  if (adaOpsi || s.gambar.some(g => g.label) || s.gambar.length < 5 || s.gambar.length > 6) return false;
  s.gambar.slice(-5).forEach((g, i) => { g.label = ABJAD[i]; });
  return true;
}
const soalBaru = kategori => ({ kategori, baris: [], gambar: [], bentuk: false });
const tambahGambar = (s, b, label) => { s.gambar.push(...b.gambar.map(g => ({ ...g, label }))); s.bentuk ||= Boolean(b.bentuk); };

function dariAiken(baris) {
  const OPSI = /^([A-E])\s*[.)]/i, SELESAI = /^(ANSWER|JAWABAN|KUNCI|PEMBAHASAN)\s*:/i, HEADER = /^\[(TWK|TIU|TKP)\]$/i;
  const hasil = [];
  let kategori = '', grup = '', s = null, isi = '', jeda = false;
  // Word sering tanpa baris kosong antarsoal. Paragraf setelah pembahasan adalah soal baru kalau berikutnya ada pilihan A
  // dan tidak ada baris kosong lain yang lebih pantas menjadi pemisahnya.
  const soalBerikut = i => {
    let kosong = false;
    for (let j = i; j < baris.length; j++) {
      const t = baris[j].teks.trim();
      if (!t && !baris[j].gambar.length) { if (j > i) kosong = true; continue; }
      if (j > i && (HEADER.test(t) || SELESAI.test(t))) return SELESAI.test(t) && !/^PEMBAHASAN/i.test(t) && (jeda || !kosong);
      if (/^A\s*[.)]/i.test(t)) return jeda || !kosong;
    }
    return false;
  };
  baris.forEach((b, i) => {
    const t = b.teks.trim(), m = t.match(HEADER);
    if (!t && !b.gambar.length) { s && (s.bentuk ||= Boolean(b.bentuk)); jeda = true; return; }
    if (m) { kategori = m[1].toUpperCase(); grup = ''; s = null; isi = ''; jeda = false; return; }
    if (!kategori) { jeda = false; return; } // judul atau petunjuk di atas header pertama
    const g = t.match(/^(?:GRUP|TOPIK)\s*:\s*(.*)$/i);
    if (g) { grup = g[1].trim(); s = null; isi = ''; jeda = false; return; }
    const opsi = t.match(OPSI), tkpUsai = s && s.kategori === 'TKP' && isi === 'E' && /\[\s*\d+\s*\]$/.test(s.baris[s.baris.length - 1]);
    const usai = isi === 'kunci' || isi === 'bahas' || tkpUsai;
    if (!s || (usai && !SELESAI.test(t) && (isi !== 'bahas' || /^GAMBAR\s*:/i.test(t) || (b.gambar.length && jeda) || soalBerikut(i)))) {
      s = soalBaru(kategori);
      s.grup = grup;
      hasil.push(s);
      isi = 'tanya';
    }
    if (/^PEMBAHASAN\s*:/i.test(t)) isi = 'bahas';
    else if (SELESAI.test(t)) isi = 'kunci';
    else if (opsi && isi !== 'bahas' && isi !== 'kunci') isi = opsi[1].toUpperCase();
    if (isi === 'bahas' && b.gambar.length) s.bentuk = true; // gambar pembahasan belum didukung, admin diberi tahu
    else tambahGambar(s, b, ABJAD.includes(isi) ? isi : '');
    // Nomor otomatis Word di depan pertanyaan tidak diperlukan. Nomor di tengah soal (pernyataan 1, 2, 3) dipertahankan.
    if (t) s.baris.push(b.nomor && s.baris.length ? `${b.nomor}. ${t}` : s.baris.length ? t : t.replace(/^\d{1,3}\s*[.)]\s+(?=\S)/, ''));
    jeda = false;
  });
  // Pilihan yang seluruhnya gambar tidak perlu baris "A." kosong.
  hasil.forEach(x => { if (x.gambar.length) x.baris = x.baris.filter(y => !/^[A-E]\s*[.)]$/i.test(y)); });
  return hasil;
}

function dariPaket(baris) {
  const soal = [], perNomor = {}, tabelKunci = {};
  let tahap = '', kategori = '', s = null, isi = '', kini = null, terakhir = 0, subjudul = '';
  const berikutnya = i => baris.slice(i + 1).map(b => (b.nomor ? b.nomor + '. ' : '') + b.teks.trim()).find(Boolean) || '';
  baris.forEach((b, i) => {
    if (b.sel) {
      for (const sel of b.sel) for (let k = 0; k + 1 < sel.length; k += 2) if (/^\d{1,3}$/.test(sel[k].trim()) && /^[A-E]$/i.test(sel[k + 1].trim())) tabelKunci[sel[k].trim()] = sel[k + 1].trim().toUpperCase();
      if (tahap !== 'soal') return;
    }
    const polos = b.teks.trim(), t = b.nomor && polos ? `${b.nomor}. ${polos}` : polos;
    if (!t && !b.gambar.length) { if (s && tahap === 'soal') s.bentuk ||= Boolean(b.bentuk); return; }
    const judul = b.judul || (t.length < 70 && !/^\d|^[A-E][.)]|[.?!]$/.test(t));
    if (judul && /^(kunci|pembahasan)/i.test(t) && !/^kunci\s*:/i.test(t)) { if (soal.length) { tahap = 'kunci'; kini = null; terakhir = 0; } return; }
    if (judul && b.judul && tahap === 'kunci' && /^sumber/i.test(t)) { tahap = 'habis'; return; }
    const bagian = judul && tahap !== 'kunci' && tahap !== 'habis' && NAMA_BAGIAN.find(([, pola]) => pola.test(t));
    if (bagian) { tahap = 'soal'; kategori = bagian[0]; s = null; isi = ''; subjudul = ''; return; }

    if (tahap === 'soal') {
      const no = t.match(/^(\d{1,3})\s*[.)]\s*([\s\S]*)$/), opsi = t.match(/^([A-E])\s*[.)]/);
      const lengkap = !s || isi === 'E' || s.gambar.length;
      if (no && lengkap && (Number(no[1]) === terakhir + 1 || !terakhir)) {
        s = perNomor[no[1]] = soalBaru(kategori);
        s.grup = grupBaku(kategori, subjudul);
        soal.push(s);
        terakhir = Number(no[1]);
        isi = 'tanya';
        tambahGambar(s, b, '');
        if (no[2]) s.baris.push(no[2]);
      } else if (!s || b.judul) { if (/^\d/.test(berikutnya(i)) && t.length < 60) subjudul = t; return; }
      else if (opsi && opsi[1] === (isi === 'tanya' ? 'A' : ABJAD[ABJAD.indexOf(isi) + 1])) {
        isi = opsi[1];
        tambahGambar(s, b, b.gambar.length ? isi : '');
        s.baris.push(t);
      } else if (isi === 'E' && !b.gambar.length && /^\d/.test(berikutnya(i))) { subjudul = t; return; } // subjudul seperti "Pancasila"
      else { tambahGambar(s, b, ABJAD.includes(isi) ? isi : ''); if (t) s.baris.push(t); }
    } else if (tahap === 'kunci') {
      const no = t.match(/^(\d{1,3})\s*[.)]\s*([\s\S]*)$/);
      let sisa = t;
      if (no && perNomor[no[1]] && Number(no[1]) > terakhir && /^(TWK|TIU|TKP)\b|^[A-E]\s*[.)]|^(skor|kunci)\b|^[A-E]$/i.test(no[2])) {
        kini = perNomor[no[1]];
        terakhir = Number(no[1]);
        kini.bahas = [];
        const topik = no[2].match(/^(?:TWK|TIU|TKP)\b\s*[·:–-]?\s*(.*)$/i); // "12. TIU · Analogi"
        if (topik) { if (topik[1]) kini.grup = grupBaku(kini.kategori, topik[1]); return; }
        sisa = no[2];
        const k = kini.kategori !== 'TKP' && sisa.match(/^(?:kunci\s*:?\s*)?([A-E])(?:\s*[.)]\s*|$)([\s\S]*)$/i);
        if (k) { kini.kunci = k[1].toUpperCase(); if (k[2]) kini.bahas.push(k[2]); return; }
      }
      if (!kini || b.judul || /^\[[^\]]*\]$/.test(sisa)) return; // label sumber
      const kunci = sisa.match(/^kunci\s*:\s*(?:gambar\s+)?([A-E])\b/i);
      if (kunci) { kini.kunci = kunci[1].toUpperCase(); return; }
      const skor = kini.kategori === 'TKP' && !kini.poin && sisa.match(/skor\s*:?\s*(A\s*=\s*\d[\s\S]*?E\s*=\s*\d+)\s*(?:\(terbaik[^)]*\))?\s*\.?\s*([\s\S]*)$/i);
      if (skor) {
        kini.poin = Object.fromEntries([...skor[1].matchAll(/([A-E])\s*=\s*(\d+)/gi)].map(x => [x[1].toUpperCase(), x[2]]));
        if (skor[2]) kini.bahas.push(skor[2]);
      } else kini.bahas.push(sisa);
    }
  });
  Object.entries(perNomor).forEach(([no, x]) => {
    if (x.kategori === 'TKP') {
      if (x.poin) {
        let h = '';
        const akhir = {};
        x.baris.forEach((y, i) => { const m = y.match(/^([A-E])\s*[.)]/); if (m) h = m[1]; if (h) akhir[h] = i; });
        for (const [huruf, i] of Object.entries(akhir)) if (x.poin[huruf]) x.baris[i] += ` [${x.poin[huruf]}]`;
      }
    } else if (x.kunci || tabelKunci[no]) x.baris.push('ANSWER: ' + (x.kunci || tabelKunci[no]));
    if (x.bahas && x.bahas.length) x.baris.push('PEMBAHASAN: ' + x.bahas.join('\n'));
  });
  return soal;
}

// ---------- membaca .docx ----------
/** Berkas .docx adalah zip. @return nama => Promise<Uint8Array | null> */
function bukaZip(buffer) {
  const v = new DataView(buffer), isi = {};
  let akhir = buffer.byteLength - 22;
  while (akhir >= 0 && v.getUint32(akhir, true) !== 0x06054b50) akhir--;
  if (akhir < 0) throw new Error('Berkas ini bukan Word .docx. Buka di Word, lalu Simpan Sebagai .docx.');
  for (let n = v.getUint16(akhir + 10, true), p = v.getUint32(akhir + 16, true); n > 0; n--) {
    const pNama = v.getUint16(p + 28, true), nama = new TextDecoder().decode(new Uint8Array(buffer, p + 46, pNama));
    isi[nama] = { cara: v.getUint16(p + 10, true), panjang: v.getUint32(p + 20, true), di: v.getUint32(p + 42, true) };
    p += 46 + pNama + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async nama => {
    const f = isi[nama];
    if (!f) return null;
    const mulai = f.di + 30 + v.getUint16(f.di + 26, true) + v.getUint16(f.di + 28, true), data = new Uint8Array(buffer, mulai, f.panjang);
    if (f.cara === 0) return data;
    return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  };
}

const PANGKAT = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '(': '⁽', ')': '⁾', n: 'ⁿ' };
const INDEKS = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '−': '₋', '(': '₍', ')': '₎', n: 'ₙ' };
/** x² di Word hanyalah angka 2 yang dinaikkan. Tanpa ini soalnya berubah menjadi x2. */
const naik = (t, peta, tanda) => !t.trim() ? t : [...t].every(c => peta[c]) ? [...t].map(c => peta[c]).join('') : tanda + (t.length > 1 ? `(${t})` : t);
const anak = (n, nama) => [...n.children].filter(x => x.localName === nama);
const nilaiW = (n, nama = 'val') => n ? n.getAttribute('w:' + nama) : null;
const cari = (n, nama) => n.getElementsByTagNameNS('*', nama);

/** Rumus dari editor persamaan Word: pecahan, pangkat, indeks, dan akar. Selain itu dibaca berurutan. */
function rumus(n) {
  const isi = x => x ? [...x.children].map(rumus).join('') : '', bagian = nama => isi(anak(n, nama)[0]), kurung = t => /^[\w.,√]*$/.test(t) ? t : `(${t})`;
  if (n.localName === 't') return n.textContent;
  if (n.localName === 'f') return `${kurung(bagian('num'))}/${kurung(bagian('den'))}`;
  if (n.localName === 'sSup') return kurung(bagian('e')) + naik(bagian('sup'), PANGKAT, '^');
  if (n.localName === 'sSub') return bagian('e') + naik(bagian('sub'), INDEKS, '_');
  if (n.localName === 'rad') return naik(bagian('deg'), PANGKAT, '') + '√' + kurung(bagian('e'));
  if (n.localName === 'd') return `(${[...anak(n, 'e')].map(isi).join(', ')})`;
  return isi(n);
}

async function barisDocx(buffer) {
  const ambil = bukaZip(buffer);
  const xml = async nama => { const d = await ambil(nama); return d ? new DOMParser().parseFromString(new TextDecoder().decode(d), 'application/xml') : null; };
  const [dok, rel, nomorXml, gaya] = await Promise.all(['word/document.xml', 'word/_rels/document.xml.rels', 'word/numbering.xml', 'word/styles.xml'].map(xml));
  if (!dok) throw new Error('Isi dokumen Word tidak ditemukan. Simpan ulang berkasnya sebagai .docx.');
  const tautan = {}, bentukNomor = {}, hitung = {}, namaGaya = {};
  if (rel) for (const r of cari(rel, 'Relationship')) if (r.getAttribute('TargetMode') !== 'External') tautan[r.getAttribute('Id')] = r.getAttribute('Target').replace(/^\/?(word\/)?/, 'word/');
  if (gaya) for (const g of cari(gaya, 'style')) namaGaya[nilaiW(g, 'styleId')] = nilaiW(anak(g, 'name')[0]) || '';
  if (nomorXml) {
    const abstrak = {};
    for (const a of cari(nomorXml, 'abstractNum')) abstrak[nilaiW(a, 'abstractNumId')] = Object.fromEntries(anak(a, 'lvl').map(l => [nilaiW(l, 'ilvl'), nilaiW(anak(l, 'numFmt')[0])]));
    for (const n of cari(nomorXml, 'num')) bentukNomor[nilaiW(n, 'numId')] = abstrak[nilaiW(anak(n, 'abstractNumId')[0])] || {};
  }
  const hasil = [];
  let daftarHuruf = ''; // daftar A, B, C otomatis yang sedang berjalan

  function paragraf(p) {
    const potongan = [{ teks: '', gambar: [], bentuk: false }], ini = () => potongan[potongan.length - 1];
    const jalan = (n, letak) => {
      for (const x of n.children) {
        const nama = x.localName;
        if (['pPr', 'rPr', 'del', 'moveFrom', 'Fallback', 'instrText'].includes(nama)) continue;
        if (nama === 't') ini().teks += letak === 'superscript' ? naik(x.textContent, PANGKAT, '^') : letak === 'subscript' ? naik(x.textContent, INDEKS, '_') : x.textContent;
        else if (nama === 'tab') ini().teks += '\t';
        else if (nama === 'noBreakHyphen') ini().teks += '-';
        else if (nama === 'cr' || (nama === 'br' && nilaiW(x, 'type') !== 'page')) potongan.push({ teks: '', gambar: [], bentuk: false });
        else if (nama === 'sym') ini().bentuk = true;
        else if (nama === 'oMath') ini().teks += rumus(x);
        else if (nama === 'drawing' || nama === 'pict' || nama === 'object') gambarDi(x);
        else jalan(x, nama === 'r' ? nilaiW((cari(x, 'rPr')[0] && cari(cari(x, 'rPr')[0], 'vertAlign')[0]) || null) : letak);
      }
    };
    const gambarDi = x => {
      const foto = [...cari(x, 'blip')], lama = [...cari(x, 'imagedata')];
      for (const f of foto) {
        const potong = f.parentElement && anak(f.parentElement, 'srcRect')[0], sisi = k => Math.max(0, Number(potong && potong.getAttribute(k)) || 0) / 100000;
        const sumber = tautan[f.getAttribute('r:embed')];
        if (sumber) ini().gambar.push({ sumber, potong: [sisi('l'), sisi('t'), sisi('r'), sisi('b')] }); else ini().bentuk = true;
      }
      if (!foto.length) for (const f of lama) if (tautan[f.getAttribute('r:id')]) ini().gambar.push({ sumber: tautan[f.getAttribute('r:id')], potong: [0, 0, 0, 0] });
      if (!foto.length && !lama.length) ini().bentuk = true;
    };
    jalan(p, '');

    const pPr = anak(p, 'pPr')[0], numPr = pPr && anak(pPr, 'numPr')[0], idGaya = pPr && nilaiW(anak(pPr, 'pStyle')[0]);
    const judul = /^(heading|judul|title)/i.test(namaGaya[idGaya] || idGaya || '');
    const kosong = potongan.every(x => !x.teks.trim() && !x.gambar.length);
    let awalan = '', nomor = '';
    if (numPr && !kosong) {
      const id = nilaiW(anak(numPr, 'numId')[0]), tingkat = nilaiW(anak(numPr, 'ilvl')[0]) || '0', jenis = (bentukNomor[id] || {})[tingkat], kunci = id + '/' + tingkat;
      if (/^(upper|lower)Letter$/.test(jenis || '')) {
        // Tiap soal mulai lagi dari A walaupun Word meneruskan daftar yang sama.
        hitung[kunci] = daftarHuruf === kunci && hitung[kunci] < 5 ? hitung[kunci] + 1 : 1;
        daftarHuruf = kunci;
        awalan = ABJAD[hitung[kunci] - 1] + '. ';
      } else {
        daftarHuruf = '';
        if (jenis === 'decimal') nomor = String(hitung[kunci] = (hitung[kunci] || 0) + 1);
      }
    } else if (!kosong) daftarHuruf = '';
    potongan.forEach((x, i) => {
      // Beberapa pilihan dalam satu baris yang dipisah tab: "A. 12 <tab> B. 14".
      const pecah = (i ? '' : awalan) + x.teks.replace(/\u00a0/g, ' ');
      const bagian = /^\s*[A-D]\s*[.)]/.test(pecah) ? pecah.split(/\t+\s*(?=[B-E]\s*[.)])/) : [pecah];
      bagian.forEach((t, k) => hasil.push({ teks: t.replace(/\t/g, ' ').trim(), gambar: k ? [] : x.gambar, bentuk: !k && x.bentuk, judul, nomor: i || k ? '' : nomor }));
    });
  }
  const teksSel = c => [...cari(c, 'p')].map(p => [...cari(p, 't')].map(t => t.textContent).join('')).join(' ').trim();
  function blok(induk) {
    for (const x of induk.children) {
      if (x.localName === 'p') paragraf(x);
      else if (x.localName === 'sdt') { const c = anak(x, 'sdtContent')[0]; if (c) blok(c); }
      else if (x.localName === 'tbl') {
        const sel = anak(x, 'tr').map(r => anak(r, 'tc')), isi = sel.map(r => r.map(teksSel));
        // Tabel untuk menata soal atau gambar dibaca per sel. Tabel data dibaca per baris.
        const tataLetak = cari(x, 'blip').length || isi.flat().some(t => /^\[(TWK|TIU|TKP)\]|^[A-E]\s*[.)]\s*\S/i.test(t));
        if (tataLetak) sel.flat().forEach(blok);
        else isi.forEach(r => hasil.push({ teks: r.join(' | '), gambar: [], sel: [r] }));
      }
    }
  }
  blok(cari(dok, 'body')[0]);
  return { baris: hasil, ambil };
}

// ---------- gambar ----------
const TIPE_GAMBAR = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
/** Semua gambar milik satu soal menjadi satu berkas: gambar soal di atas, pilihan A sampai E di bawahnya. @return Blob */
async function satukanGambar(bagian, ambil) {
  const berkas = await Promise.all(bagian.map(async b => {
    const tipe = TIPE_GAMBAR[b.sumber.split('.').pop().toLowerCase()], data = await ambil(b.sumber);
    if (!data || !tipe) throw new Error('jenis gambarnya tidak didukung. Di Word, klik kanan gambarnya, simpan sebagai PNG, lalu tempel ulang');
    return new Blob([data], { type: tipe });
  }));
  if (bagian.length === 1 && !bagian[0].label && bagian[0].potong.every(x => !x)) return berkas[0];
  const foto = await Promise.all(berkas.map(async (f, i) => {
    const g = await createImageBitmap(f), [l, t, r, b] = bagian[i].potong;
    return { g, x: l * g.width, y: t * g.height, w: Math.max(1, g.width * (1 - l - r)), h: Math.max(1, g.height * (1 - t - b)), label: bagian[i].label };
  }));
  const JARAK = 24, LABEL = 44, soal = foto.filter(f => !f.label), pilihan = foto.filter(f => f.label);
  for (const f of soal) { const s = Math.min(1, 1100 / f.w); f.lw = f.w * s; f.lh = f.h * s; }
  for (const f of pilihan) { const s = Math.min(1, 340 / f.w, 340 / f.h); f.lw = f.w * s; f.lh = f.h * s; }
  // Tiga kolom supaya pilihan tetap terbaca di layar HP.
  const kolom = 3, lw = Math.max(0, ...pilihan.map(f => f.lw)), lh = Math.max(0, ...pilihan.map(f => f.lh)), jajar = Math.min(kolom, pilihan.length);
  const lebar = Math.max(...soal.map(f => f.lw), jajar * lw + (jajar - 1) * JARAK, 1) + 2 * JARAK;
  const tinggi = JARAK + soal.reduce((n, f) => n + f.lh + JARAK, 0) + Math.ceil(pilihan.length / kolom) * (LABEL + lh + JARAK);
  const k = Object.assign(document.createElement('canvas'), { width: Math.round(lebar), height: Math.round(tinggi) }), c = k.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, k.width, k.height);
  c.fillStyle = '#000';
  c.font = '700 32px "Atkinson Hyperlegible", sans-serif';
  c.textAlign = 'center';
  let y = JARAK;
  for (const f of soal) { c.drawImage(f.g, f.x, f.y, f.w, f.h, (lebar - f.lw) / 2, y, f.lw, f.lh); y += f.lh + JARAK; }
  pilihan.forEach((f, i) => {
    const kiri = (lebar - (jajar * lw + (jajar - 1) * JARAK)) / 2 + (i % kolom) * (lw + JARAK), atas = y + Math.floor(i / kolom) * (LABEL + lh + JARAK);
    c.fillText(f.label, kiri + lw / 2, atas + 32);
    c.drawImage(f.g, f.x, f.y, f.w, f.h, kiri + (lw - f.lw) / 2, atas + LABEL, f.lw, f.lh);
  });
  return new Promise(ok => k.toBlob(ok, 'image/png'));
}

/** @return hasil susunSoal ditambah siapkan(bagian) => Promise<Blob> */
async function bacaBerkasSoal(berkas) {
  if (berkas.size > 40e6) throw new Error('Berkasnya terlalu besar, paling besar 40 MB. Bagi menjadi beberapa berkas.');
  if (/\.docx$/i.test(berkas.name)) {
    if (!('DecompressionStream' in window)) throw new Error('Browser ini terlalu lama untuk membaca Word. Perbarui Chrome, atau salin isinya lalu tempel di kotak soal.');
    const { baris, ambil } = await barisDocx(await berkas.arrayBuffer());
    return { ...susunSoal(baris), siapkan: bagian => satukanGambar(bagian, ambil) };
  }
  if (/\.txt$/i.test(berkas.name)) {
    const teks = await berkas.text();
    if (/^\s*\[(TWK|TIU|TKP)\]\s*$/im.test(teks)) return { teks: teks.trim(), jumlah: null, jenis: 'aiken', gambar: [], catatan: [] };
    return susunSoal(teks.split(/\r\n?|\n/).map(t => ({ teks: t.replace(/\t/g, ' '), gambar: [] })));
  }
  throw new Error(/\.doc$/i.test(berkas.name) ? 'Word lama (.doc) tidak bisa dibaca. Buka di Word, lalu Simpan Sebagai .docx.' : 'Pakai berkas Word (.docx) atau teks (.txt).');
}

if (typeof module !== 'undefined') module.exports = { susunSoal, grupBaku };
