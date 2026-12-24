// Boleh publik. Server Key dan Signature Secret Key TIDAK boleh ditaruh di sini.
window.KONFIG = {
  UJIAN_SIAP: true, // false = tombol beli terkunci
  API_URL: 'https://script.google.com/macros/s/AKfycbxZYU3RThcjAHkwYWjw_k_xBeBGbaI_wtyc7vvjxMp3Ta6WKxz8MuVtz8vAypZL8C3s/exec',
  // Gambar QRIS bayar ikhlas di Google Drive. File ini harus dibagikan "Siapa saja yang memiliki link". Kosong = pakai yang diunggah di panel admin.
  QRIS_DRIVE_ID: '1QkUQvC0JaDb-BYbTEGVPahNhrtVxNleP',
  MIDTRANS_CLIENT_KEY: 'Mid-client-tGmwtwb9S76V5FDU',
  SNAP_JS: 'https://app.sandbox.midtrans.com/snap/snap.js' // production: https://app.midtrans.com/snap/snap.js
};
