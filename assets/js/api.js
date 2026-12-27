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
  s.append(buat('use', { href: 'assets/img/ikon.svg?v=12#' + nama }));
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
/** Nilai tiap bagian. kkm dan tercapai = null kalau server versi lama belum mengirim KKM. */
function bagianNilai(h) {
  return ['TWK', 'TIU', 'TKP'].map(nama => {
    const k = nama.toLowerCase(), skor = h['skor_' + k], kkm = h['kkm_' + k] ?? null;
    return { nama, skor, kkm, tercapai: kkm === null ? null : skor >= kkm };
  });
}
/** Tabel nilai, KKM, dan tercapai atau belum, untuk layar hasil dan pembahasan. */
function tabelNilai(h) {
  const bagian = bagianNilai(h), adaKkm = bagian.every(b => b.kkm !== null);
  const kepala = ['Bagian', 'Nilai', ...(adaKkm ? ['KKM', 'Keterangan'] : [])];
  return el('div', {}, el('table', { class: 'table hasil-skor' }, el('caption', { class: 'visually-hidden' }, 'Nilai per bagian'),
    el('thead', {}, el('tr', {}, ...kepala.map(k => el('th', { scope: 'col' }, k)))),
    el('tbody', {}, ...bagian.map(b => el('tr', {}, el('th', { scope: 'row' }, b.nama), el('td', {}, b.skor),
      adaKkm && el('td', {}, b.kkm), adaKkm && el('td', { class: b.tercapai ? 'lulus' : 'gagal' }, b.tercapai ? 'Tercapai' : 'Belum tercapai'))),
      el('tr', { class: 'total' }, el('th', { scope: 'row' }, 'Total'), el('td', {}, h.total_skor), adaKkm && el('td', { colspan: 2 })))),
    adaKkm && el('p', { class: 'ket-kkm' }, 'Nilai ambang batas (KKM) adalah nilai minimal setiap bagian. Anda lulus jika KKM ketiga bagian tercapai.'));
}
const rupiah = n => 'Rp' + Number(n).toLocaleString('id-ID');
const tanggal = s => new Date(s).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
// Token ditaruh setelah tanda # supaya tidak ikut terkirim ke server web atau header Referer.
const bukaUjian = token => { location.href = 'ujian#' + token; };
