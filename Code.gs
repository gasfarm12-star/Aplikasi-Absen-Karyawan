/**
 * Aplikasi Absen Gus Farm — tahap 1 (versi simpel).
 * Pilih nama → Masuk/Pulang → foto wajah → lokasi (bila terbaca) → jam server.
 * Keputusan dasar: S4 (foto, lokasi, jam server; lokasi gagal tetap masuk dengan tanda),
 * AP1 (aplikasi absen terpisah). PIN ditunda (arahan pengelola sistem 18 Des 2026).
 *
 * Pertama kali: jalankan setup() sekali dari editor Apps Script.
 */

const TZ = 'Asia/Jakarta';
const SHEET_KARYAWAN = 'karyawan';
const SHEET_ABSENSI = 'absensi';
const HEADER_KARYAWAN = ['nama', 'aktif'];
const HEADER_ABSENSI = [
  'id', 'waktu_server', 'tanggal', 'jam', 'nama', 'jenis',
  'lat', 'lng', 'akurasi_m', 'status_lokasi', 'foto_url', 'perangkat'
];
const JENIS = ['Masuk', 'Pulang'];
const MAKS_FOTO_BYTE = 2 * 1024 * 1024; // 2 MB setelah kompres di HP

/** Sekali jalan: buat Spreadsheet, sheet, dan folder foto; simpan ID di Script Properties. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let ssId = props.getProperty('SPREADSHEET_ID');
  let ss = ssId ? SpreadsheetApp.openById(ssId) : null;
  if (!ss) {
    ss = SpreadsheetApp.create('Absen Gus Farm');
    props.setProperty('SPREADSHEET_ID', ss.getId());
  }
  siapkanSheet_(ss, SHEET_KARYAWAN, HEADER_KARYAWAN);
  siapkanSheet_(ss, SHEET_ABSENSI, HEADER_ABSENSI);
  const awal = ss.getSheets()[0];
  if (awal.getName() !== SHEET_KARYAWAN && awal.getName() !== SHEET_ABSENSI && awal.getLastRow() === 0) {
    ss.deleteSheet(awal);
  }

  let folderId = props.getProperty('FOLDER_FOTO_ID');
  if (!folderId) {
    const folder = DriveApp.createFolder('Absen Gus Farm - Foto');
    props.setProperty('FOLDER_FOTO_ID', folder.getId());
  }
  Logger.log('Spreadsheet: ' + ss.getUrl());
  Logger.log('Isi nama ABK di sheet "karyawan" (kolom aktif = TRUE).');
}

function siapkanSheet_(ss, nama, header) {
  let sh = ss.getSheetByName(nama);
  if (!sh) sh = ss.insertSheet(nama);
  if (sh.getLastRow() === 0) {
    sh.appendRow(header);
    sh.setFrozenRows(1);
  }
  return sh;
}

function ss_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('Aplikasi belum disiapkan. Pengelola sistem perlu menjalankan setup().');
  return SpreadsheetApp.openById(id);
}

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Absen Gus Farm')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Daftar nama karyawan aktif. */
function getKaryawan() {
  const sh = ss_().getSheetByName(SHEET_KARYAWAN);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, 2).getValues()
    .filter(r => String(r[0]).trim() && (r[1] === true || String(r[1]).toUpperCase() === 'TRUE'))
    .map(r => String(r[0]).trim());
}

/** Absen hari ini untuk satu nama: { Masuk: 'HH:mm' | null, Pulang: ... } */
function getStatusHariIni(nama) {
  const hasil = { Masuk: null, Pulang: null };
  const tgl = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const sh = ss_().getSheetByName(SHEET_ABSENSI);
  const n = sh.getLastRow() - 1;
  if (n < 1) return hasil;
  // Cukup periksa 300 baris terakhir (± beberapa minggu untuk 2–5 orang).
  const ambil = Math.min(n, 300);
  const rows = sh.getRange(sh.getLastRow() - ambil + 1, 1, ambil, HEADER_ABSENSI.length).getDisplayValues();
  rows.forEach(r => {
    if (r[2] === tgl && r[4] === nama && JENIS.indexOf(r[5]) >= 0) hasil[r[5]] = r[3];
  });
  return hasil;
}

/**
 * Simpan absen. data = { nama, jenis, fotoBase64, fotoMime, lat, lng, akurasi, perangkat }
 * Jam selalu dari server.
 */
function kirimAbsen(data) {
  if (!data || typeof data !== 'object') throw new Error('Data kosong.');
  const nama = String(data.nama || '').trim();
  const jenis = String(data.jenis || '');
  if (getKaryawan().indexOf(nama) < 0) throw new Error('Nama tidak terdaftar.');
  if (JENIS.indexOf(jenis) < 0) throw new Error('Jenis absen tidak dikenal.');
  if (!data.fotoBase64) throw new Error('Foto wajah wajib.');

  const bytes = Utilities.base64Decode(String(data.fotoBase64));
  if (bytes.length > MAKS_FOTO_BYTE) throw new Error('Foto terlalu besar.');
  const mime = /^image\/(jpeg|png|webp)$/.test(data.fotoMime) ? data.fotoMime : 'image/jpeg';

  const lat = angkaAtauKosong_(data.lat, -90, 90);
  const lng = angkaAtauKosong_(data.lng, -180, 180);
  const akurasi = angkaAtauKosong_(data.akurasi, 0, 100000);
  const statusLokasi = (lat === '' || lng === '') ? 'lokasi tidak terbaca' : 'ok';

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sekarang = new Date();
    const tanggal = Utilities.formatDate(sekarang, TZ, 'yyyy-MM-dd');
    const jam = Utilities.formatDate(sekarang, TZ, 'HH:mm:ss');
    const id = Utilities.getUuid();

    const folder = DriveApp.getFolderById(
      PropertiesService.getScriptProperties().getProperty('FOLDER_FOTO_ID'));
    const namaFile = [tanggal, jam.replace(/:/g, ''), nama.replace(/[^\w-]+/g, '_'), jenis].join('_') + '.jpg';
    const file = folder.createFile(Utilities.newBlob(bytes, mime, namaFile));

    ss_().getSheetByName(SHEET_ABSENSI).appendRow([
      id, sekarang, tanggal, jam, nama, jenis,
      lat, lng, akurasi, statusLokasi, file.getUrl(),
      String(data.perangkat || '').slice(0, 200)
    ]);
    return { ok: true, jam: jam.slice(0, 5), tanggal: tanggal, statusLokasi: statusLokasi };
  } finally {
    lock.releaseLock();
  }
}

function angkaAtauKosong_(v, min, maks) {
  if (v === null || v === undefined || v === '') return '';
  const x = Number(v);
  return (isFinite(x) && x >= min && x <= maks) ? x : '';
}
