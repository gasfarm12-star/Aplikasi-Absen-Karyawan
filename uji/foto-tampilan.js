// Memotret Index.html dengan google.script.run tiruan. Pakai: node foto.js <Index.html> <folder-keluar>
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const [, , src, out] = process.argv; fs.mkdirSync(out, { recursive: true });
const MOCK = `
window.google = { script: { run: (function mk(ok, fail) {
  const api = {
    getKaryawan: () => ['Budi Santoso', 'Sari', 'Joko'],
    masuk: () => ({ token: 't', nama: 'Budi Santoso' }),
    beranda: () => ({ nama: 'Budi Santoso', hariIni: { Masuk: '05:21', Pulang: null }, pengajuan: [
      { jenis: 'alat', ket: 'Sepatu boot (1)', status: 'menunggu', tanggal: '18/12', catatan: '' },
      { jenis: 'lembur', ket: '3.5 jam', status: 'disetujui', tanggal: '16/12', catatan: '' },
      { jenis: 'sakit', ket: '1 hari', status: 'ditolak', tanggal: '10/12', catatan: 'Hari piket' } ] }),
  };
  const o = { withSuccessHandler: f => mk(f, fail), withFailureHandler: f => mk(ok, f) };
  Object.keys(api).forEach(k => o[k] = (...a) => setTimeout(() => ok && ok(api[k](...a)), 30));
  ['kirimAbsen','kirimLembur','kirimPengajuan','gantiPin','keluar'].forEach(k => o[k] = () => setTimeout(() => ok && ok({ jam: '05:21', statusLokasi: 'ok', durasiJam: 2 }), 30));
  return o; })() } };`;
const ukuran = { hp: [390, 844], tablet: [820, 1180], laptop: [1440, 900] };
(async () => {
  const b = await chromium.launch();
  for (const [n, [w, h]] of Object.entries(ukuran)) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: n === 'hp' ? 2 : 1 });
    const p = await ctx.newPage(); await p.emulateMedia({ reducedMotion: 'reduce' }); p.on('pageerror', e => console.log('ERROR', n, e.message));
    await p.addInitScript(MOCK); await p.addInitScript(() => localStorage.clear());
    await p.goto('file://' + path.resolve(src)); await p.waitForTimeout(200);
    await p.screenshot({ path: `${out}/${n}-1-login.png`, fullPage: true });
    await p.selectOption('#loginNama', 'Budi Santoso'); await p.fill('#loginPin', '1234'); await p.click('#loginKirim'); await p.waitForTimeout(200);
    await p.screenshot({ path: `${out}/${n}-2-menu.png`, fullPage: true });
    await p.click('[data-buka=absen]'); await p.waitForTimeout(150); await p.waitForTimeout(300);
    await p.screenshot({ path: `${out}/${n}-3-absen.png`, fullPage: true });
    await p.click('#v-absen .kembali'); await p.waitForTimeout(200); await p.click('[data-buka=izin]'); await p.waitForTimeout(150);
    await p.screenshot({ path: `${out}/${n}-4-izin.png`, fullPage: true });
    await ctx.close();
  }
  await b.close(); console.log('selesai');
})();
