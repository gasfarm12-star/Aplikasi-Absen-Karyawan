# Aplikasi Absen Gus Farm

Web app Google Apps Script untuk ABK: login nama + PIN, lalu menu **Absen**, **Lembur**, **Izin / Sakit**, **Pengajuan alat**, **Ganti PIN**. Tampilan menyesuaikan HP, tablet, dan laptop.

Dibangun Fajar (AI IT Dev) atas arahan pengelola sistem, 18 Des 2026. Dasar keputusan: S4 (foto, lokasi, jam server, PIN), S5 (sakit > 1 hari wajib surat dokter), S6 (pengajuan alat ke owner, dibeli lewat Gudang), DT-5 (PIN per ABK), P9 langkah 3 (pengajuan lewat Aplikasi Absen).

## File

| File | Fungsi |
|---|---|
| `appsscript.json` | Manifest: Asia/Jakarta, V8, web app (Execute as: Me, Anyone) |
| `Code.gs` | Server: setup, login/sesi, absen, lembur, pengajuan, ganti PIN |
| `Index.html` | Tampilan: login, menu, form, layar berhasil |

## Sheet (dibuat `setup()`)

| Sheet | Isi |
|---|---|
| `karyawan` | nama, aktif, **pin_awal** (diisi pengelola), pin_hash, pin_salt, gagal_login, kunci_sampai |
| `absensi` | id, waktu_server, tanggal, jam, nama, jenis, lat, lng, akurasi_m, status_lokasi, foto_url, perangkat |
| `lembur` | id, waktu_server, nama, tanggal, jam_mulai, jam_selesai, durasi_jam, alasan, foto_url, **status**, catatan_owner, diputus_waktu |
| `pengajuan` | id, waktu_server, nama, jenis (izin/sakit/alat/lainnya), tanggal_mulai, tanggal_selesai, jumlah_hari, alasan, barang, jumlah_barang, foto_url, **status**, catatan_owner, diputus_waktu |
| `sesi` | token_hash, nama, dibuat, terakhir, perangkat, aktif |

Foto masuk folder Drive "Absen Gus Farm - Foto".

## Pengelola sistem

1. **Pertama kali:** jalankan `setup()` di editor, izinkan akses Sheets, Drive, dan pemicu. Boleh dijalankan ulang; kolom baru ditambahkan tanpa menghapus data.
2. **Tambah ABK:** isi `nama`, `aktif` = TRUE, dan `pin_awal` 4 angka. PIN langsung di-hash dan `pin_awal` dikosongkan. Bila belum, jalankan `hashSemuaPin()`.
3. **Lupa PIN:** isi `pin_awal` baru di baris orang itu.
4. **Keluarkan seseorang dari semua HP:** ubah `aktif` di `sesi` menjadi FALSE, atau nonaktifkan karyawannya.
5. **Persetujuan:** owner mengisi kolom `status` (menunggu/disetujui/ditolak) dan `catatan_owner` di sheet `lembur` dan `pengajuan`. ABK melihat statusnya di menu.

## Keamanan

- PIN dan token sesi hanya disimpan sebagai hash. Salah PIN 5 kali: terkunci 15 menit.
- Nama pengirim diambil dari sesi di server, bukan dari isian HP. Jam selalu jam server.
- Spreadsheet dan folder foto berisi data pribadi: bagikan hanya ke owner dan pengelola sistem (docs/divisi/04-sdm.md).
- Di sebagian browser (mis. Safari iPhone) login di dalam web app bisa terlupa lebih cepat; ABK cukup login ulang.

## Pengembangan

```bash
cd ~/gusfarm-absen
clasp push            # kirim kode ke Apps Script
git commit && git push
```

## Belum

Jadwal piket dan tukar jadwal, riwayat absen bulanan, mode webcam laptop, notifikasi pengajuan ke Discord, ETL ke PostgreSQL.

## Uji

- `node uji/uji-server.js Code.gs`: uji logika server dengan Sheets tiruan.
- `uji/foto-tampilan.js`: memotret tampilan HP/tablet/laptop dengan Playwright. Di server dijalankan dari `~/.local/share/uji-tampilan` (Chromium dan pustakanya dipasang di folder home, tanpa sudo):
  `cd ~/.local/share/uji-tampilan && LD_LIBRARY_PATH=$PWD/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=$PWD/fonts.conf node foto.js ~/gusfarm-absen/Index.html <folder>`
