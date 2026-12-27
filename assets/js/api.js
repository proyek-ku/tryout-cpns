// Satu pintu ke backend Apps Script dan ke penyimpanan browser.

// Alamat lama berakhiran .html dirapikan. Bagian setelah tanda pagar ikut dibawa karena berisi token ujian.
if (location.pathname.endsWith('.html')) {
  history.replaceState(history.state, '', location.pathname.replace(/(index)?\.html$/, '') + location.search + location.hash);
}

const API = {
  // Content-Type text/plain supaya browser tidak mengirim preflight, yang tidak bisa dijawab Apps Script.
  async panggil(action, data = {}) {
    let hasil;
    try {
      const res = await fetch(window.KONFIG.API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ ...data, action })
      });
      hasil = await res.json();
    } catch {
      throw Object.assign(new Error('Server tidak dapat dihubungi. Silakan periksa koneksi internet Anda, lalu coba lagi.'), { kode: 'JARINGAN' });
    }
    if (!hasil.ok) throw Object.assign(new Error(hasil.error.pesan), { kode: hasil.error.kode });
    return hasil.data;
  }
};

const Simpan = {
  baca(kunci, bawaan = null) {
    try { return JSON.parse(localStorage.getItem('tryout.' + kunci)) ?? bawaan; } catch { return bawaan; }
  },
  tulis(kunci, nilai) {
    try { localStorage.setItem('tryout.' + kunci, JSON.stringify(nilai)); } catch { /* mode privat */ }
  },
  hapus(kunci) {
    try { localStorage.removeItem('tryout.' + kunci); } catch { /* mode privat */ }
  }
};

/** Membuat elemen. Isi teks selalu lewat textContent, jadi HTML dari data tidak pernah dijalankan. */
function el(tag, atribut = {}, ...isi) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(atribut)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...isi.filter(x => x != null && x !== false));
  return e;
}
/** Ikon dari ikon.svg. Hanya hiasan, jadi artinya harus tetap tertulis di sebelahnya. */
function ikon(nama) {
  const buat = (tag, atribut) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(atribut)) e.setAttribute(k, v);
    return e;
  };
  const s = buat('svg', { class: 'ikon', 'aria-hidden': 'true' });
  s.append(buat('use', { href: 'assets/img/ikon.svg?v=23#' + nama }));
  return s;
}
const GAMBAR_SAH = /^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/i;
/**
 * Gambar soal dengan tombol perbesar. sumber: alamat gambar, atau fungsi yang mengembalikan Promise berisi
 * data URL (gambar Drive yang diambil lewat server). Kalau gagal, muncul tombol muat ulang.
 */
function gambarSoal(sumber, alt) {
  const kotak = el('div', { class: 'gambar-soal' });
  const tampil = src => {
    kotak.classList.remove('besar');
    const img = el('img', { src, alt });
    const tombol = el('button', { type: 'button', class: 'btn btn-garis', onclick: () => { tombol.textContent = kotak.classList.toggle('besar') ? 'Perkecil gambar' : 'Perbesar gambar'; } }, 'Perbesar gambar');
    img.onerror = gagal;
    kotak.replaceChildren(el('div', { class: 'gambar-bingkai' }, img), tombol);
  };
  const gagal = () => kotak.replaceChildren(el('p', { class: 'salah mt-0 mb-2' }, 'Gambar soal belum dapat dimuat.'), el('button', { type: 'button', class: 'btn btn-garis', onclick: muat }, 'Muat ulang gambar'));
  const muat = () => {
    if (typeof sumber === 'string') return tampil(sumber);
    kotak.replaceChildren(el('p', { class: 'kosong pt-0' }, 'Memuat gambar...'));
    sumber().then(tampil, gagal);
  };
  muat();
  return kotak;
}
/** Nilai tiap bagian. kkm dan tercapai = null kalau server versi lama belum mengirim Passing Grade. */
function bagianNilai(h, soal) {
  // Latihan khusus bisa hanya berisi satu bagian. Bagian tanpa soal tidak ditampilkan.
  return ['TWK', 'TIU', 'TKP'].filter(n => !soal || soal[n] || h['skor_' + n.toLowerCase()] || h['kkm_' + n.toLowerCase()]).map(nama => {
    const k = nama.toLowerCase(), skor = h['skor_' + k], kkm = h['kkm_' + k] ?? null;
    return { nama, skor, kkm, tercapai: kkm === null ? null : skor >= kkm };
  });
}
/** Nilai tertinggi tiap bagian dari jumlah soalnya, atau null kalau jumlahnya tidak diketahui. */
const nilaiMaks = (soal, nama) => soal && soal[nama] ? soal[nama] * 5 : null;
/** "Kurang 15 poin, setara 3 jawaban benar". TKP tidak punya jawaban benar, jadi cukup poinnya. */
function kurangBerapa(b) {
  const kurang = b.kkm - b.skor;
  return `Kurang ${kurang} poin` + (b.nama === 'TKP' ? '.' : `, setara ${Math.ceil(kurang / 5)} jawaban benar.`);
}
/**
 * Batang nilai TWK, TIU, dan TKP dengan garis Passing Grade. soal = { TWK, TIU, TKP } jumlah soal, boleh null.
 * ringkas = tiga kolom untuk daftar riwayat.
 */
function grafikNilai(h, soal, ringkas = false) {
  return el('ul', { class: 'grafik' + (ringkas ? ' ringkas' : '') }, ...bagianNilai(h, soal).map(b => {
    const maks = nilaiMaks(soal, b.nama), skala = Math.max(maks || 1.25 * Math.max(b.skor, b.kkm || 0), b.skor, b.kkm || 0, 1);
    const persen = n => (100 * n / skala).toFixed(1) + '%', warna = b.tercapai === null ? '' : b.tercapai ? 'lulus' : 'gagal';
    const ket = b.tercapai === null ? '' : b.tercapai ? 'Tercapai' : 'Belum tercapai';
    return el('li', {},
      el('p', { class: 'grafik-judul' }, el('strong', {}, b.nama), el('span', { class: 'grafik-skor' }, el('strong', {}, b.skor), maks && !ringkas && ` dari ${maks}`), !ringkas && ket && el('span', { class: warna }, ket)),
      el('div', { class: 'grafik-batang ' + warna, 'aria-hidden': 'true', style: `--isi:${persen(b.skor)};--kkm:${persen(b.kkm || 0)}` }, b.kkm !== null && el('i')),
      b.kkm !== null && el('p', { class: 'grafik-kkm' }, 'Passing Grade ' + b.kkm, ringkas ? el('span', { class: warna }, b.tercapai ? ' ✓' : ' ✗', el('span', { class: 'visually-hidden' }, ' ' + ket)) : !b.tercapai && '. ' + kurangBerapa(b)));
  }));
}
const KET_KKM = 'Passing Grade adalah nilai ambang batas, yaitu nilai minimal setiap bagian. Anda lulus jika Passing Grade setiap bagian tercapai.';
/** Hasil lengkap: status, total, lalu batang tiap bagian. Dipakai layar hasil dan pembahasan. */
function kartuHasil(h, soal) {
  const lulus = h.status_lulus === 'Lulus', maks = soal && 5 * (soal.TWK + soal.TIU + soal.TKP);
  return el('div', { class: 'kartu-hasil ' + (lulus ? 'lulus' : 'gagal') },
    el('div', { class: 'kartu-hasil-atas' }, el('p', { id: 'statusLulus', class: 'status-lulus' }, h.status_lulus),
      el('p', { class: 'total-skor' }, el('span', {}, 'Total nilai'), el('strong', {}, h.total_skor), maks ? el('span', {}, 'dari ' + maks) : '')),
    grafikNilai(h, soal), bagianNilai(h).some(b => b.kkm !== null) && el('p', { class: 'ket-kkm' }, KET_KKM));
}
/** Memuat pustaka sekali saja, hanya saat dibutuhkan. Berkasnya di assets/pustaka, karena CDN tidak selalu bisa dibuka dari semua jaringan. */
const skripTermuat = {};
function muatSkrip(src) {
  return skripTermuat[src] ||= new Promise((ok, gagal) => {
    const s = el('script', { src });
    s.onload = ok;
    s.onerror = () => { delete skripTermuat[src]; s.remove(); gagal(new Error('Pustaka tidak dapat dimuat.')); };
    document.head.append(s);
  });
}
const rupiah = n => 'Rp' + Number(n).toLocaleString('id-ID');
const tanggal = s => new Date(s).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
// Token ditaruh setelah tanda # supaya tidak ikut terkirim ke server web atau header Referer.
const bukaUjian = token => { location.href = 'ujian#' + token; };
