/**
 * Aplikasi Absen Gus Farm — tahap 1.
 * Login nama + PIN 4 digit → menu: Absen, Lembur, Izin/Sakit, Pengajuan alat, Ganti PIN.
 *
 * Keputusan dasar: S4 (foto, lokasi, jam server; PIN bila perangkat dipakai bergantian),
 * S5 (sakit > 1 hari wajib foto surat dokter), S6 (pengajuan alat ke owner, dibeli lewat Gudang),
 * DT-5 (PIN per ABK), P9 langkah 3 (pengajuan lewat Aplikasi Absen).
 * Lembur dan pengajuan tercatat dengan status "menunggu"; owner yang memutuskan.
 *
 * Pertama kali: jalankan setup() sekali dari editor Apps Script.
 * PIN: pengelola sistem mengisi kolom pin_awal (4 digit) di sheet karyawan.
 * PIN langsung di-hash (pemicu edit) dan kolom pin_awal dikosongkan.
 */

const TZ = 'Asia/Jakarta';
const SH = { karyawan: 'karyawan', absensi: 'absensi', lembur: 'lembur', pengajuan: 'pengajuan', sesi: 'sesi' };
const HEADER = {
  karyawan: ['nama', 'aktif', 'pin_awal', 'pin_hash', 'pin_salt', 'gagal_login', 'kunci_sampai'],
  absensi: ['id', 'waktu_server', 'tanggal', 'jam', 'nama', 'jenis',
            'lat', 'lng', 'akurasi_m', 'status_lokasi', 'foto_url', 'perangkat'],
  lembur: ['id', 'waktu_server', 'nama', 'tanggal', 'jam_mulai', 'jam_selesai', 'durasi_jam',
           'alasan', 'foto_url', 'status', 'catatan_owner', 'diputus_waktu'],
  pengajuan: ['id', 'waktu_server', 'nama', 'jenis', 'tanggal_mulai', 'tanggal_selesai', 'jumlah_hari',
              'alasan', 'barang', 'jumlah_barang', 'foto_url', 'status', 'catatan_owner', 'diputus_waktu'],
  sesi: ['token_hash', 'nama', 'dibuat', 'terakhir', 'perangkat', 'aktif']
};
const JENIS_ABSEN = ['Masuk', 'Pulang'];
const JENIS_PENGAJUAN = ['izin', 'sakit', 'alat', 'lainnya'];
const STATUS = ['menunggu', 'disetujui', 'ditolak'];
const MAKS_FOTO_BYTE = 2 * 1024 * 1024;
const MAKS_GAGAL = 5;
const KUNCI_MENIT = 15;
const ITERASI_HASH = 1000;

/* ------------------------------------------------------------------ setup */

/** Sekali jalan (boleh diulang): Spreadsheet, sheet, folder foto, pemicu hash PIN. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  const ssId = props.getProperty('SPREADSHEET_ID');
  let ss = ssId ? SpreadsheetApp.openById(ssId) : null;
  if (!ss) {
    ss = SpreadsheetApp.create('Absen Gus Farm');
    props.setProperty('SPREADSHEET_ID', ss.getId());
  }
  Object.keys(SH).forEach(k => siapkanSheet_(ss, SH[k], HEADER[k]));
  const awal = ss.getSheets()[0];
  if (Object.values(SH).indexOf(awal.getName()) < 0 && awal.getLastRow() === 0) ss.deleteSheet(awal);

  // Pilihan status untuk owner
  const aturan = SpreadsheetApp.newDataValidation().requireValueInList(STATUS, true).build();
  [[SH.lembur, HEADER.lembur], [SH.pengajuan, HEADER.pengajuan]].forEach(([nama, h]) => {
    const kol = h.indexOf('status') + 1;
    ss.getSheetByName(nama).getRange(2, kol, 999, 1).setDataValidation(aturan);
  });
  const shK = ss.getSheetByName(SH.karyawan);
  shK.getRange(1, HEADER.karyawan.indexOf('pin_awal') + 1, shK.getMaxRows(), 1).setNumberFormat('@');
  shK.getRange('C1').setNote('Isi PIN 4 digit di sini. Otomatis di-hash dan dikosongkan.');

  if (!props.getProperty('FOLDER_FOTO_ID')) {
    props.setProperty('FOLDER_FOTO_ID', DriveApp.createFolder('Absen Gus Farm - Foto').getId());
  }

  const ada = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'saatEdit');
  if (!ada) ScriptApp.newTrigger('saatEdit').forSpreadsheet(ss).onEdit().create();

  hashSemuaPin();
  Logger.log('Spreadsheet: ' + ss.getUrl());
  Logger.log('Isi nama ABK di sheet "karyawan": aktif = TRUE, pin_awal = 4 digit.');
}

/** Lengkapi header: buat sheet bila belum ada, tambah kolom baru di kanan bila kurang. */
function siapkanSheet_(ss, nama, header) {
  let sh = ss.getSheetByName(nama);
  if (!sh) sh = ss.insertSheet(nama);
  if (sh.getLastRow() === 0) {
    sh.appendRow(header);
  } else {
    const ada = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
    header.forEach(h => { if (ada.indexOf(h) < 0) { ada.push(h); sh.getRange(1, ada.length).setValue(h); } });
  }
  sh.setFrozenRows(1);
  return sh;
}

/** Pemicu edit (dipasang setup): hash PIN yang baru diketik di kolom pin_awal. */
function saatEdit(e) {
  if (!e || e.range.getSheet().getName() !== SH.karyawan) return;
  hashSemuaPin();
}

/** Ubah semua pin_awal menjadi hash. Bisa juga dijalankan manual dari editor. */
function hashSemuaPin() {
  const t = tabel_(SH.karyawan);
  t.rows.forEach((r, i) => {
    let pin = r[t.k.pin_awal];
    if (typeof pin === 'number' && pin >= 0 && pin < 10000) pin = ('000' + pin).slice(-4); // 0123 terbaca 123
    pin = String(pin).trim();
    if (!pin) return;
    const baris = i + 2;
    if (!/^\d{4}$/.test(pin)) {
      t.sh.getRange(baris, t.k.pin_awal + 1).setValue('').setNote('PIN harus 4 angka. Isi ulang.');
      return;
    }
    const salt = Utilities.getUuid();
    t.sh.getRange(baris, t.k.pin_hash + 1).setValue(hashPin_(pin, salt));
    t.sh.getRange(baris, t.k.pin_salt + 1).setValue(salt);
    t.sh.getRange(baris, t.k.gagal_login + 1).setValue(0);
    t.sh.getRange(baris, t.k.kunci_sampai + 1).setValue('');
    t.sh.getRange(baris, t.k.pin_awal + 1).setValue('').clearNote();
  });
}

/* ---------------------------------------------------------------- bantuan */

function ss_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('Aplikasi belum disiapkan. Pengelola sistem perlu menjalankan setup().');
  return SpreadsheetApp.openById(id);
}

/** Baca sheet: { sh, k: {kolom: indeks}, rows } */
function tabel_(nama) {
  const sh = ss_().getSheetByName(nama);
  const lastCol = sh.getLastColumn(), lastRow = sh.getLastRow();
  const head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const k = {}; head.forEach((h, i) => { k[h] = i; });
  const rows = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];
  return { sh: sh, k: k, rows: rows, head: head };
}

/** Tambah baris sesuai urutan header sheet (aman bila kolom pernah ditambah). */
function tambahBaris_(nama, obj) {
  const t = tabel_(nama);
  t.sh.appendRow(t.head.map(h => (h in obj ? obj[h] : '')));
}

function sha256_(teks) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, teks, Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

/** Hash dengan awalan huruf supaya Sheets tidak pernah membacanya sebagai angka. */
function hashTeks_(teks) {
  return 'h' + sha256_(teks);
}

function hashPin_(pin, salt) {
  let h = salt + ':' + pin;
  for (let i = 0; i < ITERASI_HASH; i++) h = sha256_(salt + h);
  return 'h' + h;
}

function aktif_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }
function tgl_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function teks_(v, maks) { return String(v == null ? '' : v).trim().slice(0, maks); }

function angkaAtauKosong_(v, min, maks) {
  if (v === null || v === undefined || v === '') return '';
  const x = Number(v);
  return (isFinite(x) && x >= min && x <= maks) ? x : '';
}

/** Tanggal 'yyyy-MM-dd' → selisih hari dari hari ini (WIB). */
function selisihHari_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Tanggal tidak valid.');
  const a = new Date(s + 'T00:00:00Z'), b = new Date(tgl_(new Date()) + 'T00:00:00Z');
  return Math.round((a - b) / 86400000);
}

function simpanFoto_(base64, mime, namaFile) {
  if (!base64) return '';
  const bytes = Utilities.base64Decode(String(base64));
  if (bytes.length > MAKS_FOTO_BYTE) throw new Error('Foto terlalu besar.');
  const m = /^image\/(jpeg|png|webp)$/.test(mime) ? mime : 'image/jpeg';
  const folder = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_FOTO_ID'));
  return folder.createFile(Utilities.newBlob(bytes, m, namaFile)).getUrl();
}

function namaFile_(nama, jenis) {
  const d = new Date();
  return [tgl_(d), Utilities.formatDate(d, TZ, 'HHmmss'), nama.replace(/[^\w-]+/g, '_'), jenis].join('_') + '.jpg';
}

function denganKunci_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ------------------------------------------------------------------- web */

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Absen Gus Farm')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Daftar nama karyawan aktif (untuk layar login). */
function getKaryawan() {
  const t = tabel_(SH.karyawan);
  return t.rows.filter(r => teks_(r[t.k.nama], 80) && aktif_(r[t.k.aktif])).map(r => teks_(r[t.k.nama], 80));
}

/* ------------------------------------------------------------ login/sesi */

/** Login nama + PIN. Hasil: { token, nama } */
function masuk(nama, pin, perangkat) {
  nama = teks_(nama, 80); pin = teks_(pin, 10);
  return denganKunci_(() => {
    const t = tabel_(SH.karyawan);
    const i = t.rows.findIndex(r => teks_(r[t.k.nama], 80) === nama && aktif_(r[t.k.aktif]));
    if (i < 0) throw new Error('Nama tidak terdaftar.');
    const r = t.rows[i], baris = i + 2;
    if (!r[t.k.pin_hash]) throw new Error('PIN belum diatur. Hubungi pengelola.');
    const kunci = r[t.k.kunci_sampai];
    if (kunci && new Date(kunci) > new Date()) {
      const menit = Math.ceil((new Date(kunci) - new Date()) / 60000);
      throw new Error('Terlalu banyak salah PIN. Coba lagi ' + menit + ' menit lagi.');
    }
    if (hashPin_(pin, String(r[t.k.pin_salt])) !== String(r[t.k.pin_hash])) {
      const gagal = (Number(r[t.k.gagal_login]) || 0) + 1;
      t.sh.getRange(baris, t.k.gagal_login + 1).setValue(gagal >= MAKS_GAGAL ? 0 : gagal);
      if (gagal >= MAKS_GAGAL) {
        t.sh.getRange(baris, t.k.kunci_sampai + 1).setValue(new Date(Date.now() + KUNCI_MENIT * 60000));
        throw new Error('PIN salah ' + MAKS_GAGAL + ' kali. Dikunci ' + KUNCI_MENIT + ' menit.');
      }
      throw new Error('PIN salah. Sisa ' + (MAKS_GAGAL - gagal) + ' kali coba.');
    }
    t.sh.getRange(baris, t.k.gagal_login + 1).setValue(0);
    t.sh.getRange(baris, t.k.kunci_sampai + 1).setValue('');

    const token = Utilities.getUuid() + Utilities.getUuid();
    const sekarang = new Date();
    tambahBaris_(SH.sesi, { token_hash: hashTeks_(token), nama: nama, dibuat: sekarang, terakhir: sekarang,
                            perangkat: teks_(perangkat, 200), aktif: true });
    return { token: token, nama: nama };
  });
}

/** Token → nama. Sesi gugur bila dikeluarkan, dinonaktifkan, atau karyawan tidak aktif. */
function sesi_(token) {
  if (!token || typeof token !== 'string') throw new Error('SESI_HABIS');
  const h = hashTeks_(token);
  const t = tabel_(SH.sesi);
  const i = t.rows.findIndex(r => r[t.k.token_hash] === h && aktif_(r[t.k.aktif]));
  if (i < 0) throw new Error('SESI_HABIS');
  const nama = String(t.rows[i][t.k.nama]);
  if (getKaryawan().indexOf(nama) < 0) throw new Error('SESI_HABIS');
  t.sh.getRange(i + 2, t.k.terakhir + 1).setValue(new Date());
  return nama;
}

function keluar(token) {
  if (!token) return true;
  const h = hashTeks_(String(token));
  const t = tabel_(SH.sesi);
  t.rows.forEach((r, i) => { if (r[t.k.token_hash] === h) t.sh.getRange(i + 2, t.k.aktif + 1).setValue(false); });
  return true;
}

/** Data layar menu: nama, absen hari ini, pengajuan terakhir. */
function beranda(token) {
  const nama = sesi_(token);
  return { nama: nama, hariIni: statusHariIni_(nama), pengajuan: pengajuanSaya_(nama) };
}

function gantiPin(token, pinLama, pinBaru) {
  const nama = sesi_(token);
  pinLama = teks_(pinLama, 10); pinBaru = teks_(pinBaru, 10);
  if (!/^\d{4}$/.test(pinBaru)) throw new Error('PIN baru harus 4 angka.');
  if (pinBaru === pinLama) throw new Error('PIN baru sama dengan PIN lama.');
  return denganKunci_(() => {
    const t = tabel_(SH.karyawan);
    const i = t.rows.findIndex(r => teks_(r[t.k.nama], 80) === nama);
    const r = t.rows[i];
    if (hashPin_(pinLama, String(r[t.k.pin_salt])) !== String(r[t.k.pin_hash])) throw new Error('PIN lama salah.');
    const salt = Utilities.getUuid();
    t.sh.getRange(i + 2, t.k.pin_hash + 1).setValue(hashPin_(pinBaru, salt));
    t.sh.getRange(i + 2, t.k.pin_salt + 1).setValue(salt);
    // Keluarkan sesi lain milik orang ini; sesi sekarang tetap.
    const s = tabel_(SH.sesi), hSekarang = hashTeks_(token);
    s.rows.forEach((x, j) => {
      if (x[s.k.nama] === nama && x[s.k.token_hash] !== hSekarang && aktif_(x[s.k.aktif])) {
        s.sh.getRange(j + 2, s.k.aktif + 1).setValue(false);
      }
    });
    return true;
  });
}

/* ------------------------------------------------------------------ absen */

function statusHariIni_(nama) {
  const hasil = { Masuk: null, Pulang: null };
  const tgl = tgl_(new Date());
  const sh = ss_().getSheetByName(SH.absensi);
  const n = sh.getLastRow() - 1;
  if (n < 1) return hasil;
  const ambil = Math.min(n, 300);
  // Sheets bisa mengubah teks tanggal/jam menjadi nilai tanggal; baca keduanya.
  const rows = sh.getRange(sh.getLastRow() - ambil + 1, 1, ambil, HEADER.absensi.length).getValues();
  rows.forEach(r => {
    const t = r[2] instanceof Date ? tgl_(r[2]) : String(r[2]);
    if (t !== tgl || String(r[4]) !== nama || JENIS_ABSEN.indexOf(r[5]) < 0) return;
    hasil[r[5]] = r[1] instanceof Date ? Utilities.formatDate(r[1], TZ, 'HH:mm') : String(r[3]).slice(0, 5);
  });
  return hasil;
}

/** data = { jenis, fotoBase64, fotoMime, lat, lng, akurasi, perangkat }. Nama dari sesi, jam dari server. */
function kirimAbsen(token, data) {
  const nama = sesi_(token);
  data = data || {};
  const jenis = String(data.jenis || '');
  if (JENIS_ABSEN.indexOf(jenis) < 0) throw new Error('Jenis absen tidak dikenal.');
  if (!data.fotoBase64) throw new Error('Foto wajah wajib.');
  const lat = angkaAtauKosong_(data.lat, -90, 90);
  const lng = angkaAtauKosong_(data.lng, -180, 180);
  const akurasi = angkaAtauKosong_(data.akurasi, 0, 100000);
  const statusLokasi = (lat === '' || lng === '') ? 'lokasi tidak terbaca' : 'ok';

  return denganKunci_(() => {
    const sekarang = new Date();
    const jam = Utilities.formatDate(sekarang, TZ, 'HH:mm:ss');
    const url = simpanFoto_(data.fotoBase64, data.fotoMime, namaFile_(nama, jenis));
    tambahBaris_(SH.absensi, {
      id: Utilities.getUuid(), waktu_server: sekarang, tanggal: tgl_(sekarang), jam: jam, nama: nama, jenis: jenis,
      lat: lat, lng: lng, akurasi_m: akurasi, status_lokasi: statusLokasi, foto_url: url,
      perangkat: teks_(data.perangkat, 200)
    });
    return { ok: true, jam: jam.slice(0, 5), statusLokasi: statusLokasi };
  });
}

/* ----------------------------------------------------------------- lembur */

/** data = { tanggal, mulai 'HH:mm', selesai 'HH:mm', alasan, fotoBase64?, fotoMime? } */
function kirimLembur(token, data) {
  const nama = sesi_(token);
  data = data || {};
  const tanggal = teks_(data.tanggal, 10);
  const beda = selisihHari_(tanggal);
  if (beda > 0) throw new Error('Lembur dicatat setelah dikerjakan, bukan untuk tanggal yang akan datang.');
  if (beda < -7) throw new Error('Lembur lebih dari 7 hari lalu tidak bisa dicatat di aplikasi. Hubungi owner.');
  const mulai = teks_(data.mulai, 5), selesai = teks_(data.selesai, 5);
  if (!/^\d{2}:\d{2}$/.test(mulai) || !/^\d{2}:\d{2}$/.test(selesai)) throw new Error('Jam mulai dan selesai wajib.');
  const menit = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  let durasi = menit(selesai) - menit(mulai);
  if (durasi <= 0) durasi += 24 * 60; // lewat tengah malam
  if (durasi > 12 * 60) throw new Error('Lembur lebih dari 12 jam. Periksa jamnya.');
  const alasan = teks_(data.alasan, 500);
  if (alasan.length < 3) throw new Error('Tulis pekerjaan lemburnya.');

  return denganKunci_(() => {
    const url = simpanFoto_(data.fotoBase64, data.fotoMime, namaFile_(nama, 'lembur'));
    tambahBaris_(SH.lembur, {
      id: Utilities.getUuid(), waktu_server: new Date(), nama: nama, tanggal: tanggal,
      jam_mulai: mulai, jam_selesai: selesai, durasi_jam: Math.round(durasi / 6) / 10,
      alasan: alasan, foto_url: url, status: 'menunggu'
    });
    return { ok: true, durasiJam: Math.round(durasi / 6) / 10 };
  });
}

/* -------------------------------------------------------------- pengajuan */

/**
 * data = { jenis: izin|sakit|alat|lainnya, tanggalMulai, tanggalSelesai, alasan, barang, jumlahBarang, fotoBase64?, fotoMime? }
 */
function kirimPengajuan(token, data) {
  const nama = sesi_(token);
  data = data || {};
  const jenis = String(data.jenis || '');
  if (JENIS_PENGAJUAN.indexOf(jenis) < 0) throw new Error('Jenis pengajuan tidak dikenal.');
  const alasan = teks_(data.alasan, 500);
  const baris = { id: Utilities.getUuid(), waktu_server: new Date(), nama: nama, jenis: jenis,
                  alasan: alasan, status: 'menunggu' };

  if (jenis === 'izin' || jenis === 'sakit') {
    const mulai = teks_(data.tanggalMulai, 10), selesai = teks_(data.tanggalSelesai, 10) || mulai;
    const a = selisihHari_(mulai), b = selisihHari_(selesai);
    if (b < a) throw new Error('Tanggal selesai sebelum tanggal mulai.');
    if (a < -7) throw new Error('Tanggal mulai lebih dari 7 hari lalu. Hubungi owner.');
    if (a > 60) throw new Error('Tanggal terlalu jauh (maks. 60 hari ke depan).');
    const hari = b - a + 1;
    if (hari > 14) throw new Error('Lebih dari 14 hari. Hubungi owner langsung.');
    if (jenis === 'sakit' && hari > 1 && !data.fotoBase64) throw new Error('Sakit lebih dari 1 hari wajib foto surat dokter.');
    if (alasan.length < 3) throw new Error('Tulis alasannya.');
    Object.assign(baris, { tanggal_mulai: mulai, tanggal_selesai: selesai, jumlah_hari: hari });
  } else if (jenis === 'alat') {
    const barang = teks_(data.barang, 200);
    if (barang.length < 2) throw new Error('Tulis nama barangnya.');
    const jml = angkaAtauKosong_(data.jumlahBarang, 1, 10000);
    if (jml === '') throw new Error('Jumlah barang tidak valid.');
    if (alasan.length < 3) throw new Error('Tulis untuk apa barangnya.');
    Object.assign(baris, { barang: barang, jumlah_barang: jml, tanggal_mulai: tgl_(new Date()) });
  } else {
    if (alasan.length < 3) throw new Error('Tulis isi pengajuannya.');
    baris.tanggal_mulai = tgl_(new Date());
  }

  return denganKunci_(() => {
    baris.foto_url = simpanFoto_(data.fotoBase64, data.fotoMime, namaFile_(nama, jenis));
    tambahBaris_(SH.pengajuan, baris);
    return { ok: true };
  });
}

/** 5 pengajuan dan lembur terakhir milik sendiri, terbaru dulu. */
function pengajuanSaya_(nama) {
  const hasil = [];
  const p = tabel_(SH.pengajuan);
  p.rows.forEach(r => {
    if (r[p.k.nama] !== nama) return;
    const jenis = String(r[p.k.jenis]);
    const ket = jenis === 'alat' ? r[p.k.barang] + ' (' + r[p.k.jumlah_barang] + ')'
              : (jenis === 'izin' || jenis === 'sakit') ? r[p.k.jumlah_hari] + ' hari' : teks_(r[p.k.alasan], 40);
    hasil.push({ waktu: new Date(r[p.k.waktu_server]).getTime(), jenis: jenis, ket: String(ket),
                 status: String(r[p.k.status] || 'menunggu'), catatan: teks_(r[p.k.catatan_owner], 200) });
  });
  const l = tabel_(SH.lembur);
  l.rows.forEach(r => {
    if (r[l.k.nama] !== nama) return;
    hasil.push({ waktu: new Date(r[l.k.waktu_server]).getTime(), jenis: 'lembur', ket: r[l.k.durasi_jam] + ' jam',
                 status: String(r[l.k.status] || 'menunggu'), catatan: teks_(r[l.k.catatan_owner], 200) });
  });
  hasil.sort((a, b) => b.waktu - a.waktu);
  return hasil.slice(0, 5).map(x => {
    x.tanggal = Utilities.formatDate(new Date(x.waktu), TZ, 'd/M'); delete x.waktu; return x;
  });
}
