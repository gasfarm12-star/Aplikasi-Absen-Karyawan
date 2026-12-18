# Aplikasi Absen Gus Farm (tahap 1, simpel)

Draf oleh Fajar (AI IT Dev), 18 Des 2026. Arahan pengelola sistem: Apps Script, akun Google Gus Farm, cukup pilih nama (tanpa PIN), repo terpisah per aplikasi.

## Isi

| File | Fungsi |
|---|---|
| `appsscript.json` | Manifest: zona waktu Asia/Jakarta, V8, web app |
| `Code.gs` | Server: `setup()`, `doGet()`, `getKaryawan()`, `getStatusHariIni()`, `kirimAbsen()` |
| `Index.html` | Halaman HP: pilih nama, Masuk/Pulang, foto, lokasi, kirim |

## Alur

1. ABK membuka link web app di HP.
2. Memilih nama, menekan Masuk atau Pulang, lalu mengambil foto wajah. Foto dikompres di HP (maks 1024 px).
3. Lokasi diminta dari browser. Bila gagal, absen tetap terkirim dengan `status_lokasi = lokasi tidak terbaca` (keputusan S4).
4. Server mencatat jam server (Asia/Jakarta), menyimpan foto ke folder Drive "Absen Gus Farm - Foto", lalu menambah baris di sheet `absensi`.

Kolom `absensi`: id, waktu_server, tanggal, jam, nama, jenis, lat, lng, akurasi_m, status_lokasi, foto_url, perangkat.

## Pasang (pengelola sistem, perlu shell)

```bash
npm i -g @google/clasp
clasp login                      # pakai akun Google Gus Farm
mkdir ~/gusfarm-absen && cd ~/gusfarm-absen && git init
clasp create --type standalone --title "Absen Gus Farm" --rootDir .
# salin Code.gs, Index.html, appsscript.json dari folder ini (timpa appsscript.json)
clasp push
```

Lalu di editor Apps Script (`clasp open`):
1. Jalankan `setup()` sekali dan izinkan akses Sheets dan Drive. Link Spreadsheet muncul di log.
2. Isi nama ABK di sheet `karyawan`, dengan kolom `aktif` = TRUE.
3. Deploy, pilih jenis Web app (Execute as: Me, Who has access: Anyone), lalu bagikan link ke ABK.

## Perlu diuji di HP ABK

- Apakah lokasi terbaca dari dalam web app Apps Script (iframe). Ini yang diminta keputusan S4.
- Apakah kamera depan langsung terbuka (`capture="user"`). Di sebagian HP, galeri yang terbuka.

## Catatan keamanan

- Access "Anyone" berarti siapa pun yang memegang link bisa absen atas nama siapa pun yang terdaftar. Tanpa PIN, pengamannya hanya foto wajah, jam server, dan pencocokan Auditor dengan nama pengisi form harian. PIN bisa ditambahkan di tahap 2.
- Foto dan lokasi adalah data pribadi. Folder foto dan Sheet jangan dibagikan selain ke owner dan pengelola sistem (docs/divisi/04-sdm.md).

## Tahap 2 (belum)

Piket, pengajuan izin/sakit/alat, rekap kehadiran, PIN, dan ETL ke PostgreSQL (tabel `absensi` di blueprint/01).
