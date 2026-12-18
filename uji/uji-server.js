const crypto = require('crypto'), fs = require('fs'), vm = require('vm');
function Sheet(name){ this.name=name; this.d=[]; }
Sheet.prototype = {
  getName(){return this.name}, getLastRow(){return this.d.length},
  getLastColumn(){return Math.max(0,...this.d.map(r=>r.length))}, getMaxRows(){return 1000},
  appendRow(r){this.d.push(r.slice())}, setFrozenRows(){},
  getRange(a,b,nr,nc){ if(typeof a==='string') return rng(this,1,3,1,1); return rng(this,a,b,nr||1,nc||1); }
};
function rng(sh,r,c,nr,nc){ return {
  getValues(){ const o=[]; for(let i=0;i<nr;i++){const row=[];for(let j=0;j<nc;j++){const v=(sh.d[r-1+i]||[])[c-1+j];row.push(v===undefined?'':v)}o.push(row)} return o;},
  getDisplayValues(){ return this.getValues().map(x=>x.map(v=>v instanceof Date?v.toISOString():String(v))) },
  setValue(v){ while(sh.d.length<r) sh.d.push([]); sh.d[r-1][c-1]=v; return this; },
  setNote(){return this}, clearNote(){return this}, setNumberFormat(){return this}, setDataValidation(){return this} }; }
const sheets={}; const SS={ getSheetByName:n=>sheets[n]||null, insertSheet:n=>(sheets[n]=new Sheet(n)), getSheets:()=>[new Sheet('Sheet1')], deleteSheet(){}, getId:()=>'ss1', getUrl:()=>'url' };
const props={};
const g = {
  SpreadsheetApp:{ create:()=>SS, openById:()=>SS, newDataValidation:()=>({requireValueInList(){return this},build(){return {}}}) },
  PropertiesService:{ getScriptProperties:()=>({getProperty:k=>props[k]||null,setProperty:(k,v)=>{props[k]=v}}) },
  DriveApp:{ createFolder:()=>({getId:()=>'f1'}), getFolderById:()=>({createFile:b=>({getUrl:()=>'drive://'+b.name})}) },
  ScriptApp:{ getProjectTriggers:()=>[], newTrigger:()=>({forSpreadsheet(){return this},onEdit(){return this},create(){}}) },
  LockService:{ getScriptLock:()=>({waitLock(){},releaseLock(){}}) },
  Logger:{ log(){} }, HtmlService:{},
  Utilities:{ DigestAlgorithm:{SHA_256:1}, Charset:{UTF_8:1},
    computeDigest:(a,t)=>Array.from(crypto.createHash('sha256').update(t,'utf8').digest()).map(b=>b>127?b-256:b),
    getUuid:()=>crypto.randomUUID(), base64Decode:s=>Buffer.from(s,'base64'), newBlob:(b,m,n)=>({name:n}),
    formatDate:(d,tz,f)=>{ const x=new Date(d.getTime()+7*3600e3), p=n=>String(n).padStart(2,'0');
      return f.replace('yyyy',x.getUTCFullYear()).replace('MM',p(x.getUTCMonth()+1)).replace('dd',p(x.getUTCDate()))
       .replace('HH',p(x.getUTCHours())).replace('mm',p(x.getUTCMinutes())).replace('ss',p(x.getUTCSeconds()))
       .replace(/^d\/M$/, x.getUTCDate()+'/'+(x.getUTCMonth()+1)); } },
  console
};
vm.createContext(g); vm.runInContext(fs.readFileSync(process.argv[2],'utf8')+'\n;this.__=this;',g);
const ok=(c,m)=>{ if(!c) throw new Error('GAGAL: '+m); console.log('ok -',m); };
const err=(f,pola,m)=>{ try{f(); throw new Error('GAGAL (tidak error): '+m)}catch(e){ if(e.message.startsWith('GAGAL')) throw e; ok(pola.test(e.message), m+' -> '+e.message);} };
g.setup();
const K=sheets.karyawan; K.appendRow(['Budi',true,'0123']); K.appendRow(['Sari',true,1234]); K.appendRow(['Lama',false,'9999']); K.appendRow(['Salah',true,'12a']);
g.hashSemuaPin();
ok(K.d[1][2]===''&&String(K.d[1][3]).startsWith('h'),'pin_awal di-hash & dikosongkan');
ok(String(K.d[2][3]).startsWith('h'),'PIN angka 1234 di-hash');
ok(!K.d[4][3],'PIN tidak valid ditolak');
ok(JSON.stringify(g.getKaryawan())==='["Budi","Sari","Salah"]','daftar aktif');
err(()=>g.masuk('Lama','9999',''),/tidak terdaftar/,'nonaktif tak bisa login');
err(()=>g.masuk('Budi','1111',''),/Sisa 4/,'PIN salah');
const s=g.masuk('Budi','0123','ua'); ok(s.token&&s.nama==='Budi','login berawalan 0');
ok(!JSON.stringify(sheets.sesi.d).includes(s.token),'token tidak disimpan mentah');
for(let i=0;i<4;i++){ try{g.masuk('Sari','0000','')}catch(e){} }
err(()=>g.masuk('Sari','0000',''),/Dikunci/,'kunci setelah 5x');
err(()=>g.masuk('Sari','1234',''),/menit lagi/,'terkunci walau PIN benar');
const fotob=Buffer.from('x').toString('base64');
let r=g.kirimAbsen(s.token,{jenis:'Masuk',fotoBase64:fotob,lat:-7.1,lng:110.2,akurasi:10});
ok(r.statusLokasi==='ok','absen masuk');
err(()=>g.kirimAbsen('palsu',{jenis:'Masuk',fotoBase64:fotob}),/SESI_HABIS/,'token palsu ditolak');
const b=g.beranda(s.token); ok(b.hariIni.Masuk&&b.hariIni.Masuk.length===5,'beranda status hari ini '+b.hariIni.Masuk);
const today=g.tgl_(new Date());
r=g.kirimLembur(s.token,{tanggal:today,mulai:'22:00',selesai:'01:30',alasan:'bongkar pakan'}); ok(r.durasiJam===3.5,'lembur lewat tengah malam 3.5 jam');
err(()=>g.kirimLembur(s.token,{tanggal:'2099-01-01',mulai:'1:00',selesai:'2:00',alasan:'x'}),/akan datang/,'lembur masa depan ditolak');
const besok=g.tgl_(new Date(Date.now()+86400e3));
err(()=>g.kirimPengajuan(s.token,{jenis:'sakit',tanggalMulai:today,tanggalSelesai:besok,alasan:'demam'}),/surat dokter/,'S5 sakit >1 hari wajib foto');
g.kirimPengajuan(s.token,{jenis:'sakit',tanggalMulai:today,tanggalSelesai:today,alasan:'demam'}); ok(true,'sakit 1 hari tanpa foto');
g.kirimPengajuan(s.token,{jenis:'alat',barang:'sepatu boot',jumlahBarang:'2',alasan:'sobek'}); ok(true,'pengajuan alat');
err(()=>g.kirimPengajuan(s.token,{jenis:'alat',barang:'x1',jumlahBarang:'0',alasan:'abc'}),/Jumlah/,'jumlah 0 ditolak');
const b2=g.beranda(s.token); ok(b2.pengajuan.length===3 && b2.pengajuan.every(x=>x.status==='menunggu'),'riwayat 3 menunggu: '+b2.pengajuan.map(x=>x.jenis+':'+x.ket).join(', '));
const s2=g.masuk('Budi','0123','hp2');
err(()=>g.gantiPin(s.token,'9999','4321'),/lama salah/,'ganti PIN dgn PIN lama salah');
g.gantiPin(s.token,'0123','4321'); ok(true,'ganti PIN');
err(()=>g.beranda(s2.token),/SESI_HABIS/,'sesi lain gugur setelah ganti PIN');
ok(g.beranda(s.token).nama==='Budi','sesi sekarang tetap');
g.keluar(s.token); err(()=>g.beranda(s.token),/SESI_HABIS/,'keluar mengakhiri sesi');
ok(g.masuk('Budi','4321','').token,'login PIN baru');
K.d[1][1]=false; err(()=>g.beranda(g.sha256_?s.token:s.token),/SESI_HABIS/,'karyawan dinonaktifkan -> sesi gugur');
console.log('SEMUA LULUS');
