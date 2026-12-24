// Satu pintu ke backend Apps Script dan ke penyimpanan browser.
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
      throw Object.assign(new Error('Server tidak bisa dihubungi. Periksa koneksi internet, lalu coba lagi.'), { kode: 'JARINGAN' });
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
/** QRIS bayar ikhlas: {gambar, unduh}. Dari Google Drive kalau diatur di config.js, selain itu dari panel admin. */
async function ambilQris() {
  const id = window.KONFIG.QRIS_DRIVE_ID;
  if (id) return { gambar: `https://lh3.googleusercontent.com/d/${id}=w1200`, unduh: `https://drive.google.com/uc?export=download&id=${id}` };
  const { gambar } = await API.panggil('qris');
  return { gambar, unduh: gambar };
}
const rupiah = n => 'Rp' + Number(n).toLocaleString('id-ID');
const tanggal = s => new Date(s).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
// Token ditaruh setelah tanda # supaya tidak ikut terkirim ke server web atau header Referer.
const bukaUjian = token => { location.href = 'ujian.html#' + token; };
