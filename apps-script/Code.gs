/**
 * SISTEM TRYOUT CPNS (SKD) - Backend Google Apps Script
 *
 * Script Properties yang WAJIB diisi (Project Settings > Script Properties):
 *   MIDTRANS_SERVER_KEY     Server Key dari dashboard Midtrans
 *   MIDTRANS_SIGNATURE_KEY  Signature Secret Key (Access Keys), untuk memeriksa webhook
 *   MIDTRANS_IS_PRODUCTION  "false" = Sandbox, "true" = Production
 *   ADMIN_USERNAME          username panel admin
 *   ADMIN_PASSWORD          password panel admin (minimal 10 karakter)
 *
 * TOKEN_SECRET dan PASSWORD_PEPPER dibuat otomatis oleh setupDatabase().
 * Jangan diganti setelah ada member: semua password member jadi tidak berlaku.
 */

// ID spreadsheet database. Bukan rahasia, selama spreadsheet-nya tidak dibagikan.
var SPREADSHEET_ID = '1VnrY18grmtA0CCFuP9jR-u_bc5m_qJyA558thHDWnI4';

// Gambar QRIS awal di Google Drive. File-nya harus dibagikan "Siapa saja yang memiliki link".
var QRIS_AWAL_ID = '1QkUQvC0JaDb-BYbTEGVPahNhrtVxNleP';

var KONFIG = {
  ZONA: 'Asia/Jakarta',
  TOLERANSI_KIRIM_MENIT: 15,   // jawaban masih diterima sekian menit setelah waktu habis
  UMUR_TOKEN_MEMBER_JAM: 24 * 7,
  UMUR_TOKEN_ADMIN_JAM: 8,
  UMUR_LINK_RESET_JAM: 24,
  ITERASI_HASH: 300,
  MAKS_GAGAL_LOGIN: 5,
  BLOKIR_LOGIN_DETIK: 900,
  MAKS_IMPORT: 500,
  MAKS_QRIS: 700000,           // panjang data URL, kira-kira gambar 500 KB
  MAKS_GAGAL_PROMO: 10,        // tebakan kode promo yang salah per akun, per 15 menit
  MIN_BAYAR: 1000,             // sisa bayar setelah promo; Midtrans menolak nominal 0
  KABAR_MAKS_HARI: 3,          // pesanan yang lebih lama dari ini tidak disetujui otomatis dari kabar HP
  HAPUS_TAK_DIBAYAR_HARI: 7,   // pesanan tak dibayar disembunyikan setelah 24 jam, barisnya dihapus setelah sekian hari
  KABAR_DISIMPAN: 300,         // baris terbaru yang disimpan di tab Kabar
  MAKS_GAMBAR: 1400000,        // panjang data URL gambar soal, kira-kira berkas 1 MB
  KODE_UNIK_MAKS: 499,         // selisih rupiah yang membedakan satu pembayaran QRIS dari yang lain
  QRIS_BEBAS_BIAYA: 100000     // QRIS sampai nominal ini bebas MDR (Bank Indonesia, sejak 1 Oktober 2026)
};

var SKEMA = {
  Users: ['user_id', 'nama', 'email', 'no_wa', 'password_hash', 'kuota_tryout', 'paket_aktif', 'created_at'],
  // Paket yang dihapus admin tetap ada sebagai baris berstatus "dihapus", supaya nama dan KKM-nya terbaca di data lama.
  Packages: ['package_id', 'nama_paket', 'tipe', 'harga', 'jumlah_kuota', 'durasi_menit', 'passing_twk', 'passing_tiu', 'passing_tkp', 'status', 'kocok'],
  // grup = topik soal untuk admin, misalnya "Nasionalisme". Tidak pernah dikirim ke peserta saat ujian.
  Questions: ['question_id', 'package_id', 'kategori', 'pertanyaan', 'gambar_url', 'opsi_a', 'opsi_b', 'opsi_c', 'opsi_d', 'opsi_e', 'poin_a', 'poin_b', 'poin_c', 'poin_d', 'poin_e', 'pembahasan', 'grup'],
  Transactions: ['order_id', 'tipe', 'user_id', 'nama', 'email', 'no_wa', 'package_id', 'amount', 'status', 'snap_token', 'access_token', 'created_at', 'kode_promo', 'potongan', 'metode', 'dikonfirmasi'],
  // kkm_* = nilai ambang batas saat ujian selesai, kosong di hasil lama. diubah = waktu terakhir diubah tangan oleh admin.
  Results: ['result_id', 'order_id', 'user_id', 'nama', 'package_id', 'skor_twk', 'skor_tiu', 'skor_tkp', 'total_skor', 'status_lulus', 'jawaban_json', 'waktu_selesai', 'kkm_twk', 'kkm_tiu', 'kkm_tkp', 'diubah'],
  // kocok = isi kolom kocok paketnya saat ujian dimulai, supaya urutan tidak berubah di tengah ujian.
  // Tambahan di luar spesifikasi: mencatat jam mulai di server supaya timer tidak bisa di-reset dari browser.
  Sessions: ['access_token', 'order_id', 'user_id', 'nama', 'package_id', 'waktu_mulai', 'waktu_batas', 'status', 'kocok'],
  // metode_bayar qris/midtrans untuk paket member. qris dan qris_paket menyimpan jumlah pecahan gambarnya.
  // qris_paket_teks = isi kode QR dari gambar qris_paket, dipakai membuat QRIS bernominal. Kosong = gambarnya saja.
  Settings: ['kunci', 'nilai'],
  // Notifikasi uang masuk yang diteruskan HP pemilik. hasil: lunas, sudah, ragu, atau tak_cocok.
  Kabar: ['waktu', 'teks', 'nominal', 'hasil', 'order_id'],
  // Member yang meminta reset kata sandi, paling banyak satu baris per akun. dikirim = waktu admin membuat linknya.
  Reset: ['user_id', 'created_at', 'dikirim'],
  // jenis persen/rupiah. package_id kosong = semua paket kuota. maks_pakai 0 = tanpa batas. berlaku_sampai yyyy-MM-dd atau kosong.
  Promos: ['kode', 'jenis', 'besar', 'package_id', 'maks_pakai', 'berlaku_sampai', 'status', 'created_at']
};

/**
 * Tipe paket:
 *   guest   kuis gratis, berisi soal, tanpa login, harga 0
 *   ujian   ujian khusus member, berisi soal, harga 0, dibuka dengan 1 kuota
 *   member  paket kuota yang dijual lewat Midtrans, tidak berisi soal
 */
var TIPE = ['guest', 'ujian', 'member'];
var KATEGORI = ['TWK', 'TIU', 'TKP'];
var HURUF = ['a', 'b', 'c', 'd', 'e'];
var KOCOK = ['TWK', 'TIU', 'TKP', 'OPSI']; // yang boleh dikocok di satu paket: soal tiap bagian dan pilihan jawaban

// ============================================================================
// SETUP - jalankan sekali dari editor
// ============================================================================

function setupDatabase() {
  var ss = bukaDatabase_();
  ss.setSpreadsheetTimeZone(KONFIG.ZONA);
  Object.keys(SKEMA).forEach(function (nama) {
    var sheet = ss.getSheetByName(nama) || ss.insertSheet(nama);
    var kolom = SKEMA[nama];
    if (sheet.getLastRow() > 0) {
      var ada = sheet.getRange(1, 1, 1, kolom.length).getValues()[0].map(String);
      var n = ada.indexOf('') < 0 ? ada.length : ada.indexOf('');
      if (!n || ada.slice(0, n).join('|') !== kolom.slice(0, n).join('|') || ada.slice(n).some(Boolean)) {
        throw new Error('Header tab "' + nama + '" tidak sesuai. Perbaiki manual, data tidak saya timpa.');
      }
      // Kolom baru di akhir skema ditambahkan ke tab lama.
      if (n < kolom.length) sheet.getRange(1, n + 1, 1, kolom.length - n).setValues([kolom.slice(n)]).setFontWeight('bold');
      return;
    }
    sheet.getRange(1, 1, 1, kolom.length).setValues([kolom]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  });
  var props = PropertiesService.getScriptProperties();
  ['TOKEN_SECRET', 'PASSWORD_PEPPER'].forEach(function (k) {
    if (!props.getProperty(k)) props.setProperty(k, acak_(64));
  });
  var kurang = ['MIDTRANS_SERVER_KEY', 'MIDTRANS_SIGNATURE_KEY', 'ADMIN_USERNAME', 'ADMIN_PASSWORD'].filter(function (k) {
    return !props.getProperty(k);
  });
  console.log('Database siap.' + (kurang.length ? ' Script Properties yang belum diisi: ' + kurang.join(', ') : ''));
}

/** Opsional: isi 5 paket contoh, tanpa soal. Hanya jalan kalau tab Packages masih kosong. */
function isiPaketContoh() {
  denganKunci_(function () {
    if (tabel_('Packages').semua().length) throw new Error('Tab Packages sudah berisi data.');
    tabel_('Packages').tambah([
      ['KUIS-01', 'Kuis Gratis SKD', 'guest', 0, 1],
      ['UJIAN-01', 'Tryout SKD Member 1', 'ujian', 0, 1],
      ['MEMBER-1X', 'Sekali Ujian', 'member', 15000, 1],
      ['MEMBER-5X', 'Paket 5x Tryout', 'member', 60000, 5],
      ['MEMBER-10X', 'Paket 10x Tryout', 'member', 100000, 10]
    ].map(function (p) {
      return { package_id: p[0], nama_paket: p[1], tipe: p[2], harga: p[3], jumlah_kuota: p[4], durasi_menit: 100, passing_twk: 65, passing_tiu: 80, passing_tkp: 166, status: 'aktif' };
    }));
  });
}

// ============================================================================
// ROUTER
// Frontend mengirim POST dengan Content-Type text/plain berisi JSON {action, ...}
// supaya browser tidak mengirim preflight OPTIONS (GAS tidak bisa menjawabnya).
// ============================================================================

var AKSI_PUBLIK = {
  daftarPaket: daftarPaket_,
  qris: qris_,
  registrasi: registrasi_,
  login: login_,
  adminLogin: adminLogin_,
  ajukanReset: ajukanReset_,
  kontakAdmin: function () { return kontak_(); },
  resetSandi: resetSandi_,
  checkoutGuest: checkoutGuest_,
  cekPembayaran: cekPembayaran_,
  muatUjian: muatUjian_,
  gambarSoal: gambarSoal_,
  selesaiUjian: selesaiUjian_
};

var AKSI_MEMBER = {
  profil: profil_,
  simpanProfil: simpanProfil_,
  gantiSandi: gantiSandi_,
  hapusAkun: hapusAkun_,
  checkoutMember: checkoutMember_,
  qrisPaket: qrisPaket_,
  konfirmasiQris: konfirmasiQris_,
  mulaiUjianMember: mulaiUjianMember_,
  riwayat: riwayat_,
  riwayatBeli: riwayatBeli_,
  batalPesanan: batalPesanan_,
  pembahasan: pembahasan_,
  gambarPembahasan: gambarPembahasan_,
  cekPromo: cekPromo_
};

var AKSI_ADMIN = {
  adminPaket: adminPaket_,
  adminSimpanPaket: adminSimpanPaket_,
  adminHapusPaket: adminHapusPaket_,
  adminTransaksi: adminTransaksi_,
  adminSinkronTransaksi: adminSinkronTransaksi_,
  adminPesananManual: adminPesananManual_,
  adminUbahTransaksi: adminUbahTransaksi_,
  adminHapusTransaksi: adminHapusTransaksi_,
  adminHasil: adminHasil_,
  adminUbahHasil: adminUbahHasil_,
  adminHapusHasil: adminHapusHasil_,
  adminHitungUlang: adminHitungUlang_,
  adminMember: adminMember_,
  adminSimpanMember: adminSimpanMember_,
  adminSandiMember: adminSandiMember_,
  adminHapusMember: adminHapusMember_,
  adminReset: adminReset_,
  adminLinkReset: adminLinkReset_,
  adminAbaikanReset: adminAbaikanReset_,
  adminSoal: adminSoal_,
  adminImportSoal: adminImportSoal_,
  adminUbahSoal: adminUbahSoal_,
  adminHapusSoal: adminHapusSoal_,
  adminGrupSoal: adminGrupSoal_,
  adminSalinSoal: adminSalinSoal_,
  adminGambarSoal: function (b) {
    var q = tabel_('Questions').cari('question_id', b.question_id);
    if (!q) gagal_('SOAL', 'Soal tidak ditemukan.');
    return unduhGambar_(q.gambar_url);
  },
  adminSimpanQris: adminSimpanQris_,
  adminHapusQris: adminHapusQris_,
  adminBayar: adminBayar_,
  adminSimpanBayar: adminSimpanBayar_,
  adminPutuskanQris: adminPutuskanQris_,
  adminProfil: function () { return { username: wajibProp_('ADMIN_USERNAME') }; },
  adminSimpanProfil: adminSimpanProfil_,
  adminKontak: kontak_,
  adminSimpanKontak: adminSimpanKontak_,
  adminKabar: adminKabar_,
  adminKunciHp: adminKunciHp_,
  adminPromo: adminPromo_,
  adminSimpanPromo: adminSimpanPromo_,
  adminHapusPromo: adminHapusPromo_,
  adminHapusTamu: adminHapusTamu_,
  adminHapusUjian: adminHapusUjian_
};

function doGet(e) {
  var aksi = (e && e.parameter && e.parameter.action) || 'ping';
  return balas_(function () {
    if (aksi === 'daftarPaket') return daftarPaket_();
    return { layanan: 'Tryout CPNS', waktu: iso_(new Date()) };
  });
}

function doPost(e) {
  var body, mentah = String((e && e.postData && e.postData.contents) || '');
  try {
    body = JSON.parse(mentah);
  } catch (err) {
    body = null;
  }
  if (body && body.signature_key && body.order_id && !body.action) return webhookMidtrans_(body);
  if ((!body || !body.action) && /KABAR-HP/i.test(mentah)) return kabarHp_(mentah);
  if (!body) kabarGagal_(mentah.trim() ? 'format' : 'kosong');

  return balas_(function () {
    if (!body || typeof body !== 'object') gagal_('FORMAT', 'Permintaan tidak valid.');
    var aksi = String(body.action || '');
    if (punya_(AKSI_PUBLIK, aksi)) return AKSI_PUBLIK[aksi](body);
    if (punya_(AKSI_MEMBER, aksi)) return AKSI_MEMBER[aksi](body, bacaToken_(body.token, 'member'));
    if (punya_(AKSI_ADMIN, aksi)) {
      if (bacaToken_(body.token, 'admin') !== subAdmin_()) gagal_('LOGIN', 'Sesi berakhir. Silakan login lagi.');
      return AKSI_ADMIN[aksi](body);
    }
    gagal_('AKSI', 'Aksi tidak dikenal.');
  });
}

function balas_(fn) {
  var hasil;
  try {
    hasil = { ok: true, data: fn() };
  } catch (err) {
    if (err && err.kode) {
      hasil = { ok: false, error: { kode: err.kode, pesan: err.message } };
    } else {
      console.error(err && err.stack ? err.stack : err);
      hasil = { ok: false, error: { kode: 'SERVER', pesan: 'Terjadi gangguan di server. Coba lagi sebentar.' } };
    }
  }
  return ContentService.createTextOutput(JSON.stringify(hasil)).setMimeType(ContentService.MimeType.JSON);
}

// ============================================================================
// MIDTRANS
// ============================================================================

/**
 * Balasan memakai HtmlService, bukan ContentService: ContentService membalas
 * lewat redirect 302, dan Midtrans menganggap 302 sebagai notifikasi gagal.
 */
function webhookMidtrans_(notif) {
  var pesan;
  if (!tandaTanganSah_(notif)) {
    console.warn('Webhook ditolak, signature salah. order_id=' + notif.order_id);
    pesan = 'signature tidak valid';
  } else {
    pesan = terapkanStatus_(notif) || 'order tidak dikenal, diabaikan';
  }
  return HtmlService.createHtmlOutput(pesan);
}

function tandaTanganSah_(n) {
  var mentah = String(n.order_id) + String(n.status_code) + String(n.gross_amount) + wajibProp_('MIDTRANS_SIGNATURE_KEY');
  var hitung = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_512, mentah, Utilities.Charset.UTF_8));
  return samaAman_(hitung, String(n.signature_key).toLowerCase());
}

/**
 * Menerapkan status Midtrans ke Transactions. Aman dipanggil berulang: kuota dan
 * access_token hanya diberikan sekali, saat status berubah menjadi paid.
 * @return {string|null} status akhir, null kalau order tidak ada
 */
function terapkanStatus_(n) {
  var lunas = String(n.status_code) === '200' &&
    (n.transaction_status === 'settlement' || n.transaction_status === 'capture') &&
    (!n.fraud_status || n.fraud_status === 'accept');
  // "deny" tetap pending: pembeli masih bisa mencoba metode bayar lain di Snap.
  var mati = n.transaction_status === 'expire' || n.transaction_status === 'cancel';

  return denganKunci_(function () {
    var trx = tabel_('Transactions');
    var t = trx.cari('order_id', n.order_id);
    if (!t) return null;
    if (t.status === 'paid') return 'paid';
    if (t.metode) return t.status; // qris dan manual hanya diputuskan admin, tidak pernah lewat Midtrans
    if (Number(n.gross_amount) !== Number(t.amount)) {
      console.error('Nominal tidak cocok untuk ' + t.order_id + ': ' + n.gross_amount + ' vs ' + t.amount);
      return t.status;
    }
    if (lunas) {
      if (t.tipe === 'member') {
        lunasiMember_(t);
      } else { // kuis tamu berbayar dari sebelum kuis tamu digratiskan
        trx.ubah(t, { status: 'paid', access_token: acak_(48) });
      }
      return 'paid';
    }
    if (mati && t.status !== 'expire') {
      trx.ubah(t, { status: 'expire' });
      return 'expire';
    }
    return t.status;
  });
}

/** Harus dipanggil di dalam denganKunci_, dan hanya untuk transaksi yang belum paid. */
function lunasiMember_(t) {
  var users = tabel_('Users');
  var u = users.cari('user_id', t.user_id);
  var p = tabel_('Packages').cari('package_id', t.package_id);
  if (!u || !p) {
    console.error('User/paket hilang untuk order lunas ' + t.order_id);
    gagal_('TRANSAKSI', 'Member atau paket untuk pesanan ini sudah dihapus, jadi kuotanya tidak bisa ditambahkan.');
  }
  users.ubah(u, { kuota_tryout: angka_(u.kuota_tryout) + angka_(p.jumlah_kuota), paket_aktif: p.nama_paket });
  tabel_('Transactions').ubah(t, { status: 'paid' });
}

function midtrans_(metode, jalur, payload) {
  var produksi = String(prop_('MIDTRANS_IS_PRODUCTION')).toLowerCase() === 'true';
  var host = (jalur.indexOf('/snap/') === 0 ? 'https://app.' : 'https://api.') + (produksi ? '' : 'sandbox.') + 'midtrans.com';
  var opsi = {
    method: metode,
    contentType: 'application/json',
    headers: { Accept: 'application/json', Authorization: 'Basic ' + Utilities.base64Encode(wajibProp_('MIDTRANS_SERVER_KEY') + ':') },
    muteHttpExceptions: true
  };
  if (payload) opsi.payload = JSON.stringify(payload);
  var res = UrlFetchApp.fetch(host + jalur, opsi);
  var isi = {};
  try { isi = JSON.parse(res.getContentText()); } catch (err) { /* dibiarkan kosong */ }
  return { http: res.getResponseCode(), isi: isi };
}

/** Bertanya langsung ke Midtrans, untuk berjaga kalau webhook telat atau hilang. */
function sinkronkan_(orderId) {
  var r = midtrans_('get', '/v2/' + encodeURIComponent(orderId) + '/status');
  if (r.http !== 200 || r.isi.order_id !== orderId) return; // 404 = metode bayar belum dipilih
  terapkanStatus_(r.isi);
}

function nomorOrder_() { return 'TRX-' + Utilities.formatDate(new Date(), KONFIG.ZONA, 'yyMMddHHmmss') + '-' + acak_(8); }

function buatTransaksi_(paket, pembeli, kodePromo) {
  var harga = angka_(paket.harga);
  if (harga <= 0 || harga % 1 !== 0) gagal_('HARGA', 'Harga paket belum diatur dengan benar.');
  var orderId = nomorOrder_(), promo = null, potongan = 0;

  denganKunci_(function () {
    // Promo diperiksa di dalam kunci, supaya jatah terakhir tidak terpakai dua orang sekaligus.
    if (String(kodePromo || '').trim()) {
      promo = cariPromo_(kodePromo, pembeli.user_id);
      potongan = potongan_(promo, paket);
      if (!potongan) gagal_('PROMO', 'Kode promo ini tidak berlaku untuk ' + paket.nama_paket + '.');
    }
    tabel_('Transactions').tambah([{
      order_id: orderId, tipe: paket.tipe, user_id: pembeli.user_id || '', nama: pembeli.nama, email: pembeli.email,
      no_wa: pembeli.no_wa, package_id: paket.package_id, amount: harga - potongan, status: 'pending',
      snap_token: '', access_token: '', created_at: iso_(new Date()), kode_promo: promo ? promo.kode : '', potongan: potongan
    }]);
  });
  harga -= potongan;

  var pelanggan = { first_name: pembeli.nama };
  if (pembeli.email) pelanggan.email = pembeli.email;
  if (pembeli.no_wa) pelanggan.phone = pembeli.no_wa;
  var r = midtrans_('post', '/snap/v1/transactions', {
    transaction_details: { order_id: orderId, gross_amount: harga },
    item_details: [{ id: paket.package_id, price: harga, quantity: 1, name: (paket.nama_paket + (promo ? ' promo ' + promo.kode : '')).slice(0, 50) }],
    customer_details: pelanggan,
    expiry: { unit: 'hours', duration: 24 }
  });

  var token = r.isi.token;
  denganKunci_(function () {
    var trx = tabel_('Transactions');
    trx.ubah(trx.cari('order_id', orderId), token ? { snap_token: token } : { status: 'expire' });
  });
  if (!token) {
    console.error('Snap gagal HTTP ' + r.http + ': ' + JSON.stringify(r.isi));
    gagal_('MIDTRANS', 'Pembayaran belum bisa dibuat. Coba lagi sebentar.');
  }
  return { order_id: orderId, snap_token: token, amount: harga };
}

// ============================================================================
// PAKET & CHECKOUT
// ============================================================================

function daftarPaket_() {
  var jumlah = jumlahSoal_();
  return tabel_('Packages').semua().filter(aktif_).map(function (p) {
    var o = bersih_(p);
    delete o.status;
    o.soal = jumlah[p.package_id] || { TWK: 0, TIU: 0, TKP: 0 };
    o.jumlah_soal = o.soal.TWK + o.soal.TIU + o.soal.TKP;
    return o;
  });
}

function ambilPaket_(id, tipe) {
  var p = tabel_('Packages').cari('package_id', id);
  if (!p || !aktif_(p) || (tipe && p.tipe !== tipe)) gagal_('PAKET', 'Paket tidak ditemukan atau sudah tidak aktif.');
  return p;
}

function checkoutGuest_(b) {
  var pembeli = { nama: teks_(b.nama, 'Nama', 2, 100), email: email_(b.email, false), no_wa: wa_(b.no_wa) };
  if (!pembeli.email && !pembeli.no_wa) gagal_('INPUT', 'Isi email atau nomor WhatsApp.');
  var paket = ambilPaket_(b.package_id, 'guest');
  // Kuis lama yang masih berharga (atau harganya kosong) ditolak sampai admin menyimpannya dengan harga 0.
  if (paket.harga !== '0') gagal_('HARGA', 'Kuis ini belum dibuka untuk umum.');
  if (!soalPaket_(paket.package_id).length) gagal_('SOAL', 'Soal untuk kuis ini belum tersedia.');
  // Tidak ada tagihan, jadi langsung lunas tanpa Midtrans.
  var token = acak_(48);
  denganKunci_(function () {
    tabel_('Transactions').tambah([{
      order_id: nomorOrder_(), tipe: paket.tipe, user_id: '', nama: pembeli.nama, email: pembeli.email,
      no_wa: pembeli.no_wa, package_id: paket.package_id, amount: 0, status: 'paid',
      snap_token: '', access_token: token, created_at: iso_(new Date())
    }]);
  });
  return { access_token: token };
}

function checkoutMember_(b, userId) {
  var paket = ambilPaket_(b.package_id, 'member'), pembeli = ambilUser_(userId), s = setelan_();
  return s.metode_bayar === 'qris' ? buatPesananQris_(paket, pembeli, b.kode_promo, s) : buatTransaksi_(paket, pembeli, b.kode_promo);
}

// ============================================================================
// BAYAR PAKET LEWAT QRIS PEMILIK
// QRIS statis tidak memberi kabar ke server. Tiap pesanan punya nominal unik, dan kuota baru bertambah setelah
// admin menyetujuinya (adminPutuskanQris) atau HP pemilik meneruskan notifikasi uang masuknya (kabarHp_).
// ============================================================================

function buatPesananQris_(paket, pembeli, kodePromo, setelan) {
  var harga = angka_(paket.harga);
  if (harga <= 0 || harga % 1 !== 0) gagal_('HARGA', 'Harga paket belum diatur dengan benar.');
  if (!angka_(setelan.qris_paket)) gagal_('QRIS', 'Pembayaran belum dibuka. Silakan coba lagi nanti.');

  return denganKunci_(function () {
    var promo = null, potongan = 0;
    if (String(kodePromo || '').trim()) {
      promo = cariPromo_(kodePromo, pembeli.user_id);
      potongan = potongan_(promo, paket);
      if (!potongan) gagal_('PROMO', 'Kode promo ini tidak berlaku untuk ' + paket.nama_paket + '.');
    }
    var dasar = harga - potongan, kode = promo ? promo.kode : '', trx = tabel_('Transactions');
    var qris = trx.semua().filter(function (t) { return t.metode === 'qris'; });

    // Menekan "Beli" berulang memakai pesanan yang sama, supaya nominalnya tidak berganti-ganti.
    var t = qris.filter(function (x) {
      return x.user_id === pembeli.user_id && x.package_id === paket.package_id && x.kode_promo === kode && x.status === 'pending' &&
        Math.abs(angka_(x.amount) - dasar) <= KONFIG.KODE_UNIK_MAKS && (x.dikonfirmasi || masihBaru_(x, 1));
    })[0];
    if (!t) {
      t = {
        order_id: nomorOrder_(), tipe: paket.tipe, user_id: pembeli.user_id, nama: pembeli.nama, email: pembeli.email,
        no_wa: pembeli.no_wa, package_id: paket.package_id, amount: nominalUnik_(dasar, qris), status: 'pending',
        snap_token: 'qris-' + acak_(48), access_token: '', created_at: iso_(new Date()), kode_promo: kode, potongan: potongan,
        metode: 'qris', dikonfirmasi: ''
      };
      trx.tambah([t]);
    }
    return { metode: 'qris', order_id: t.order_id, snap_token: t.snap_token, harga: dasar, amount: angka_(t.amount), dikonfirmasi: Boolean(t.dikonfirmasi),
      kode_promo: t.kode_promo, potongan: angka_(t.potongan) };
  });
}

function masihBaru_(t, hari) { return Date.parse(t.created_at) > Date.now() - hari * 86400000; }

/** Nominal yang belum dipakai pesanan QRIS lain yang masih menunggu atau dibuat 7 hari terakhir. */
function nominalUnik_(dasar, qris) {
  var terpakai = {}, bebas = [];
  qris.forEach(function (t) { if (t.status === 'pending' || masihBaru_(t, 7)) terpakai[angka_(t.amount)] = true; });
  for (var k = 1; k <= KONFIG.KODE_UNIK_MAKS; k++) {
    // Kode unik ditambahkan, kecuali kalau membuat nominal melewati batas bebas biaya QRIS.
    var n = dasar <= KONFIG.QRIS_BEBAS_BIAYA && dasar + k > KONFIG.QRIS_BEBAS_BIAYA ? dasar - k : dasar + k;
    if (n > 0 && !terpakai[n]) bebas.push(n);
  }
  if (!bebas.length) gagal_('SIBUK', 'Pesanan sedang penuh. Silakan coba lagi nanti.');
  return bebas[Math.floor(Math.random() * bebas.length)];
}

/** Gambar QRIS pemilik, ditambah isi QR yang sudah memuat nominal pesanan ini. teks kosong = pembeli mengetik nominalnya sendiri. */
function qrisPaket_(b, userId) {
  var s = setelan_(), t = b.order_id ? tabel_('Transactions').cari('order_id', b.order_id) : null;
  var milik = t && t.metode === 'qris' && t.user_id === userId;
  return {
    gambar: gambarSetelan_(s, 'qris_paket'),
    teks: milik && s.qris_paket_teks ? qrisBernominal_(s.qris_paket_teks, angka_(t.amount)) : '',
    merchant: s.qris_paket_teks ? qrisMerchant_(s.qris_paket_teks) : '',
    acc_otomatis: Boolean(prop_('KUNCI_HP') && s.kabar_terakhir)
  };
}

// Isi QRIS mengikuti EMV: deretan [2 digit nomor][2 digit panjang][isi], ditutup nomor 63 berisi CRC16.
// Nomor yang dipakai: 01 jenis (11 statis, 12 sekali pakai), 53 mata uang, 54 nominal, 58 negara, 59 nama merchant.

/** null kalau susunannya rusak. */
function bacaTlv_(teks) {
  var hasil = [], i = 0;
  while (i < teks.length) {
    var kepala = teks.substr(i, 4), n = Number(kepala.slice(2));
    if (!/^\d{4}$/.test(kepala) || i + 4 + n > teks.length) return null;
    hasil.push({ id: kepala.slice(0, 2), isi: teks.substr(i + 4, n) });
    i += 4 + n;
  }
  return hasil;
}

function crc16_(teks) {
  var crc = 0xFFFF;
  for (var i = 0; i < teks.length; i++) {
    crc ^= teks.charCodeAt(i) << 8;
    for (var k = 0; k < 8; k++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xFFFF;
  }
  return ('000' + crc.toString(16).toUpperCase()).slice(-4);
}

/** Hanya QRIS rupiah yang utuh dan belum bernominal. */
function qrisSah_(v) {
  var teks = String(v || ''), tlv = teks.length <= 1000 ? bacaTlv_(teks) : null;
  var ambil = function (id) { return (tlv.filter(function (x) { return x.id === id; })[0] || {}).isi; };
  if (!tlv || !tlv.length || tlv[0].id !== '00' || tlv[tlv.length - 1].id !== '63' || ambil('53') !== '360' || ambil('58') !== 'ID' ||
    crc16_(teks.slice(0, -4)) !== teks.slice(-4).toUpperCase()) gagal_('INPUT', 'Isi QR bukan QRIS yang sah.');
  if (ambil('54') !== undefined) gagal_('INPUT', 'QRIS ini sudah berisi nominal. Pakai QRIS usaha yang tanpa nominal.');
  return teks;
}

function qrisMerchant_(teks) {
  return (bacaTlv_(teks).filter(function (x) { return x.id === '59'; })[0] || { isi: '' }).isi;
}

/** Tujuan uangnya tidak disentuh. Yang berubah hanya jenis, nominal, dan CRC. */
function qrisBernominal_(teks, nominal) {
  var tulis = function (id, isi) { return id + ('0' + isi.length).slice(-2) + isi; };
  var hasil = bacaTlv_(teks).map(function (x) {
    if (['01', '54', '55', '56', '57', '63'].indexOf(x.id) >= 0) return '';
    if (x.id === '00') return tulis('00', x.isi) + tulis('01', '12');
    return tulis(x.id, x.isi) + (x.id === '53' ? tulis('54', String(nominal)) : '');
  }).join('') + '6304';
  return hasil + crc16_(hasil);
}

/** Pembeli menyatakan sudah membayar. Hanya menandai untuk diperiksa admin, tidak pernah membuka akses. */
function konfirmasiQris_(b, userId) {
  return denganKunci_(function () {
    var trx = tabel_('Transactions'), t = trx.cari('order_id', b.order_id);
    if (!t || t.metode !== 'qris' || t.user_id !== userId) gagal_('TRANSAKSI', 'Transaksi tidak ditemukan.');
    if (t.status !== 'paid' && !(t.status === 'pending' && t.dikonfirmasi)) trx.ubah(t, { status: 'pending', dikonfirmasi: iso_(new Date()) });
    return { status: t.status };
  });
}

function adminPutuskanQris_(b) {
  return denganKunci_(function () {
    var trx = tabel_('Transactions'), t = trx.cari('order_id', b.order_id);
    if (!t || t.metode !== 'qris' || t.tipe !== 'member') gagal_('TRANSAKSI', 'Pesanan QRIS tidak ditemukan.');
    if (t.status === 'paid') gagal_('TRANSAKSI', 'Pesanan ini sudah disetujui sebelumnya. Kuota tidak ditambah lagi.');
    if (b.setuju === true) lunasiMember_(t);
    else if (b.setuju === false) trx.ubah(t, { status: 'ditolak', dikonfirmasi: '' });
    else gagal_('INPUT', 'Pilih setujui atau tolak.');
    return { status: t.status };
  });
}

// ============================================================================
// ACC OTOMATIS DARI NOTIFIKASI HP
// Aplikasi otomasi di HP pemilik meneruskan notifikasi uang masuk. Isi kirimannya teks biasa, bukan JSON,
// karena tanda kutip di notifikasi akan merusak JSON:
//   KABAR-HP <kunci>
//   <judul dan teks notifikasi>
// Baris baru di antaranya boleh hilang, dan isi yang dikirim sebagai formulir (%20) ikut dibaca.
// Pesanan lunas hanya kalau kuncinya benar, kalimatnya uang masuk dengan tepat satu nominal, dan tepat satu
// pesanan QRIS yang menunggu bernominal sama. Selain itu hanya dicatat, dan admin memutuskan di tab Transaksi.
// ============================================================================

function kabarHp_(mentah) {
  if (/KABAR-HP(%|\+)/i.test(mentah)) { try { mentah = decodeURIComponent(mentah.replace(/\+/g, ' ')); } catch (err) { /* dipakai apa adanya */ } }
  var pesan, m = mentah.match(/KABAR-HP\s*([0-9a-f]{40})([\s\S]*)$/i), kunci = prop_('KUNCI_HP');
  if (!m || !kunci || !samaAman_(m[1].toLowerCase(), kunci)) {
    console.warn('Kabar HP ditolak, kunci salah.');
    kabarGagal_('kunci');
    pesan = 'kunci salah';
  } else {
    try {
      pesan = catatKabar_(m[2].replace(/\s+/g, ' ').trim().slice(0, 300));
    } catch (err) {
      console.error(err && err.stack ? err.stack : err);
      pesan = 'gagal dicatat';
    }
  }
  return HtmlService.createHtmlOutput(pesan);
}

/**
 * Sebab kiriman terakhir ditolak, supaya admin tahu apa yang harus diperbaiki di HP. Hanya di cache: alamat ini terbuka
 * untuk umum, jadi kiriman tanpa kunci yang benar tidak boleh menulis ke sheet. Isinya tidak pernah disimpan.
 */
function kabarGagal_(sebab) {
  if (prop_('KUNCI_HP')) CacheService.getScriptCache().put('kabar_gagal', JSON.stringify({ waktu: iso_(new Date()), sebab: sebab }), 21600);
}

function catatKabar_(teks) {
  return denganKunci_(function () {
    CacheService.getScriptCache().remove('kabar_gagal');
    tulisSetelan_('kabar_terakhir', iso_(new Date()));
    var angka = nominalDi_(teks);
    if (!angka.length) return 'tersambung'; // kiriman uji atau notifikasi tanpa nominal, isinya tidak disimpan

    var hasil = 'ragu', orderId = '', nominal = angka.length === 1 ? angka[0] : 0;
    if (nominal && uangMasuk_(teks)) {
      var sama = tabel_('Transactions').semua().filter(function (t) {
        return t.metode === 'qris' && t.tipe === 'member' && angka_(t.amount) === nominal && masihBaru_(t, 7);
      });
      var tunggu = sama.filter(function (t) { return (t.status === 'pending' || t.status === 'expire') && masihBaru_(t, KONFIG.KABAR_MAKS_HARI); });
      hasil = 'tak_cocok';
      if (tunggu.length === 1) {
        orderId = tunggu[0].order_id;
        try {
          lunasiMember_(tunggu[0]);
          hasil = 'lunas';
        } catch (err) {
          if (!err.kode) throw err; // member atau paketnya sudah dihapus: biar admin yang memutuskan
        }
      } else if (!tunggu.length && sama.some(function (t) { return t.status === 'paid'; })) {
        hasil = 'sudah';
        orderId = sama.filter(function (t) { return t.status === 'paid'; })[0].order_id;
      }
    }
    var kabar = tabel_('Kabar');
    kabar.tambah([{ waktu: iso_(new Date()), teks: teks, nominal: nominal || '', hasil: hasil, order_id: orderId }]);
    var batas = kabar.semua().length - KONFIG.KABAR_DISIMPAN;
    if (batas >= 50) kabar.saring(function (k) { return k._baris > batas + 1; }); // dibersihkan sekaligus, tidak setiap kali
    return hasil;
  });
}

/** Semua nominal rupiah yang berbeda di dalam teks: Rp48.332, Rp 48.332,00, IDR 48,332. */
function nominalDi_(teks) {
  var pola = /(?:Rp|IDR)\.?\s*(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{2})?(?![.,]?\d)/gi, hasil = [], m;
  while ((m = pola.exec(teks))) {
    var n = Number(m[1].replace(/[.,]/g, ''));
    if (n > 0 && hasil.indexOf(n) < 0) hasil.push(n);
  }
  return hasil;
}

/** Kata yang juga dipakai permintaan uang, uang keluar, dan iklan membuat notifikasi tidak dianggap uang masuk. */
function uangMasuk_(teks) {
  return /\b(menerima|diterima|masuk|received|berhasil dibayar)\b/i.test(teks) &&
    !/\b(minta|meminta|permintaan|tagihan|menagih|gagal|dibatalkan|batal|refund|dikembalikan|pengembalian|cashback|voucher|promo|hadiah|bonus|undian|klaim|mengirim|dikirim|kirim|membayar|bayar|top ?up|isi saldo|tarik|penarikan|hingga)\b/i.test(teks);
}

function adminKabar_() {
  var ada = bukaDatabase_().getSheetByName('Kabar'), s = setelan_();
  return {
    aktif: Boolean(prop_('KUNCI_HP')), terakhir: s.kabar_terakhir || '', gagal: JSON.parse(CacheService.getScriptCache().get('kabar_gagal') || 'null'),
    daftar: ada ? tabel_('Kabar').semua().slice(-20).reverse().map(bersih_) : []
  };
}

/** Kunci hanya dikirim sekali, saat dibuat. Membuat kunci baru atau mematikan langsung membatalkan kunci lama. */
function adminKunciHp_(b) {
  var kunci = b.matikan === true ? '' : acak_(40);
  denganKunci_(function () {
    setupDatabase(); // tab Kabar
    PropertiesService.getScriptProperties().setProperty('KUNCI_HP', kunci);
    tulisSetelan_('kabar_terakhir', '');
    CacheService.getScriptCache().remove('kabar_gagal');
  });
  return { kunci: kunci };
}

// ============================================================================
// KODE PROMO (hanya paket kuota member)
// ============================================================================

/** Promo yang boleh dipakai akun ini. Kode yang salah dihitung, supaya kode tidak bisa ditebak beruntun. */
function cariPromo_(kodeMentah, userId) {
  var kode = String(kodeMentah || '').trim().toUpperCase();
  var cache = CacheService.getScriptCache(), kunci = 'promo:' + userId, salah = Number(cache.get(kunci) || 0);
  if (salah >= KONFIG.MAKS_GAGAL_PROMO) gagal_('BLOKIR', 'Terlalu banyak kode promo yang salah. Silakan coba lagi 15 menit lagi.');
  var p = /^[A-Z0-9-]{3,20}$/.test(kode) && bukaDatabase_().getSheetByName('Promos') ? tabel_('Promos').cari('kode', kode) : null;
  if (!p || !aktif_(p)) {
    cache.put(kunci, String(salah + 1), KONFIG.BLOKIR_LOGIN_DETIK);
    gagal_('PROMO', 'Kode promo tidak ditemukan.');
  }
  if (p.berlaku_sampai && iso_(new Date()).slice(0, 10) > p.berlaku_sampai) gagal_('PROMO', 'Masa berlaku kode promo ini sudah berakhir.');
  var dipakai = tabel_('Transactions').semua().filter(function (t) { return t.kode_promo === kode; });
  if (dipakai.some(function (t) { return t.user_id === userId && t.status === 'paid'; })) gagal_('PROMO', 'Anda sudah pernah memakai kode promo ini.');
  // Pesanan orang lain yang belum dibayar ikut dihitung selama 24 jam, sesuai umur tagihan Snap. Pesanan QRIS
  // yang sudah dikonfirmasi pembelinya dihitung sampai admin memutuskan.
  var terpakai = dipakai.filter(function (t) {
    return t.status === 'paid' || (t.status === 'pending' && t.user_id !== userId && (t.dikonfirmasi || masihBaru_(t, 1)));
  }).length;
  if (angka_(p.maks_pakai) && terpakai >= angka_(p.maks_pakai)) gagal_('PROMO', 'Kuota kode promo ini sudah habis.');
  return p;
}

/** Besar potongan untuk paket ini, 0 kalau tidak berlaku. */
function potongan_(p, paket) {
  var harga = angka_(paket.harga);
  if (p.package_id && p.package_id !== paket.package_id) return 0;
  var x = p.jenis === 'persen' ? Math.floor(harga * angka_(p.besar) / 100) : Math.min(angka_(p.besar), harga);
  return Math.max(0, Math.min(x, harga - KONFIG.MIN_BAYAR)); // potongan penuh pun menyisakan MIN_BAYAR
}

function cekPromo_(b, userId) {
  var p = cariPromo_(b.kode, userId), harga = {};
  tabel_('Packages').semua().forEach(function (k) {
    var x = k.tipe === 'member' && aktif_(k) ? potongan_(p, k) : 0;
    if (x) harga[k.package_id] = angka_(k.harga) - x;
  });
  if (!Object.keys(harga).length) gagal_('PROMO', 'Kode promo ini tidak berlaku untuk paket yang tersedia.');
  return { kode: p.kode, harga: harga };
}

/**
 * Dipanggil berkala setelah pop-up Snap ditutup. snap_token ikut diminta supaya
 * orang yang cuma tahu order_id tidak bisa mengambil access_token.
 */
function cekPembayaran_(b) {
  var t = ambil();
  if (t.metode === 'qris') {
    if (t.status === 'pending' && !t.dikonfirmasi && !masihBaru_(t, 1)) {
      t = denganKunci_(function () {
        var x = ambil();
        if (x.status === 'pending' && !x.dikonfirmasi) tabel_('Transactions').ubah(x, { status: 'expire' });
        return x;
      });
    }
    return { status: t.status, tipe: t.tipe, access_token: '', dikonfirmasi: Boolean(t.dikonfirmasi) };
  }
  if (t.status === 'pending') {
    var cache = CacheService.getScriptCache();
    var kunci = 'sinkron:' + t.order_id;
    if (!cache.get(kunci)) {
      cache.put(kunci, '1', 10);
      sinkronkan_(t.order_id);
      t = ambil();
    }
  }
  return { status: t.status, tipe: t.tipe, access_token: t.status === 'paid' ? t.access_token : '' };

  function ambil() {
    var x = tabel_('Transactions').cari('order_id', b.order_id);
    if (!x || !x.snap_token || !samaAman_(String(b.snap_token || ''), x.snap_token)) gagal_('TRANSAKSI', 'Transaksi tidak ditemukan.');
    return x;
  }
}

// ============================================================================
// MEMBER
// ============================================================================

function registrasi_(b) {
  var data = {
    user_id: 'USR-' + acak_(12),
    nama: teks_(b.nama, 'Nama', 2, 100),
    email: email_(b.email, true),
    no_wa: wa_(b.no_wa),
    kuota_tryout: 0, paket_aktif: '', created_at: iso_(new Date())
  };
  data.password_hash = hashSandi_(sandiBaru_(b.password));
  denganKunci_(function () {
    if (tabel_('Users').cari('email', data.email)) gagal_('EMAIL', 'Email sudah terdaftar. Silakan login.');
    tabel_('Users').tambah([data]);
  });
  return sesiMember_(data);
}

function sandiBaru_(v) {
  var sandi = String(v || '');
  if (sandi.length < 8 || sandi.length > 128) gagal_('INPUT', 'Password harus 8 sampai 128 karakter.');
  return sandi;
}

function login_(b) {
  var email = String(b.email || '').trim().toLowerCase();
  return batasiLogin_('m:' + email, function () {
    var u = tabel_('Users').cari('email', email);
    return u && cocokSandi_(String(b.password || ''), u.password_hash) ? sesiMember_(u) : null;
  });
}

function adminLogin_(b) {
  return batasiLogin_('admin', function () {
    var sandi = wajibProp_('ADMIN_PASSWORD');
    if (sandi.length < 10) gagal_('KONFIG', 'ADMIN_PASSWORD minimal 10 karakter.');
    var cocok = samaAman_(String(b.username || ''), wajibProp_('ADMIN_USERNAME')) & samaAman_(String(b.password || ''), sandi);
    return cocok ? { token: buatToken_(subAdmin_(), 'admin', KONFIG.UMUR_TOKEN_ADMIN_JAM) } : null;
  });
}

/** Ikut berubah kalau username atau password admin diganti, jadi semua sesi admin yang lama langsung mati. */
function subAdmin_() {
  return 'admin-' + hmac_(wajibProp_('ADMIN_USERNAME') + ':' + wajibProp_('ADMIN_PASSWORD'), wajibProp_('TOKEN_SECRET')).slice(0, 16);
}

/** Tanpa password_baru = hanya username yang diganti. Keduanya tetap di Script Properties, jadi masih bisa diatur dari sana kalau lupa. */
function adminSimpanProfil_(b) {
  var username = teks_(b.username, 'Username', 3, 50), sandi = String(b.password_baru || '');
  if (/\s/.test(username)) gagal_('INPUT', 'Username tidak boleh memakai spasi.');
  if (sandi && (sandi.length < 10 || sandi.length > 128)) gagal_('INPUT', 'Password admin harus 10 sampai 128 karakter.');
  if (sandi !== sandi.trim()) gagal_('INPUT', 'Password tidak boleh diawali atau diakhiri spasi.');
  pastikanSandi_('admin', function () { return samaAman_(String(b.password_lama || ''), wajibProp_('ADMIN_PASSWORD')); });
  return denganKunci_(function () {
    var props = PropertiesService.getScriptProperties();
    props.setProperty('ADMIN_USERNAME', username);
    if (sandi) props.setProperty('ADMIN_PASSWORD', sandi);
    return { username: username, token: buatToken_(subAdmin_(), 'admin', KONFIG.UMUR_TOKEN_ADMIN_JAM) };
  });
}

function sesiMember_(u) {
  return { token: buatToken_(u.user_id, 'member', KONFIG.UMUR_TOKEN_MEMBER_JAM), profil: Object.assign(profilPublik_(u), { kontak: kontak_() }) };
}

function profilPublik_(u) {
  return { nama: u.nama, email: u.email, no_wa: u.no_wa, kuota_tryout: angka_(u.kuota_tryout), paket_aktif: u.paket_aktif };
}

function profil_(b, userId) { return Object.assign(profilPublik_(ambilUser_(userId)), { kontak: kontak_() }); }

/** Password saat ini, untuk perubahan yang penting. Batas percobaannya sama dengan login, tetapi salahnya tidak mengakhiri sesi. */
function pastikanSandi_(siapa, cocok) {
  try {
    batasiLogin_(siapa, cocok);
  } catch (e) {
    if (e.kode === 'LOGIN') gagal_('SANDI', 'Kata sandi saat ini salah.');
    throw e;
  }
}

function sandiMember_(u, sandi) {
  pastikanSandi_('m:' + u.email, function () { return cocokSandi_(String(sandi || ''), u.password_hash); });
}

/** Mengganti email harus dengan password, karena email dipakai untuk masuk. Kuota tidak pernah bisa diubah dari sini. */
function simpanProfil_(b, userId) {
  var data = { nama: teks_(b.nama, 'Nama', 2, 100), email: email_(b.email, true), no_wa: wa_(b.no_wa) };
  var lama = ambilUser_(userId);
  if (data.email !== lama.email) sandiMember_(lama, b.password);
  return denganKunci_(function () {
    var t = tabel_('Users'), u = ambilUser_(userId), sama = t.cari('email', data.email);
    if (sama && sama.user_id !== userId) gagal_('EMAIL', 'Email ini sudah dipakai akun lain.');
    t.ubah(u, data);
    return Object.assign(profilPublik_(Object.assign({}, u, data)), { kontak: kontak_() });
  });
}

function gantiSandi_(b, userId) {
  var baru = sandiBaru_(b.password_baru);
  sandiMember_(ambilUser_(userId), b.password_lama);
  var hash = hashSandi_(baru);
  denganKunci_(function () {
    tabel_('Users').ubah(ambilUser_(userId), { password_hash: hash });
    hapusReset_(userId);
  });
  return { tersimpan: true };
}

/** Sama seperti adminHapusMember_: transaksi dan nilai tetap tersimpan sebagai catatan admin. */
function hapusAkun_(b, userId) {
  sandiMember_(ambilUser_(userId), b.password);
  return denganKunci_(function () {
    if (adaUjianBerjalan_('user_id', userId)) gagal_('MEMBER', 'Anda sedang mengerjakan ujian. Silakan selesaikan ujiannya terlebih dahulu.');
    var diperiksa = tabel_('Transactions').semua().some(function (t) { return t.user_id === userId && t.status === 'pending' && t.dikonfirmasi; });
    if (diperiksa) gagal_('PESANAN', 'Pembayaran Anda masih diperiksa admin. Silakan tunggu sampai selesai sebelum menghapus akun.');
    tabel_('Users').hapus(ambilUser_(userId));
    hapusReset_(userId);
    return { terhapus: true };
  });
}

// ---------- lupa kata sandi ----------
// Peserta mengajukan, admin membuat link sekali pakai, dan mengirimnya ke WhatsApp atau email yang TERDAFTAR di akun itu.
// Dengan begitu orang yang hanya mengaku pemilik akun tidak mendapat apa-apa.

/** Jawabannya sama untuk email yang terdaftar maupun tidak, supaya tidak bisa dipakai mengecek siapa saja yang punya akun. */
function ajukanReset_(b) {
  var email = email_(b.email, true), cache = CacheService.getScriptCache(), kunci = 'reset:' + hmac_(email, 'reset');
  if (!cache.get(kunci)) {
    denganKunci_(function () {
      var u = tabel_('Users').cari('email', email);
      if (!u) return;
      if (!bukaDatabase_().getSheetByName('Reset')) setupDatabase();
      var t = tabel_('Reset'), lama = t.cari('user_id', u.user_id), isi = { created_at: iso_(new Date()), dikirim: '' };
      if (lama) t.ubah(lama, isi);
      else t.tambah([Object.assign({ user_id: u.user_id }, isi)]);
    });
    cache.put(kunci, '1', 600);
  }
  return { kontak: kontak_() };
}

/** Harus dipanggil di dalam denganKunci_. */
function hapusReset_(userId) {
  if (!bukaDatabase_().getSheetByName('Reset')) return;
  var t = tabel_('Reset'), o = t.cari('user_id', userId);
  if (o) t.hapus(o);
}

/** Ikut berubah saat kata sandinya diganti, jadi satu link reset hanya bisa dipakai sekali. */
function sidikSandi_(u) { return hmac_(u.password_hash, wajibProp_('TOKEN_SECRET')).slice(0, 16); }

function resetSandi_(b) {
  var hash = hashSandi_(sandiBaru_(b.password_baru)), sub;
  var basi = function () { gagal_('TAUTAN', 'Tautan ini sudah tidak berlaku. Silakan ajukan reset kata sandi kembali.'); };
  try {
    sub = bacaToken_(b.token_reset, 'reset').split('.');
  } catch (e) {
    if (e.kode) basi();
    throw e;
  }
  var u = denganKunci_(function () {
    var t = tabel_('Users'), o = t.cari('user_id', sub[0]);
    if (!o || !samaAman_(sidikSandi_(o), sub[1])) basi();
    t.ubah(o, { password_hash: hash });
    hapusReset_(o.user_id);
    return o;
  });
  CacheService.getScriptCache().remove(kunciGagal_('m:' + u.email)); // blokir karena salah kata sandi ikut dibuka
  return sesiMember_(u);
}

function adminReset_() {
  if (!bukaDatabase_().getSheetByName('Reset')) return [];
  var user = {};
  tabel_('Users').semua().forEach(function (u) { user[u.user_id] = u; });
  return tabel_('Reset').semua().filter(function (r) { return user[r.user_id]; }).map(function (r) {
    var u = user[r.user_id];
    return { user_id: u.user_id, nama: u.nama, email: u.email, no_wa: u.no_wa, created_at: r.created_at, dikirim: r.dikirim };
  }).reverse();
}

/** Bisa juga untuk member yang tidak mengajukan. Kontaknya diambil dari akun, bukan dari permintaan. */
function adminLinkReset_(b) {
  return denganKunci_(function () {
    var u = cariWajib_(tabel_('Users'), 'user_id', b.user_id, 'MEMBER', 'Member tidak ditemukan.');
    var t = bukaDatabase_().getSheetByName('Reset') && tabel_('Reset'), r = t && t.cari('user_id', u.user_id);
    if (r) t.ubah(r, { dikirim: iso_(new Date()) });
    return {
      nama: u.nama, email: u.email, no_wa: u.no_wa, wa: waInternasional_(u.no_wa), jam: KONFIG.UMUR_LINK_RESET_JAM,
      token_reset: buatToken_(u.user_id + '.' + sidikSandi_(u), 'reset', KONFIG.UMUR_LINK_RESET_JAM)
    };
  });
}

function adminAbaikanReset_(b) {
  denganKunci_(function () { hapusReset_(String(b.user_id || '')); });
  return { terhapus: true };
}

/**
 * Kontak admin untuk pembayaran yang belum terverifikasi dan lupa kata sandi. Hanya dikirim ke member yang sudah masuk dan
 * saat seseorang membuka formulir lupa kata sandi, tidak pernah ikut di halaman, supaya nomornya tidak mudah dipanen. Disimpan di cache karena tab Settings juga memuat gambar QRIS yang besar.
 */
function kontak_() {
  var cache = CacheService.getScriptCache(), ada = cache.get('kontak');
  if (ada) return JSON.parse(ada);
  var s = setelan_(), k = { wa: s.kontak_wa || '', tiktok: s.kontak_tiktok || '' };
  cache.put('kontak', JSON.stringify(k), 21600);
  return k;
}

/** Kosong = tombolnya tidak tampil. Nomor disimpan dalam format wa.me: kode negara tanpa + dan tanpa nol di depan. */
function adminSimpanKontak_(b) {
  var wa = waInternasional_(b.wa);
  if (wa && !/^[1-9]\d{9,14}$/.test(wa)) gagal_('INPUT', 'Nomor WhatsApp belum benar. Contoh: 081234567890.');
  var tiktok = String(b.tiktok || '').trim().replace(/^https?:\/\/(www\.|m\.)?tiktok\.com\//i, '').replace(/^@/, '').replace(/[\/?].*$/, '');
  if (tiktok && !/^[A-Za-z0-9._]{2,24}$/.test(tiktok)) gagal_('INPUT', 'Nama akun TikTok belum benar. Contoh: @namaakun.');
  denganKunci_(function () {
    setupDatabase(); // tab Settings
    tulisSetelan_('kontak_wa', wa);
    tulisSetelan_('kontak_tiktok', tiktok);
    CacheService.getScriptCache().remove('kontak');
  });
  return { wa: wa, tiktok: tiktok };
}

function ambilUser_(userId) {
  var u = tabel_('Users').cari('user_id', userId);
  if (!u) gagal_('LOGIN', 'Akun tidak ditemukan. Silakan login lagi.');
  return u;
}

/**
 * Pesanan paket yang tidak dibayar: dibatalkan, atau lewat 24 jam tanpa pembayaran. Yang sudah dinyatakan dibayar
 * ("Saya sudah bayar") menunggu keputusan admin, jadi tidak termasuk.
 */
function takDibayar_(t) {
  return t.tipe === 'member' && !t.dikonfirmasi && (t.status === 'expire' || (t.status === 'pending' && !masihBaru_(t, 1)));
}

/**
 * Setelah 24 jam pesanan hilang dari layar member dan admin, tetapi barisnya baru dihapus setelah 7 hari. Selama itu
 * uang yang terlambat masuk masih bisa dicocokkan, dan nominal uniknya tidak dipakai pesanan orang lain.
 */
function hapusTakDibayar_() {
  var cache = CacheService.getScriptCache();
  if (cache.get('bersih_pesanan')) return;
  cache.put('bersih_pesanan', '1', 21600);
  var basi = function (t) { return takDibayar_(t) && !masihBaru_(t, KONFIG.HAPUS_TAK_DIBAYAR_HARI); };
  if (!tabel_('Transactions').semua().some(basi)) return;
  denganKunci_(function () { tabel_('Transactions').saring(function (t) { return !basi(t); }); });
}

/** Tagihan yang ternyata tetap dibayar setelah dibatalkan masih menambah kuota. */
function batalPesanan_(b, userId) {
  return denganKunci_(function () {
    var trx = tabel_('Transactions'), t = trx.cari('order_id', b.order_id);
    if (!t || t.user_id !== userId || t.tipe !== 'member') gagal_('TRANSAKSI', 'Transaksi tidak ditemukan.');
    if (t.dikonfirmasi && t.status === 'pending') gagal_('TRANSAKSI', 'Pembayaran ini sedang diperiksa, jadi tidak dapat dibatalkan.');
    if (t.status === 'pending') trx.ubah(t, { status: 'expire' });
    return { status: t.status };
  });
}

/** Pembelian paket milik member ini, terbaru di depan. snap_token hanya disertakan untuk pesanan yang masih bisa dibayar. */
function riwayatBeli_(b, userId) {
  ambilUser_(userId);
  var paket = petaPaket_();
  return tabel_('Transactions').semua().filter(function (t) { return t.user_id === userId && t.tipe === 'member' && !takDibayar_(t); }).reverse().slice(0, 100).map(function (t) {
    var p = paket[t.package_id] || {}, amount = angka_(t.amount), dasar = angka_(p.harga) - angka_(t.potongan);
    var o = {
      order_id: t.order_id, nama_paket: p.nama_paket || 'Paket kuota', jumlah_kuota: angka_(p.jumlah_kuota), amount: amount, status: t.status,
      metode: t.metode || 'midtrans', created_at: t.created_at, dikonfirmasi: Boolean(t.dikonfirmasi), kode_promo: t.kode_promo, potongan: angka_(t.potongan)
    };
    if (t.status === 'pending' && t.snap_token) {
      o.snap_token = t.snap_token;
      // Harga sebelum kode unik. Kalau harga paketnya sudah diganti admin, rinciannya tidak bisa dipastikan lagi.
      o.harga = Math.abs(amount - dasar) <= KONFIG.KODE_UNIK_MAKS ? dasar : amount;
    }
    return o;
  });
}

function riwayat_(b, userId) {
  ambilUser_(userId); // token member yang sudah dihapus admin
  var paket = petaPaket_();
  return tabel_('Results').semua().filter(function (r) { return r.user_id === userId; }).reverse().map(function (r) {
    return hasilPublik_(r, paket[r.package_id]);
  });
}

function pembahasan_(b, userId) {
  ambilUser_(userId);
  var r = tabel_('Results').cari('result_id', b.result_id);
  if (!r || r.user_id !== userId) gagal_('HASIL', 'Hasil ujian tidak ditemukan.');
  var jawaban = JSON.parse(r.jawaban_json || '{}'), sesi = tabel_('Sessions').cari('order_id', r.order_id);
  return {
    hasil: hasilPublik_(r, petaPaket_()[r.package_id]),
    // Nomor soal sama dengan saat ujian. Pilihan memakai huruf asli, karena pembahasannya bisa menyebut huruf itu.
    opsi_dikocok: dikocok_(sesi, 'OPSI'),
    soal: urutanUjian_(soalPaket_(r.package_id), sesi).map(function (q) {
      var o = soalTanpaKunci_(q);
      o.poin = {};
      HURUF.forEach(function (h) { o.poin[h.toUpperCase()] = angka_(q['poin_' + h]); });
      o.jawaban = jawaban[q.question_id] || '';
      o.pembahasan = q.pembahasan;
      return o;
    })
  };
}

// ============================================================================
// UJIAN
// ============================================================================

/**
 * Memakai 1 kuota, hanya untuk tipe ujian. Ujian yang masih berjalan dilanjutkan tanpa memotong kuota lagi.
 * Sesi dicari sebelum tipe diperiksa, supaya sesi yang dibuka sebelum ada tipe ujian tetap bisa dilanjutkan.
 */
function mulaiUjianMember_(b, userId) {
  return denganKunci_(function () {
    var berjalan = tabel_('Sessions').semua().filter(function (s) {
      return s.user_id === userId && s.package_id === String(b.package_id) && s.status === 'berjalan' && Date.parse(s.waktu_batas) > Date.now();
    })[0];
    if (berjalan) return { access_token: berjalan.access_token, lanjutan: true };

    var paket = ambilPaket_(b.package_id, 'ujian');
    if (!soalPaket_(paket.package_id).length) gagal_('SOAL', 'Soal untuk paket ini belum tersedia.');
    var users = tabel_('Users');
    var u = ambilUser_(userId);
    if (angka_(u.kuota_tryout) < 1) gagal_('KUOTA', 'Kuota tryout habis. Silakan beli paket dulu.');
    users.ubah(u, { kuota_tryout: angka_(u.kuota_tryout) - 1 });
    var s = bukaSesi_(paket, { access_token: acak_(48), order_id: 'UJIAN-' + acak_(12), user_id: userId, nama: u.nama });
    return { access_token: s.access_token, lanjutan: false };
  });
}

/** Harus dipanggil di dalam denganKunci_. */
function bukaSesi_(paket, s) {
  var mulai = Date.now();
  s.package_id = paket.package_id;
  s.waktu_mulai = iso_(new Date(mulai));
  s.waktu_batas = iso_(new Date(mulai + angka_(paket.durasi_menit) * 60000));
  s.status = 'berjalan';
  s.kocok = paket.kocok || '';
  tabel_('Sessions').tambah([s]);
  return s;
}

/** Soal dikirim TANPA poin dan pembahasan. Timer tamu mulai saat pertama kali dipanggil. */
function muatUjian_(b) {
  var token = tokenUjian_(b);
  var s = tabel_('Sessions').cari('access_token', token);
  if (!s) {
    s = denganKunci_(function () {
      var ada = tabel_('Sessions').cari('access_token', token);
      if (ada) return ada;
      var t = tabel_('Transactions').cari('access_token', token);
      if (!t || t.status !== 'paid') gagal_('TOKEN', 'Link ujian tidak valid.');
      var p = paketAda_(t.package_id);
      if (!p) gagal_('PAKET', 'Paket ujian ini sudah tidak tersedia. Silakan hubungi admin.');
      return bukaSesi_(p, { access_token: token, order_id: t.order_id, user_id: '', nama: t.nama });
    });
  }
  var paket = tabel_('Packages').cari('package_id', s.package_id) || {};
  if (s.status === 'selesai') {
    return { selesai: true, hasil: hasilDenganSoal_(tabel_('Results').cari('order_id', s.order_id) || hasilDihapus_(), paket) };
  }
  return {
    selesai: false,
    nama: s.nama,
    nama_paket: paket.nama_paket,
    waktu_batas: Date.parse(s.waktu_batas),
    waktu_server: Date.now(),
    soal: urutanUjian_(soalPaket_(s.package_id), s).map(function (q) { return kocokOpsi_(soalTanpaKunci_(q), s); })
  };
}

/** Skor dihitung di sini. Kirim ulang tidak menilai dua kali, hanya mengembalikan hasil pertama. */
function selesaiUjian_(b) {
  var token = tokenUjian_(b);
  return denganKunci_(function () {
    var sesi = tabel_('Sessions');
    var s = sesi.cari('access_token', token);
    if (!s) gagal_('TOKEN', 'Sesi ujian tidak ditemukan.');
    var paket = tabel_('Packages').cari('package_id', s.package_id);
    var lama = tabel_('Results').cari('order_id', s.order_id);
    if (lama) return hasilDenganSoal_(lama, paket);
    if (s.status === 'selesai') hasilDihapus_();
    if (!paket) gagal_('PAKET', 'Paket ujian tidak ditemukan. Hubungi admin.');
    if (Date.now() > Date.parse(s.waktu_batas) + KONFIG.TOLERANSI_KIRIM_MENIT * 60000) {
      gagal_('WAKTU', 'Batas waktu pengiriman jawaban sudah lewat.');
    }
    var soal = soalPaket_(s.package_id), skor = hitungSkor_(soal, b.jawaban);
    var r = Object.assign({
      result_id: 'HSL-' + acak_(12), order_id: s.order_id, user_id: s.user_id, nama: s.nama, package_id: s.package_id,
      jawaban_json: JSON.stringify(skor.jawaban), waktu_selesai: iso_(new Date())
    }, kolomNilai_(skor, kkm_({}, paket)));
    tabel_('Results').tambah([r]);
    sesi.ubah(s, { status: 'selesai' });
    return hasilDenganSoal_(r, paket, soal);
  });
}

/** Sesi yang selesai tetapi tidak punya hasil berarti nilainya dihapus admin. Tidak boleh dinilai ulang. */
function hasilDihapus_() { gagal_('HASIL', 'Hasil ujian ini sudah dihapus oleh admin.'); }

/** TWK/TIU: poin tersimpan 5 untuk kunci dan 0 untuk lainnya. TKP: 1-5. Kosong = 0. */
function hitungSkor_(soal, jawaban) {
  var masuk = jawaban && typeof jawaban === 'object' ? jawaban : {};
  var n = { TWK: 0, TIU: 0, TKP: 0, jawaban: {} };
  soal.forEach(function (q) {
    var h = punya_(masuk, q.question_id) ? String(masuk[q.question_id]).toLowerCase() : '';
    if (HURUF.indexOf(h) < 0) return;
    n[q.kategori] += angka_(q['poin_' + h]);
    n.jawaban[q.question_id] = h.toUpperCase();
  });
  return n;
}

/** KKM sebuah hasil: yang tercatat saat ujian selesai, atau passing paketnya untuk hasil lama. null kalau keduanya tidak ada. */
function kkm_(r, paket) {
  if (r.kkm_twk !== undefined && r.kkm_twk !== '') return { TWK: angka_(r.kkm_twk), TIU: angka_(r.kkm_tiu), TKP: angka_(r.kkm_tkp) };
  return paket ? { TWK: angka_(paket.passing_twk), TIU: angka_(paket.passing_tiu), TKP: angka_(paket.passing_tkp) } : null;
}

/** Satu-satunya tempat total dan status lulus ditentukan. @return kolom nilai untuk tab Results */
function kolomNilai_(skor, kkm) {
  return {
    skor_twk: skor.TWK, skor_tiu: skor.TIU, skor_tkp: skor.TKP, total_skor: skor.TWK + skor.TIU + skor.TKP,
    status_lulus: KATEGORI.every(function (k) { return skor[k] >= kkm[k]; }) ? 'Lulus' : 'Tidak Lulus',
    kkm_twk: kkm.TWK, kkm_tiu: kkm.TIU, kkm_tkp: kkm.TKP
  };
}

function soalPaket_(packageId) {
  return tabel_('Questions').semua().filter(function (q) {
    return q.package_id === packageId && KATEGORI.indexOf(q.kategori) >= 0;
  }).sort(function (a, b) {
    return KATEGORI.indexOf(a.kategori) - KATEGORI.indexOf(b.kategori) || a._baris - b._baris;
  });
}

/** Bilangan tetap dari teks (FNV-1a lalu diaduk). Token sesi menjadi benihnya, jadi urutan sama setiap kali halaman dibuka ulang. */
function bilangan_(teks) {
  var h = 0x811c9dc5;
  for (var i = 0; i < teks.length; i++) h = Math.imul(h ^ teks.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ h >>> 16, 0x85ebca6b);
  h = Math.imul(h ^ h >>> 13, 0xc2b2ae35);
  return (h ^ h >>> 16) >>> 0;
}
function dikocok_(sesi, apa) { return Boolean(sesi) && String(sesi.kocok || '').split(' ').indexOf(apa) >= 0; }

/** Mengocok di dalam bagiannya saja: TWK tetap di depan, lalu TIU, lalu TKP. Bagian yang tidak dikocok memakai urutan admin. */
function urutanUjian_(soal, sesi) {
  var hasil = [];
  KATEGORI.forEach(function (k) {
    var bagian = soal.filter(function (q) { return q.kategori === k; });
    if (dikocok_(sesi, k)) {
      bagian = bagian.map(function (q) { return { q: q, n: bilangan_(sesi.access_token + q.question_id) }; })
        .sort(function (a, b) { return a.n - b.n; }).map(function (x) { return x.q; });
    }
    hasil = hasil.concat(bagian);
  });
  return hasil;
}

/**
 * Yang berubah hanya urutan kunci di o.opsi. Hurufnya tetap huruf asli, dan itu yang dikirim balik sebagai jawaban, jadi
 * penilaian tidak ikut berubah. Layar ujian memberi label A sampai E menurut urutan. Tidak dikocok: pilihan di dalam
 * gambar, dan pilihan yang menyebut pilihan lain seperti "Semua benar" atau "A dan B".
 */
function kocokOpsi_(o, sesi) {
  var huruf = Object.keys(o.opsi), merujuk = /^(semua|seluruh|tidak ada)\b.*\b(benar|salah|tepat|atas)\b|\b[A-E]\s*(,|dan|atau|&)\s*[A-E]\b|di atas (benar|salah)/i;
  if (!dikocok_(sesi, 'OPSI') || huruf.some(function (h) { return !o.opsi[h] || merujuk.test(o.opsi[h]); })) return o;
  var baru = {};
  huruf.map(function (h) { return { h: h, n: bilangan_(sesi.access_token + o.question_id + h) }; })
    .sort(function (a, b) { return a.n - b.n; }).forEach(function (x) { baru[x.h] = o.opsi[x.h]; });
  o.opsi = baru;
  return o;
}

/** Gambar di Drive tidak dikirim di sini. Browser mengambilnya per soal lewat gambarSoal atau gambarPembahasan. */
function soalTanpaKunci_(q) {
  var drive = Boolean(driveId_(q.gambar_url));
  return {
    question_id: q.question_id, kategori: q.kategori, pertanyaan: q.pertanyaan, gambar_url: drive ? '' : q.gambar_url, ada_gambar: drive,
    opsi: { A: q.opsi_a, B: q.opsi_b, C: q.opsi_c, D: q.opsi_d, E: q.opsi_e }
  };
}

/** Gambar soal untuk peserta yang ujiannya masih berjalan, hanya soal dari paket sesinya. */
function gambarSoal_(b) {
  var s = tabel_('Sessions').cari('access_token', tokenUjian_(b));
  if (!s) gagal_('TOKEN', 'Sesi ujian tidak ditemukan.');
  if (s.status !== 'berjalan') gagal_('GAMBAR', 'Ujian ini sudah selesai.');
  return unduhGambar_(gambarDiPaket_(s.package_id, b.question_id));
}

function gambarPembahasan_(b, userId) {
  var r = tabel_('Results').cari('result_id', b.result_id);
  if (!r || r.user_id !== userId) gagal_('HASIL', 'Hasil ujian tidak ditemukan.');
  return unduhGambar_(gambarDiPaket_(r.package_id, b.question_id));
}

function gambarDiPaket_(packageId, questionId) {
  var q = tabel_('Questions').cari('question_id', questionId);
  if (!q || q.package_id !== packageId) gagal_('GAMBAR', 'Gambar soal tidak ditemukan.');
  return q.gambar_url;
}

function hasilPublik_(r, paket) {
  var kkm = kkm_(r, paket) || { TWK: null, TIU: null, TKP: null };
  return {
    result_id: r.result_id, package_id: r.package_id, nama: r.nama, nama_paket: paket ? paket.nama_paket : '',
    kkm_twk: kkm.TWK, kkm_tiu: kkm.TIU, kkm_tkp: kkm.TKP,
    skor_twk: angka_(r.skor_twk), skor_tiu: angka_(r.skor_tiu), skor_tkp: angka_(r.skor_tkp), total_skor: angka_(r.total_skor),
    status_lulus: r.status_lulus, waktu_selesai: r.waktu_selesai
  };
}

/** Ditambah jumlah soal tiap bagian, supaya layar hasil tahu nilai tertingginya. */
function hasilDenganSoal_(r, paket, soal) {
  return Object.assign(hasilPublik_(r, paket), { soal: jumlahSoal_(soal || soalPaket_(r.package_id))[r.package_id] || null });
}

function tokenUjian_(b) {
  var t = String(b.access_token || '');
  if (!/^[a-f0-9]{48}$/.test(t)) gagal_('TOKEN', 'Link ujian tidak valid.');
  return t;
}

// ============================================================================
// ADMIN
// ============================================================================

/** Hasil dari sebelum ada kolom KKM memakai passing paketnya. Sebelum passing itu berubah, nilainya dicatat di hasilnya. */
function bekukanKkm_(lama, baru) {
  if (['passing_twk', 'passing_tiu', 'passing_tkp'].every(function (k) { return angka_(lama[k]) === baru[k]; })) return;
  var t = tabel_('Results'), kkm = kkm_({}, lama);
  t.semua().forEach(function (r) {
    if (r.package_id === lama.package_id && r.kkm_twk === '') t.ubah(r, { kkm_twk: kkm.TWK, kkm_tiu: kkm.TIU, kkm_tkp: kkm.TKP });
  });
}

/** Paket yang belum dihapus admin. */
function paketAda_(id) {
  var p = tabel_('Packages').cari('package_id', id);
  return p && p.status !== 'dihapus' ? p : null;
}

/** @return {{package_id: {TWK, TIU, TKP}}} jumlah soal tiap kategori */
function jumlahSoal_(soal) {
  var jumlah = {};
  (soal || tabel_('Questions').semua()).forEach(function (q) {
    var n = jumlah[q.package_id] = jumlah[q.package_id] || { TWK: 0, TIU: 0, TKP: 0 };
    if (punya_(n, q.kategori)) n[q.kategori]++;
  });
  return jumlah;
}

function adminPaket_() {
  var jumlah = jumlahSoal_();
  return tabel_('Packages').semua().filter(function (p) { return p.status !== 'dihapus'; }).map(function (p) {
    return Object.assign(bersih_(p), { soal: jumlah[p.package_id] || { TWK: 0, TIU: 0, TKP: 0 } });
  });
}

/**
 * Soal dan gambarnya benar-benar dihapus. Baris paketnya hanya ditandai "dihapus": nama dan KKM-nya masih dibaca
 * hasil dan transaksi lama, dan tagihan yang baru dibayar belakangan tetap bisa menambah kuota.
 */
function adminHapusPaket_(b) {
  var gambar = [], n = denganKunci_(function () {
    var p = paketAda_(b.package_id);
    if (!p) gagal_('PAKET', 'Paket tidak ditemukan.');
    if (aktif_(p)) gagal_('PAKET', 'Paket ini masih aktif. Ubah statusnya menjadi Nonaktif dulu.');
    if (adaUjianBerjalan_('package_id', p.package_id)) gagal_('PAKET', 'Masih ada peserta yang mengerjakan paket ini. Coba lagi setelah ujiannya selesai.');
    var jumlah = tabel_('Questions').saring(function (q) {
      if (q.package_id !== p.package_id) return true;
      gambar.push(q.gambar_url);
      return false;
    });
    tabel_('Packages').ubah(p, { status: 'dihapus' });
    return jumlah;
  });
  buangGambar_(gambar);
  return { soal: n };
}

/** Belum dikirim dan jawabannya masih bisa diterima server. */
function sesiBerjalan_(s) {
  return s.status === 'berjalan' && Date.parse(s.waktu_batas) + KONFIG.TOLERANSI_KIRIM_MENIT * 60000 > Date.now();
}

function adaUjianBerjalan_(kolom, nilai) {
  return tabel_('Sessions').semua().some(function (s) { return s[kolom] === nilai && sesiBerjalan_(s); });
}

function adminSimpanPaket_(b) {
  var p = b.paket || {};
  var tipe = pilih_(p.tipe, TIPE, 'Tipe');
  if (tipe !== 'member' && String(p.harga) !== '0') gagal_('INPUT', 'Harga kuis gratis dan ujian khusus member harus 0.');
  var data = {
    nama_paket: teks_(p.nama_paket, 'Nama paket', 3, 100),
    tipe: tipe,
    harga: tipe === 'member' ? bulat_(p.harga, 'Harga', 1, 100000000) : 0,
    jumlah_kuota: bulat_(p.jumlah_kuota, 'Jumlah kuota', 1, 1000),
    durasi_menit: bulat_(p.durasi_menit, 'Durasi', 1, 600),
    passing_twk: bulat_(p.passing_twk, 'Passing TWK', 0, 1000),
    passing_tiu: bulat_(p.passing_tiu, 'Passing TIU', 0, 1000),
    passing_tkp: bulat_(p.passing_tkp, 'Passing TKP', 0, 1000),
    status: pilih_(p.status, ['aktif', 'nonaktif'], 'Status')
  };
  // Halaman admin versi lama tidak mengirim kocok: pengaturan yang ada dipertahankan.
  if (p.kocok !== undefined) data.kocok = tipe === 'member' ? '' : KOCOK.filter(function (k) { return [].concat(p.kocok).indexOf(k) >= 0; }).join(' ');
  return denganKunci_(function () {
    var t = tabel_('Packages');
    if (p.package_id) {
      var lama = paketAda_(p.package_id);
      if (!lama) gagal_('PAKET', 'Paket tidak ditemukan.');
      bekukanKkm_(lama, data);
      t.ubah(lama, data);
      return { package_id: lama.package_id };
    }
    data.package_id = 'PKT-' + acak_(8);
    t.tambah([data]);
    return { package_id: data.package_id };
  });
}

/**
 * QRIS bayar seikhlasnya untuk kuis gratis. Selama admin belum pernah mengubahnya, dipakai QRIS_AWAL_ID di Drive.
 * Satu sel Sheets memuat paling banyak 50.000 karakter, jadi gambar dipecah ke baris qris_1, qris_2, dan
 * seterusnya. Baris "qris" berisi jumlah pecahannya, 0 kalau dihapus admin.
 */
/** Isi tab Settings sebagai objek. Kosong kalau tabnya belum ada. */
function setelan_() {
  var data = {};
  if (bukaDatabase_().getSheetByName('Settings')) tabel_('Settings').semua().forEach(function (o) { data[o.kunci] = o.nilai; });
  return data;
}

function gambarSetelan_(data, kunci) {
  var gambar = '';
  for (var i = 1; i <= angka_(data[kunci]); i++) gambar += data[kunci + '_' + i] || '';
  return gambar;
}

/** QRIS bayar ikhlas di layar hasil kuis gratis. */
function qris_() {
  var data = setelan_();
  if (!punya_(data, 'qris')) {
    return { gambar: 'https://lh3.googleusercontent.com/d/' + QRIS_AWAL_ID + '=w1200', unduh: 'https://drive.google.com/uc?export=download&id=' + QRIS_AWAL_ID };
  }
  var gambar = gambarSetelan_(data, 'qris');
  return { gambar: gambar, unduh: gambar };
}

function gambarQrisSah_(v) {
  var gambar = String(v || '');
  if (gambar.length > KONFIG.MAKS_QRIS || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/]+=*$/.test(gambar)) gagal_('INPUT', 'Gambar QRIS tidak valid atau terlalu besar.');
  return gambar;
}

function adminSimpanQris_(b) {
  var gambar = gambarQrisSah_(b.gambar);
  denganKunci_(function () { tulisGambarSetelan_('qris', gambar); });
  return { tersimpan: true };
}

function adminHapusQris_() {
  denganKunci_(function () { tulisGambarSetelan_('qris', ''); });
  return { terhapus: true };
}

function adminBayar_() {
  var data = setelan_();
  return {
    metode: data.metode_bayar === 'qris' ? 'qris' : 'midtrans', gambar: gambarSetelan_(data, 'qris_paket'),
    nominal_otomatis: Boolean(data.qris_paket_teks), merchant: data.qris_paket_teks ? qrisMerchant_(data.qris_paket_teks) : ''
  };
}

/**
 * b.gambar opsional: tanpa gambar baru, QRIS paket yang sudah tersimpan tetap dipakai. b.teks = isi QR yang dibaca
 * browser admin dari gambar itu. Gambar baru tanpa teks menghapus teks lama, supaya keduanya selalu QRIS yang sama.
 */
function adminSimpanBayar_(b) {
  var metode = pilih_(b.metode, ['midtrans', 'qris'], 'Metode bayar'), gambar = b.gambar ? gambarQrisSah_(b.gambar) : '';
  var teks = b.teks ? qrisSah_(b.teks) : '';
  denganKunci_(function () {
    setupDatabase(); // kolom metode dan dikonfirmasi di Transactions
    if (gambar) tulisGambarSetelan_('qris_paket', gambar);
    if (metode === 'qris' && !angka_(setelan_().qris_paket)) gagal_('INPUT', 'Pasang gambar QRIS untuk paket member dulu.');
    if (gambar || teks) tulisSetelan_('qris_paket_teks', teks);
    tulisSetelan_('metode_bayar', metode);
  });
  return { metode: metode };
}

/** Harus dipanggil di dalam denganKunci_. */
function tulisSetelan_(kunci, nilai) {
  var t = tabel_('Settings'), lama = t.cari('kunci', kunci);
  if (lama) t.ubah(lama, { nilai: nilai });
  else t.tambah([{ kunci: kunci, nilai: nilai }]);
}

/** Harus dipanggil di dalam denganKunci_. Satu sel Sheets terlalu kecil, jadi gambar dipecah ke kunci_1, kunci_2, dst. */
function tulisGambarSetelan_(kunci, gambar) {
  setupDatabase(); // membuat tab Settings kalau belum ada
  var t = tabel_('Settings'), pecahan = gambar.match(/.{1,45000}/g) || [], milik = new RegExp('^' + kunci + '(_\\d+)?$');
  // Dari bawah ke atas, karena menghapus baris menggeser baris di bawahnya.
  t.semua().filter(function (o) { return milik.test(o.kunci); }).reverse().forEach(t.hapus);
  t.tambah([{ kunci: kunci, nilai: pecahan.length }].concat(pecahan.map(function (x, i) { return { kunci: kunci + '_' + (i + 1), nilai: x }; })));
}

function adminPromo_() {
  if (!bukaDatabase_().getSheetByName('Promos')) return [];
  var lunas = tabel_('Transactions').semua().filter(function (t) { return t.status === 'paid' && t.kode_promo; });
  return tabel_('Promos').semua().map(function (p) {
    var o = bersih_(p);
    o.terpakai = lunas.filter(function (t) { return t.kode_promo === p.kode; }).length;
    return o;
  });
}

/** Kode adalah identitas promo: menyimpan kode yang sudah ada berarti mengubahnya. */
function adminSimpanPromo_(b) {
  var p = b.promo || {}, jenis = pilih_(p.jenis, ['persen', 'rupiah'], 'Jenis potongan');
  var data = {
    kode: String(p.kode || '').trim().toUpperCase(),
    jenis: jenis,
    besar: jenis === 'persen' ? bulat_(p.besar, 'Potongan persen', 1, 100) : bulat_(p.besar, 'Potongan rupiah', 1, 100000000),
    package_id: String(p.package_id || ''),
    maks_pakai: bulat_(p.maks_pakai, 'Batas pemakaian', 0, 1000000),
    berlaku_sampai: String(p.berlaku_sampai || ''),
    status: pilih_(p.status, ['aktif', 'nonaktif'], 'Status')
  };
  if (!/^[A-Z0-9-]{3,20}$/.test(data.kode)) gagal_('INPUT', 'Kode promo 3 sampai 20 karakter: huruf, angka, atau tanda hubung.');
  if (data.berlaku_sampai && !/^\d{4}-\d{2}-\d{2}$/.test(data.berlaku_sampai)) gagal_('INPUT', 'Tanggal berakhir tidak valid.');
  return denganKunci_(function () {
    setupDatabase(); // membuat tab Promos dan kolom promo di Transactions kalau belum ada
    var k = data.package_id && paketAda_(data.package_id);
    var t = tabel_('Promos'), lama = t.cari('kode', data.kode);
    // Promo untuk paket yang kemudian dihapus tetap bisa disimpan, supaya bisa dinonaktifkan.
    if (data.package_id && !(lama && lama.package_id === data.package_id) && (!k || k.tipe !== 'member')) gagal_('INPUT', 'Promo hanya untuk paket kuota member.');
    if (lama) t.ubah(lama, data);
    else { data.created_at = iso_(new Date()); t.tambah([data]); }
    return { kode: data.kode };
  });
}

function adminHapusPromo_(b) {
  return denganKunci_(function () {
    var t = tabel_('Promos'), p = t.cari('kode', String(b.kode || '').trim().toUpperCase());
    if (!p) gagal_('PROMO', 'Kode promo tidak ditemukan.');
    t.hapus(p);
    return { terhapus: 1 };
  });
}

/**
 * Menghapus transaksi kuis gratis, sesi, dan nilai tamu yang lebih tua dari b.hari hari. Data member, transaksi
 * berbayar, dan ujian yang masih berjalan tidak disentuh. b.cek = hanya menghitung.
 */
function adminHapusTamu_(b) {
  var batas = Date.now() - bulat_(b.hari, 'Umur data', 1, 3650) * 86400000;
  return denganKunci_(function () {
    var tabel = { transaksi: tabel_('Transactions'), sesi: tabel_('Sessions'), hasil: tabel_('Results') }, berjalan = {}, hapus = {}, n = {};
    tabel.sesi.semua().forEach(function (s) {
      if (sesiBerjalan_(s)) berjalan[s.order_id] = true;
    });
    tabel.transaksi.semua().forEach(function (t) {
      if (t.tipe === 'guest' && !t.user_id && angka_(t.amount) === 0 && Date.parse(t.created_at) < batas && !berjalan[t.order_id]) hapus[t.order_id] = true;
    });
    var tamuLama = function (x) { return !x.user_id && punya_(hapus, x.order_id); };
    Object.keys(tabel).forEach(function (k) {
      n[k] = b.cek ? tabel[k].semua().filter(tamuLama).length : tabel[k].saring(function (x) { return !tamuLama(x); });
    });
    return n;
  });
}

/**
 * Menghapus ujian yang sudah selesai: nilai, jawaban, dan sesinya. b.cek = hanya menghitung.
 * b.package_id kosong = semua kuis. b.peserta: semua, member, atau tamu. b.hari = hanya yang lebih lama, 0 = semua.
 * Ujian yang masih berjalan tidak pernah tersentuh. Pesanan berbayar tidak ikut terhapus.
 */
function adminHapusUjian_(b) {
  var hari = bulat_(b.hari, 'Umur data', 0, 3650), batas = Date.now() - hari * 86400000, paket = String(b.package_id || '');
  var peserta = pilih_(b.peserta, ['semua', 'member', 'tamu'], 'Peserta');
  var masuk = function (x, waktu) {
    return (!paket || x.package_id === paket) && (peserta === 'semua' || (peserta === 'member') === Boolean(x.user_id)) && (!hari || Date.parse(waktu) < batas);
  };
  return denganKunci_(function () {
    var hasil = tabel_('Results'), sesi = tabel_('Sessions'), trx = tabel_('Transactions'), selesai = {}, pesanan = {};
    var hapusHasil = function (r) { return masuk(r, r.waktu_selesai); };
    hasil.semua().filter(hapusHasil).forEach(function (r) { selesai[r.order_id] = true; });
    // Termasuk sesi yang waktunya habis tanpa dikirim, dan yang nilainya sudah dihapus satu per satu.
    sesi.semua().forEach(function (s) {
      if (sesiBerjalan_(s)) delete selesai[s.order_id];
      else if (masuk(s, s.waktu_batas) && !punya_(selesai, s.order_id)) selesai[s.order_id] = true;
    });
    // Transaksi kuis gratis ikut dihapus. Kalau tertinggal, link lamanya membuka ujian baru karena sesinya sudah tidak ada.
    var gratis = function (t) { return t.tipe === 'guest' && !t.user_id && angka_(t.amount) === 0 && punya_(selesai, t.order_id); };
    trx.semua().forEach(function (t) { if (!gratis(t)) pesanan[t.order_id] = true; });
    var hapus = {
      hasil: hapusHasil, transaksi: gratis,
      sesi: function (s) { return punya_(selesai, s.order_id) && !sesiBerjalan_(s) && !punya_(pesanan, s.order_id); }
    }, tabel = { hasil: hasil, sesi: sesi, transaksi: trx }, n = {};
    Object.keys(tabel).forEach(function (k) {
      n[k] = b.cek ? tabel[k].semua().filter(hapus[k]).length : tabel[k].saring(function (x) { return !hapus[k](x); });
    });
    return n;
  });
}

/** Yang terbaru dulu, paling banyak maks. b.cari menjangkau semua baris, juga yang tidak muat di daftar terbaru. */
function daftarAdmin_(nama, b, maks, ubah, kolom, tampil) {
  var kata = String(b.cari || '').toLowerCase().split(/\s+/).filter(Boolean);
  var semua = tabel_(nama).semua().filter(tampil || function () { return true; }).reverse().map(ubah);
  if (kata.length) semua = semua.filter(function (o) {
    var teks = kolom.map(function (k) { return o[k]; }).join(' ').toLowerCase();
    return kata.every(function (x) { return teks.indexOf(x) >= 0; });
  });
  return semua.slice(0, maks);
}

function adminTransaksi_(b) {
  hapusTakDibayar_();
  var paket = petaPaket_();
  return daftarAdmin_('Transactions', b, 500, function (t) {
    var o = bersih_(t);
    o.nama_paket = (paket[t.package_id] || {}).nama_paket || t.package_id;
    delete o.snap_token;
    return o;
  }, ['nama', 'email', 'no_wa', 'order_id', 'nama_paket', 'kode_promo'], function (t) { return !takDibayar_(t); });
}

/**
 * Pembayaran lewat transfer atau tunai yang uangnya sudah diterima admin, jadi langsung lunas. b.ref dibuat sekali
 * per formulir dan disimpan di snap_token, supaya kirim ulang saat jaringan putus tidak menambah kuota dua kali.
 */
function adminPesananManual_(b) {
  var amount = bulat_(b.amount, 'Nominal', 0, 100000000), ref = String(b.ref || '');
  if (!/^[\w-]{8,64}$/.test(ref)) gagal_('INPUT', 'Formulir tidak valid. Buka ulang formulir pesanan.');
  return denganKunci_(function () {
    var trx = tabel_('Transactions'), t = trx.cari('snap_token', 'manual-' + ref);
    if (!t) {
      var u = tabel_('Users').cari('user_id', b.user_id), p = paketAda_(b.package_id);
      if (!u) gagal_('MEMBER', 'Pilih member yang terdaftar.');
      if (!p || p.tipe !== 'member') gagal_('PAKET', 'Pilih paket kuota member.');
      var id = nomorOrder_();
      trx.tambah([{
        order_id: id, tipe: p.tipe, user_id: u.user_id, nama: u.nama, email: u.email, no_wa: u.no_wa, package_id: p.package_id,
        amount: amount, status: 'pending', snap_token: 'manual-' + ref, access_token: '', created_at: iso_(new Date()), metode: 'manual'
      }]);
      t = trx.cari('order_id', id);
    }
    if (t.user_id !== String(b.user_id) || t.package_id !== String(b.package_id) || angka_(t.amount) !== amount) {
      gagal_('TRANSAKSI', 'Pesanan dari formulir ini sudah tersimpan untuk ' + t.nama + '. Tutup lalu buka formulir baru.');
    }
    if (t.status !== 'paid') lunasiMember_(t);
    return { order_id: t.order_id, kuota_tryout: angka_((tabel_('Users').cari('user_id', t.user_id) || {}).kuota_tryout) };
  });
}

/** Hanya data pembeli. Status, nominal, dan paket tidak bisa diubah: lunas hanya lewat webhook, Midtrans, atau persetujuan QRIS. */
function adminUbahTransaksi_(b) {
  var data = { nama: teks_(b.nama, 'Nama', 2, 100), email: email_(b.email, false), no_wa: wa_(b.no_wa) };
  return denganKunci_(function () {
    var trx = tabel_('Transactions');
    trx.ubah(cariWajib_(trx, 'order_id', b.order_id, 'TRANSAKSI', 'Transaksi tidak ditemukan.'), data);
    return { order_id: String(b.order_id) };
  });
}

/** Kuota member sengaja tidak disentuh. */
function adminHapusTransaksi_(b) {
  return denganKunci_(function () {
    var trx = tabel_('Transactions');
    trx.hapus(cariWajib_(trx, 'order_id', b.order_id, 'TRANSAKSI', 'Transaksi tidak ditemukan.'));
    return { terhapus: 1 };
  });
}

function cariWajib_(t, kolom, nilai, kode, pesan) {
  var o = t.cari(kolom, nilai);
  if (!o) gagal_(kode, pesan);
  return o;
}

function adminSinkronTransaksi_(b) {
  var id = String(b.order_id || '');
  var t = tabel_('Transactions').cari('order_id', id);
  if (!t || t.metode) gagal_('TRANSAKSI', 'Transaksi Midtrans tidak ditemukan.');
  sinkronkan_(id);
  return { status: tabel_('Transactions').cari('order_id', id).status };
}

function adminHasil_(b) {
  var paket = petaPaket_();
  return daftarAdmin_('Results', b, 1000, function (r) {
    return Object.assign(hasilPublik_(r, paket[r.package_id]), { diubah: r.diubah });
  }, ['nama', 'nama_paket', 'status_lulus']);
}

function adminUbahHasil_(b) {
  var nama = teks_(b.nama, 'Nama', 2, 100);
  var skor = { TWK: bulat_(b.skor_twk, 'Nilai TWK', 0, 1000), TIU: bulat_(b.skor_tiu, 'Nilai TIU', 0, 1000), TKP: bulat_(b.skor_tkp, 'Nilai TKP', 0, 1000) };
  return denganKunci_(function () {
    var t = tabel_('Results'), r = cariWajib_(t, 'result_id', b.result_id, 'HASIL', 'Nilai tidak ditemukan.');
    var sama = KATEGORI.every(function (k) { return angka_(r['skor_' + k.toLowerCase()]) === skor[k]; });
    // Ganti nama saja tidak dihitung sebagai nilai yang diubah tangan.
    t.ubah(r, sama ? { nama: nama } : Object.assign({ nama: nama, diubah: iso_(new Date()) }, kolomNilai_(skor, kkmWajib_(r, petaPaket_()))));
    return { status_lulus: r.status_lulus, total_skor: angka_(r.total_skor) };
  });
}

function kkmWajib_(r, paket) {
  return kkm_(r, paket[r.package_id]) || gagal_('PAKET', 'Passing Grade nilai ini tidak diketahui karena paketnya sudah tidak ada di database.');
}

function adminHapusHasil_(b) {
  return denganKunci_(function () {
    var t = tabel_('Results');
    t.hapus(cariWajib_(t, 'result_id', b.result_id, 'HASIL', 'Nilai tidak ditemukan.'));
    return { terhapus: 1 };
  });
}

/**
 * Menilai ulang jawaban tersimpan dengan kunci terbaru, memakai KKM yang tercatat di hasilnya.
 * b.result_id = satu nilai, juga yang pernah diubah tangan. b.package_id = semua nilai paket itu, kecuali yang diubah
 * tangan. Nilai yang soal terjawabnya sudah dihapus tidak disentuh, karena skornya pasti turun tanpa sebab.
 */
function adminHitungUlang_(b) {
  return denganKunci_(function () {
    var t = tabel_('Results'), paket = petaPaket_(), soal = {}, n = { dihitung: 0, berubah: 0, dilewati: 0 };
    var daftar = b.result_id ? [cariWajib_(t, 'result_id', b.result_id, 'HASIL', 'Nilai tidak ditemukan.')]
      : t.semua().filter(function (r) { return r.package_id === String(b.package_id || ''); });
    if (!daftar.length) gagal_('HASIL', 'Belum ada nilai untuk paket ini.');
    daftar.forEach(function (r) {
      var isi = soal[r.package_id] = soal[r.package_id] || soalPaket_(r.package_id);
      var jawaban = jawabanTersimpan_(r, isi);
      if (!jawaban || (!b.result_id && r.diubah)) { n.dilewati++; return; }
      var baru = Object.assign({ diubah: '' }, kolomNilai_(hitungSkor_(isi, jawaban), kkmWajib_(r, paket)));
      n.dihitung++;
      if (KATEGORI.some(function (k) { k = 'skor_' + k.toLowerCase(); return angka_(r[k]) !== baru[k]; }) || r.status_lulus !== baru.status_lulus) n.berubah++;
      else if (!r.diubah) return; // tidak ada yang perlu ditulis
      t.ubah(r, baru);
    });
    if (b.result_id && n.dilewati) gagal_('SOAL', 'Tidak bisa dihitung ulang: sebagian soal yang dijawab peserta ini sudah dihapus.');
    return n;
  });
}

/** null kalau jawabannya tidak tersimpan, atau salah satu soal yang dijawab sudah tidak ada. */
function jawabanTersimpan_(r, soal) {
  var ada = {}, jawaban;
  try { jawaban = JSON.parse(r.jawaban_json); } catch (err) { return null; }
  soal.forEach(function (q) { ada[q.question_id] = true; });
  return jawaban && Object.keys(jawaban).every(function (id) { return punya_(ada, id); }) ? jawaban : null;
}

// ---------- member ----------

/** Hash password tidak pernah ikut terkirim. */
function adminMember_(b) {
  return daftarAdmin_('Users', b, 1000, function (u) {
    var o = bersih_(u);
    delete o.password_hash;
    return o;
  }, ['nama', 'email', 'no_wa']);
}

/**
 * Tanpa user_id = member baru, password wajib. Saat mengubah, kuota_tryout boleh tidak dikirim (tidak disentuh), dan
 * kuota_awal adalah kuota yang dilihat admin: kalau sudah berubah, misalnya karena pembelian, perubahannya ditolak.
 */
function adminSimpanMember_(b) {
  var m = b.member || {}, baru = !m.user_id;
  var data = { nama: teks_(m.nama, 'Nama', 2, 100), email: email_(m.email, true), no_wa: wa_(m.no_wa) };
  if (baru || m.kuota_tryout !== undefined) data.kuota_tryout = bulat_(m.kuota_tryout, 'Kuota', 0, 100000);
  if (baru) data.password_hash = hashSandi_(sandiBaru_(m.password));
  return denganKunci_(function () {
    var t = tabel_('Users'), u = baru ? null : cariWajib_(t, 'user_id', m.user_id, 'MEMBER', 'Member tidak ditemukan.');
    var sama = t.cari('email', data.email);
    if (sama && (baru || sama.user_id !== u.user_id)) gagal_('EMAIL', 'Email ini sudah dipakai member lain.');
    if (baru) {
      Object.assign(data, { user_id: 'USR-' + acak_(12), paket_aktif: '', created_at: iso_(new Date()) });
      t.tambah([data]);
      return { user_id: data.user_id };
    }
    if (data.kuota_tryout !== undefined && Number(m.kuota_awal) !== angka_(u.kuota_tryout)) {
      gagal_('KUOTA', 'Kuota member ini baru saja berubah menjadi ' + angka_(u.kuota_tryout) + '. Tutup formulir, muat ulang, lalu ubah lagi.');
    }
    t.ubah(u, data);
    return { user_id: u.user_id };
  });
}

function adminSandiMember_(b) {
  var hash = hashSandi_(sandiBaru_(b.password));
  var email = denganKunci_(function () {
    var t = tabel_('Users'), u = cariWajib_(t, 'user_id', b.user_id, 'MEMBER', 'Member tidak ditemukan.');
    t.ubah(u, { password_hash: hash });
    hapusReset_(u.user_id);
    return u.email;
  });
  CacheService.getScriptCache().remove(kunciGagal_('m:' + email)); // blokir karena salah password ikut dibuka
  return { tersimpan: true };
}

/** Transaksi dan nilainya tetap tersimpan sebagai catatan admin. */
function adminHapusMember_(b) {
  return denganKunci_(function () {
    var t = tabel_('Users'), u = cariWajib_(t, 'user_id', b.user_id, 'MEMBER', 'Member tidak ditemukan.');
    if (adaUjianBerjalan_('user_id', u.user_id)) gagal_('MEMBER', 'Member ini sedang mengerjakan ujian. Coba lagi setelah ujiannya selesai.');
    t.hapus(u);
    hapusReset_(u.user_id);
    return { terhapus: 1 };
  });
}

function adminSoal_(b) { return soalPaket_(String(b.package_id || '')).map(bersih_); }

/**
 * Input satuan maupun massal. Bentuk tiap soal:
 *   TWK/TIU: {kategori, pertanyaan, opsi:{A..E}, kunci:'B', pembahasan?, gambar_url?}
 *   TKP    : {kategori, pertanyaan, opsi:{A..E}, poin:{A..E: 1-5}, pembahasan?, gambar_url?}
 * Kalau ada satu saja yang salah, tidak ada yang disimpan.
 */
function adminImportSoal_(b) {
  var daftar = b.soal;
  if (!Array.isArray(daftar) || !daftar.length) gagal_('INPUT', 'Tidak ada soal untuk disimpan.');
  if (daftar.length > KONFIG.MAKS_IMPORT) gagal_('INPUT', 'Maksimal ' + KONFIG.MAKS_IMPORT + ' soal sekali import.');
  var salah = [];
  var hasil = daftar.map(function (s, i) {
    try {
      return soalKeBaris_(s, false);
    } catch (err) {
      if (!err.kode) throw err;
      salah.push('Soal ' + (i + 1) + ': ' + err.message);
    }
  });
  if (salah.length) gagal_('SOAL', salah.slice(0, 20).join('\n'));
  if (!paketAda_(b.package_id)) gagal_('PAKET', 'Paket tidak ditemukan.');
  // Unggah ke Drive di luar kunci. Kalau penyimpanan gagal, berkasnya dipindah ke sampah.
  var unggahan = [];
  try {
    hasil.forEach(function (h) { if (h.gambar) unggahan.push(h.baris.gambar_url = unggahGambar_(h.gambar)); });
    return denganKunci_(function () {
      if (!paketAda_(b.package_id)) gagal_('PAKET', 'Paket tidak ditemukan.');
      var baris = hasil.map(function (h) {
        h.baris.question_id = 'Q' + acak_(12);
        h.baris.package_id = b.package_id;
        return h.baris;
      });
      tabel_('Questions').tambah(baris);
      return { tersimpan: baris.length };
    });
  } catch (err) {
    buangGambar_(unggahan);
    throw err;
  }
}

/** b.soal.gambar: data URL = ganti, '' = hapus, tidak ada = gambar Drive lama dipertahankan selama gambar_url kosong. */
function adminUbahSoal_(b) {
  var s = b.soal || {}, lama = tabel_('Questions').cari('question_id', b.question_id);
  if (!lama) gagal_('SOAL', 'Soal tidak ditemukan.');
  var h = soalKeBaris_(s, Boolean(driveId_(lama.gambar_url)));
  var pertahankan = (s.gambar === undefined || s.gambar === null) && !h.baris.gambar_url;
  var baru = h.gambar ? unggahGambar_(h.gambar) : '', buang = [], hasil;
  try {
    hasil = denganKunci_(function () {
      var t = tabel_('Questions'), q = t.cari('question_id', b.question_id);
      if (!q) gagal_('SOAL', 'Soal tidak ditemukan.');
      h.baris.gambar_url = baru || (pertahankan && driveId_(q.gambar_url) ? q.gambar_url : h.baris.gambar_url);
      if (q.gambar_url !== h.baris.gambar_url) buang.push(q.gambar_url);
      t.ubah(q, h.baris);
      return { question_id: q.question_id };
    });
  } catch (err) {
    if (baru) buangGambar_([baru]);
    throw err;
  }
  buangGambar_(buang);
  return hasil;
}

/** b.question_ids untuk beberapa soal sekaligus, atau b.question_id untuk satu soal. */
/** b.daftar = [{ question_id, grup }], atau b.question_ids dengan satu b.grup. Grup kosong menghapus grupnya. */
function adminGrupSoal_(b) {
  var daftar = b.daftar || (Array.isArray(b.question_ids) ? b.question_ids.map(function (id) { return { question_id: id, grup: b.grup }; }) : null), peta = {};
  if (!Array.isArray(daftar) || !daftar.length) gagal_('INPUT', 'Pilih soal yang akan diatur.');
  daftar.forEach(function (x) { peta[String(x.question_id)] = teks_(x.grup, 'Grup', 0, 60); });
  var n = denganKunci_(function () {
    return tabel_('Questions').ubahKolom('grup', function (q) { return punya_(peta, q.question_id) ? peta[q.question_id] : q.grup; });
  });
  return { diubah: n };
}

/** Salinan berdiri sendiri. Berkas gambarnya dipakai bersama, dan baru dibuang kalau tidak ada lagi soal yang memakainya. */
function adminSalinSoal_(b) {
  var pilih = {};
  if (!Array.isArray(b.question_ids) || !b.question_ids.length) gagal_('INPUT', 'Pilih soal yang akan disalin.');
  if (b.question_ids.length > KONFIG.MAKS_IMPORT) gagal_('INPUT', 'Maksimal ' + KONFIG.MAKS_IMPORT + ' soal sekali salin.');
  b.question_ids.forEach(function (id) { pilih[String(id)] = true; });
  return denganKunci_(function () {
    var paket = paketAda_(b.package_id), t = tabel_('Questions');
    if (!paket || paket.tipe === 'member') gagal_('PAKET', 'Kuis tujuan tidak ditemukan.');
    var baris = t.semua().filter(function (q) { return punya_(pilih, q.question_id); }).map(function (q) {
      return Object.assign(bersih_(q), { question_id: 'Q' + acak_(12), package_id: paket.package_id });
    });
    if (!baris.length) gagal_('SOAL', 'Soal tidak ditemukan.');
    t.tambah(baris);
    return { tersalin: baris.length };
  });
}

function adminHapusSoal_(b) {
  var daftar = b.question_ids === undefined ? [b.question_id] : b.question_ids, buang = {}, gambar = [];
  if (!Array.isArray(daftar) || !daftar.length) gagal_('INPUT', 'Pilih soal yang akan dihapus.');
  daftar.forEach(function (id) { buang[String(id)] = true; });
  var n = denganKunci_(function () {
    return tabel_('Questions').saring(function (q) {
      if (!punya_(buang, q.question_id)) return true;
      gambar.push(q.gambar_url);
      return false;
    });
  });
  if (!n) gagal_('SOAL', 'Soal tidak ditemukan.');
  buangGambar_(gambar);
  return { terhapus: n };
}

/**
 * Memeriksa satu soal dari admin. @return {baris, gambar}: gambar = {tipe, bytes} kalau ada unggahan baru.
 * Soal yang bergambar (unggahan, https, atau gambar lama yang dipertahankan) boleh punya teks opsi kosong.
 */
function soalKeBaris_(s, adaGambarLama) {
  s = s || {};
  var mentah = s.gambar === undefined || s.gambar === null ? null : String(s.gambar);
  var gambar = mentah ? jenisGambar_(mentah) : null;
  if (mentah && !gambar) gagal_('INPUT', 'Gambar soal harus berkas JPG, PNG, atau WebP yang sah, paling besar 1 MB.');
  var r = {
    kategori: pilih_(s.kategori, KATEGORI, 'Kategori'),
    pertanyaan: teks_(s.pertanyaan, 'Pertanyaan', 1, 10000),
    gambar_url: teks_(s.gambar_url, 'URL gambar', 0, 1000),
    pembahasan: teks_(s.pembahasan, 'Pembahasan', 0, 10000)
  };
  if (s.grup !== undefined) r.grup = teks_(s.grup, 'Grup', 0, 60);
  // Hanya https dari browser. "drive:ID" hanya ditulis server, supaya browser tidak bisa menunjuk berkas Drive lain.
  if (r.gambar_url && !/^https:\/\//i.test(r.gambar_url)) gagal_('INPUT', 'URL gambar harus diawali https://');
  if (gambar) r.gambar_url = '';
  var adaGambar = Boolean(gambar || r.gambar_url || (mentah === null && adaGambarLama));
  var kunci = String(s.kunci || '').toLowerCase();
  if (r.kategori !== 'TKP' && HURUF.indexOf(kunci) < 0) gagal_('INPUT', 'Kunci jawaban harus A sampai E.');
  HURUF.forEach(function (h) {
    var H = h.toUpperCase();
    r['opsi_' + h] = teks_((s.opsi || {})[H], 'Opsi ' + H, adaGambar ? 0 : 1, 5000);
    r['poin_' + h] = r.kategori === 'TKP' ? bulat_((s.poin || {})[H], 'Bobot opsi ' + H, 1, 5) : (h === kunci ? 5 : 0);
  });
  return { baris: r, gambar: gambar };
}

// ============================================================================
// GAMBAR SOAL DI GOOGLE DRIVE
// Izin drive.file: skrip hanya bisa membuka berkas yang dibuatnya sendiri. Berkas tidak pernah dibagikan;
// peserta menerima isinya lewat server. Semua panggilan Drive di luar denganKunci_.
// ============================================================================

/** @return {{tipe, bytes}|null} hanya kalau isi berkas benar-benar JPEG, PNG, atau WebP sesuai tipe yang disebut. */
function jenisGambar_(dataUrl) {
  if (dataUrl.length > KONFIG.MAKS_GAMBAR) return null;
  var m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+\/]+=*)$/.exec(dataUrl);
  if (!m) return null;
  var bytes;
  try { bytes = Utilities.base64Decode(m[2]); } catch (err) { return null; }
  return jenisBytes_(bytes) === m[1] ? { tipe: m[1], bytes: bytes } : null;
}

/** Tipe dari tanda tangan awal berkas. SVG dan lainnya tidak dikenali. */
function jenisBytes_(b) {
  var h = function (i) { return b[i] & 255; }, teks = function (i) { return String.fromCharCode(h(i), h(i + 1), h(i + 2), h(i + 3)); };
  if (h(0) === 0x89 && teks(1).slice(0, 3) === 'PNG') return 'image/png';
  if (h(0) === 0xFF && h(1) === 0xD8 && h(2) === 0xFF) return 'image/jpeg';
  if (teks(0) === 'RIFF' && teks(8) === 'WEBP') return 'image/webp';
  return null;
}

function driveId_(url) {
  var m = /^drive:([\w-]{10,})$/.exec(String(url || ''));
  return m ? m[1] : '';
}

/** Folder "Gambar Soal Tryout CPNS" dibuat sekali, ID-nya dicatat di Script Properties. */
function folderGambar_() {
  var id = prop_('FOLDER_GAMBAR_ID');
  if (!id) {
    id = Drive.Files.create({ name: 'Gambar Soal Tryout CPNS', mimeType: 'application/vnd.google-apps.folder' }, null, { fields: 'id' }).id;
    PropertiesService.getScriptProperties().setProperty('FOLDER_GAMBAR_ID', id);
  }
  return id;
}

/** @return {string} "drive:ID" untuk kolom gambar_url */
function unggahGambar_(g) {
  var nama = 'soal-' + acak_(12) + '.' + g.tipe.split('/')[1];
  var f = Drive.Files.create({ name: nama, mimeType: g.tipe, parents: [folderGambar_()] }, Utilities.newBlob(g.bytes, g.tipe, nama), { fields: 'id' });
  return 'drive:' + f.id;
}

/** Memindah berkas ke sampah Drive (bisa dipulihkan 30 hari), kecuali masih dipakai soal lain. */
function buangGambar_(daftar) {
  var dipakai = {};
  tabel_('Questions').semua().forEach(function (q) { dipakai[q.gambar_url] = true; });
  daftar.forEach(function (url) {
    if (!driveId_(url) || dipakai[url]) return;
    try { Drive.Files.update({ trashed: true }, driveId_(url)); } catch (err) { console.warn('Gagal membuang ' + url + ': ' + err); }
  });
}

function unduhGambar_(url) {
  var id = driveId_(url);
  if (!id) gagal_('GAMBAR', 'Soal ini tidak memiliki gambar.');
  var res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media', {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
  });
  var bytes = res.getResponseCode() === 200 ? res.getContent() : [], tipe = jenisBytes_(bytes);
  if (!tipe) {
    console.error('Gambar ' + id + ' gagal diunduh, HTTP ' + res.getResponseCode());
    gagal_('GAMBAR', 'Gambar soal belum dapat dimuat. Silakan coba lagi.');
  }
  return { gambar: 'data:' + tipe + ';base64,' + Utilities.base64Encode(bytes) };
}

// ============================================================================
// AKSES DATA
// ============================================================================

var database_ = null; // dibuka sekali per request, openById cukup lambat

function bukaDatabase_() {
  if (!database_) database_ = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  return database_;
}

/** Satu-satunya jalan baca/tulis sheet. ubah() dan hapus() hanya boleh di dalam denganKunci_. */
function tabel_(nama) {
  var sheet = bukaDatabase_().getSheetByName(nama);
  if (!sheet) throw new Error('Tab ' + nama + ' belum ada. Jalankan setupDatabase().');
  var kolom = SKEMA[nama];

  function semua() {
    var n = sheet.getLastRow() - 1;
    if (n < 1) return [];
    return sheet.getRange(2, 1, n, kolom.length).getValues().map(function (nilai, i) {
      var o = { _baris: i + 2 };
      kolom.forEach(function (k, j) {
        var v = nilai[j];
        o[k] = v instanceof Date ? iso_(v) : (typeof v === 'number' ? String(v) : String(v).trim());
      });
      return o;
    }).filter(function (o) { return o[kolom[0]] !== ''; });
  }

  return {
    semua: semua,
    cari: function (k, v) {
      if (v === undefined || v === null || v === '') return null;
      v = String(v);
      return semua().filter(function (o) { return o[k] === v; })[0] || null;
    },
    tambah: function (daftar) {
      var isi = daftar.map(function (o) { return kolom.map(function (k) { return sel_(o[k]); }); });
      sheet.getRange(sheet.getLastRow() + 1, 1, isi.length, kolom.length).setValues(isi);
    },
    ubah: function (o, perubahan) {
      Object.keys(perubahan).forEach(function (k) { o[k] = perubahan[k]; });
      sheet.getRange(o._baris, 1, 1, kolom.length).setValues([baris(o)]);
    },
    hapus: function (o) { sheet.deleteRow(o._baris); },
    /** Menulis satu kolom sekaligus. nilai(o) = isi barunya. Harus di dalam denganKunci_. @return jumlah baris yang berubah */
    ubahKolom: function (k, nilai) {
      var n = sheet.getLastRow() - 1, letak = kolom.indexOf(k) + 1, berubah = 0;
      if (n < 1) return 0;
      var isi = sheet.getRange(2, letak, n, 1).getValues().map(function (x) { return [sel_(x[0] === '' ? '' : String(x[0]))]; });
      semua().forEach(function (o) {
        var baru = nilai(o);
        if (baru === o[k]) return;
        isi[o._baris - 2] = [sel_(baru)];
        berubah++;
      });
      if (berubah) sheet.getRange(2, letak, n, 1).setValues(isi);
      return berubah;
    },
    /** Menyisakan baris yang lolos simpan(o) dengan sekali tulis, jauh lebih cepat dari hapus() berulang. @return jumlah terhapus */
    saring: function (simpan) {
      var data = semua(), tetap = data.filter(simpan), n = sheet.getLastRow() - 1;
      if (tetap.length === data.length) return 0;
      if (tetap.length) sheet.getRange(2, 1, tetap.length, kolom.length).setValues(tetap.map(baris));
      // Sheets menolak menghapus semua baris yang tidak dibekukan, jadi sisakan satu baris kosong.
      if (sheet.getMaxRows() === n + 1) sheet.insertRowsAfter(n + 1, 1);
      sheet.deleteRows(2 + tetap.length, n - tetap.length);
      return data.length - tetap.length;
    }
  };

  function baris(o) {
    return kolom.map(function (k) { return sel_(KOLOM_ANGKA[k] && o[k] !== '' ? Number(o[k]) : o[k]); });
  }
}

var KOLOM_ANGKA = {};
['kuota_tryout', 'harga', 'jumlah_kuota', 'durasi_menit', 'passing_twk', 'passing_tiu', 'passing_tkp', 'amount',
  'poin_a', 'poin_b', 'poin_c', 'poin_d', 'poin_e', 'skor_twk', 'skor_tiu', 'skor_tkp', 'total_skor', 'kkm_twk', 'kkm_tiu', 'kkm_tkp', 'potongan', 'besar', 'maks_pakai'].forEach(function (k) { KOLOM_ANGKA[k] = true; });

/**
 * Teks diberi awalan apostrof supaya disimpan apa adanya. Tanpa ini "=IMPORTXML(..)"
 * dari input user jadi rumus, "0812.." kehilangan nol, dan opsi "1/2" jadi tanggal.
 */
function sel_(v) {
  if (v === undefined || v === null || v === '') return '';
  return typeof v === 'number' ? v : "'" + v;
}

function denganKunci_(fn) {
  var kunci = LockService.getScriptLock();
  if (!kunci.tryLock(20000)) gagal_('SIBUK', 'Server sedang ramai. Coba lagi beberapa detik.');
  try {
    var hasil = fn();
    SpreadsheetApp.flush(); // tulis dulu sebelum kunci dilepas
    return hasil;
  } finally {
    kunci.releaseLock();
  }
}

// ============================================================================
// TOKEN & PASSWORD
// ============================================================================

function buatToken_(sub, peran, jam) {
  var isi = Utilities.base64EncodeWebSafe(JSON.stringify({ sub: sub, peran: peran, exp: Date.now() + jam * 3600000 }));
  return isi + '.' + hmac_(isi, wajibProp_('TOKEN_SECRET'));
}

function bacaToken_(token, peran) {
  var b = String(token || '').split('.');
  if (b.length === 2 && samaAman_(b[1], hmac_(b[0], wajibProp_('TOKEN_SECRET')))) {
    var isi = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b[0])).getDataAsString());
    if (isi.peran === peran && isi.exp > Date.now()) return isi.sub;
  }
  gagal_('LOGIN', 'Sesi berakhir. Silakan login lagi.');
}

function hashSandi_(sandi, garam) {
  garam = garam || acak_(32);
  var kunci = Utilities.newBlob(garam + wajibProp_('PASSWORD_PEPPER')).getBytes();
  var h = Utilities.newBlob(sandi).getBytes();
  for (var i = 0; i < KONFIG.ITERASI_HASH; i++) h = Utilities.computeHmacSha256Signature(h, kunci);
  return 'v1$' + garam + '$' + hex_(h);
}

function cocokSandi_(sandi, tersimpan) {
  var b = String(tersimpan).split('$');
  return b.length === 3 && samaAman_(hashSandi_(sandi, b[1]), tersimpan);
}

function kunciGagal_(siapa) { return 'gagal:' + hmac_(siapa, 'login'); }

function batasiLogin_(siapa, coba) {
  var cache = CacheService.getScriptCache();
  var kunci = kunciGagal_(siapa);
  var n = Number(cache.get(kunci) || 0);
  if (n >= KONFIG.MAKS_GAGAL_LOGIN) gagal_('BLOKIR', 'Terlalu banyak percobaan gagal. Coba lagi 15 menit lagi.');
  var hasil = coba();
  if (!hasil) {
    cache.put(kunci, String(n + 1), KONFIG.BLOKIR_LOGIN_DETIK);
    gagal_('LOGIN', 'Email/username atau password salah.');
  }
  cache.remove(kunci);
  return hasil;
}

function hmac_(teks, kunci) { return hex_(Utilities.computeHmacSha256Signature(teks, kunci)); }

function hex_(bytes) {
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

/** Hex acak sepanjang n karakter, bersumber dari UUID v4. */
function acak_(n) {
  var bahan = '';
  for (var i = 0; i < 4; i++) bahan += Utilities.getUuid();
  return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_512, bahan, Utilities.Charset.UTF_8)).slice(0, n);
}

function samaAman_(a, b) {
  a = String(a); b = String(b);
  var beda = a.length ^ b.length;
  for (var i = 0; i < a.length; i++) beda |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return beda === 0;
}

// ============================================================================
// VALIDASI & UTILITAS
// ============================================================================

function gagal_(kode, pesan) {
  var e = new Error(pesan);
  e.kode = kode;
  throw e;
}

function teks_(v, label, min, maks) {
  var s = v === undefined || v === null ? '' : String(v).trim();
  if (s.length < min) gagal_('INPUT', label + (min > 1 ? ' minimal ' + min + ' karakter.' : ' wajib diisi.'));
  if (s.length > maks) gagal_('INPUT', label + ' terlalu panjang.');
  return s;
}

function email_(v, wajib) {
  var s = teks_(v, 'Email', wajib ? 1 : 0, 150).toLowerCase();
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) gagal_('INPUT', 'Format email salah.');
  return s;
}

function wa_(v) {
  var s = String(v || '').replace(/[\s\-().]/g, '');
  if (s && !/^\+?\d{9,15}$/.test(s)) gagal_('INPUT', 'Format nomor WhatsApp salah.');
  return s;
}

/** Format wa.me: kode negara tanpa + dan tanpa nol di depan. */
function waInternasional_(v) {
  var s = wa_(v).replace(/^\+/, '').replace(/^0/, '62');
  return /^8\d{8,}$/.test(s) ? '62' + s : s;
}

function bulat_(v, label, min, maks) {
  var n = v === '' || v === null || v === undefined ? NaN : Number(v);
  if (n % 1 !== 0 || n < min || n > maks) gagal_('INPUT', label + ' harus angka bulat ' + min + ' sampai ' + maks + '.');
  return n;
}

function pilih_(v, daftar, label) {
  if (daftar.indexOf(v) < 0) gagal_('INPUT', label + ' harus salah satu dari: ' + daftar.join(', ') + '.');
  return v;
}

function angka_(v) { return Number(v) || 0; }
function aktif_(p) { return String(p.status).toLowerCase() === 'aktif'; }
function punya_(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }

function wajibProp_(k) {
  var v = prop_(k);
  if (!v) throw new Error('Script Property ' + k + ' belum diisi.');
  return v;
}

function iso_(d) { return Utilities.formatDate(d, KONFIG.ZONA, "yyyy-MM-dd'T'HH:mm:ssXXX"); }

function bersih_(o) {
  var c = {};
  Object.keys(o).forEach(function (k) {
    if (k !== '_baris') c[k] = KOLOM_ANGKA[k] ? angka_(o[k]) : o[k];
  });
  return c;
}

/** Termasuk paket yang sudah dihapus admin. */
function petaPaket_() {
  var m = {};
  tabel_('Packages').semua().forEach(function (p) { m[p.package_id] = p; });
  return m;
}
