const props = PropertiesService.getScriptProperties();

// API untuk halaman di GitHub Pages
function doPost(e) {
  const api = { cekGuru, simpanPresensi, login, daftarGuru, simpanGuru, hapusGuru, rekap, unduh,
    getJadwal, setJadwal, rekapHarian,
    aturPresensi, getLokasi, setLokasi, daftarAdmin, tambahAdmin, hapusAdmin, ubahAdmin, hapusPresensi, getLibur, setLibur, unduhPegawai, unduhJadwal, cariPegawai, unduhFoto, backup, restore, peran, statusLisensi, aktifkanLisensi, daftarLisensi, buatLisensi, hapusLisensi, setKunci, cekKunci, getAtasan, setAtasan, sesi, keluar, versi, simpanTukin, hapusTukin, rekapTukin, unduhTukin, getSekolah, setSekolah, imporGuru, rekapBulanan, unduhBulanan };
  let hasil;
  try {
    const { fn, args } = JSON.parse(e.postData.contents);
    if (!Object.prototype.hasOwnProperty.call(api, fn)) throw new Error('Perintah tidak dikenal.');
    const bebas = ['versi', 'getSekolah', 'statusLisensi', 'aktifkanLisensi', 'login', 'sesi', 'peran', 'keluar',
      'daftarLisensi', 'buatLisensi', 'hapusLisensi', 'cekKunci'];
    if (!bebas.includes(fn) && !statusLisensi().aktif &&
        CacheService.getScriptCache().get(String(args[0])) !== 'superadmin') {
      throw new Error('Lisensi tidak aktif. Masukkan kode terbaru dari superadmin.');
    }
    hasil = { data: api[fn](...args) };
  } catch (err) {
    hasil = { error: err.message };
  }
  return ContentService.createTextOutput(JSON.stringify(hasil))
    .setMimeType(ContentService.MimeType.JSON);
}

// Jalankan SEKALI dari editor. Password admin awal tampil di Log eksekusi.
function setup() {
  const ss = SpreadsheetApp.getActive();
  const lama = ss.getSheetByName('Guru'); // pindahkan data lama
  if (lama && !ss.getSheetByName('Pegawai')) lama.setName('Pegawai');
  [['Pegawai', ['NIP', 'Nama']],
   ['Presensi', ['Tanggal', 'Jam', 'NIP', 'Nama', 'Jenis', 'Foto']]].forEach(([n, h]) => {
    if (ss.getSheetByName(n)) return;
    const s = ss.insertSheet(n);
    s.getRange('A:F').setNumberFormat('@'); // NIP 18 digit harus berupa teks
    s.appendRow(h);
  });
  ss.getSheetByName('Pegawai').getRange('C:C').setNumberFormat('@');
  ss.getSheetByName('Pegawai').getRange('C1').setValue('Jabatan');
  ss.getSheetByName('Presensi').getRange('G:G').setNumberFormat('@');
  ss.getSheetByName('Presensi').getRange('G1').setValue('Status');
  ss.getSheetByName('Pegawai').getRange('D:F').setNumberFormat('@');
  ss.getSheetByName('Pegawai').getRange('D1:F1').setValues([['Status Kepegawaian', 'Jenis PTK', 'Golongan']]);
  ss.getSheetByName('Pegawai').getRange('G:G').setNumberFormat('@');
  ss.getSheetByName('Pegawai').getRange('G1').setValue('Shift');
  if (!props.getProperty('FOLDER')) {
    props.setProperty('FOLDER', DriveApp.createFolder('Foto Presensi').getId());
  }
  if (!props.getProperty('PASS')) {
    const p = Utilities.getUuid().slice(0, 10);
    props.setProperty('PASS', p);
    Logger.log('Password admin: ' + p);
  }
}

const sheet_ = n => SpreadsheetApp.getActive().getSheetByName(n);
const rows_ = n => sheet_(n).getDataRange().getDisplayValues().slice(1);
const now_ = f => Utilities.formatDate(new Date(), Session.getScriptTimeZone(), f);
const cariGuru_ = nip => rows_('Pegawai').find(r => r[0] === String(nip).trim());

function kunci_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const hasil = fn();
    SpreadsheetApp.flush();
    return hasil;
  } finally { lock.releaseLock(); }
}

// ---------- Pegawai ----------
function cekGuru(nip) {
  nip = asli_(nip);
  const g = cariGuru_(nip);
  if (!g) throw new Error('NIP tidak terdaftar. Hubungi admin.');
  return g[1];
}

function simpanPresensi(nip, foto, posisi) {
  nip = asli_(nip);
  const nama = cekGuru(nip);
  cekJarak_(posisi);
  nip = String(nip).trim();
  if (!/^data:image\/jpeg;base64,/.test(foto) || foto.length > 1500000) {
    throw new Error('Foto tidak valid. Ambil ulang.');
  }
  return kunci_(() => {
    const jam = now_('HH:mm:ss');
    const kemarin = Utilities.formatDate(new Date(Date.now() - 86400000), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    const { tgl, jenis, status } = tentukan_(now_('yyyy-MM-dd'), kemarin, menit_(jam),
      jadwal_()[shift_(cariGuru_(nip)[6])], libur_(), rows_('Presensi').filter(r => r[2] === nip));
    const blob = Utilities.newBlob(Utilities.base64Decode(foto.split(',')[1]),
      'image/jpeg', `${tgl}_${nip}_${jenis}.jpg`);
    const url = DriveApp.getFolderById(props.getProperty('FOLDER')).createFile(blob).getUrl();
    sheet_('Presensi').appendRow([tgl, jam, nip, nama, jenis, url, status]);
    return `${nama}, presensi ${jenis.toLowerCase()} tercatat pukul ${jam} (${status}).`;
  });
}

// ---------- Admin ----------
const hash_ = (p, salt) => Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + p, Utilities.Charset.UTF_8));
const akun_ = () => JSON.parse(props.getProperty('ADMIN') || '{}');
// Akun utama "admin" memakai properti PASS dan NAMA_ADMIN
const namaAdmin_ = u => u === 'superadmin' ? 'Super Admin' : u === 'admin' ? (props.getProperty('NAMA_ADMIN') || 'Administrator') : (akun_()[u] || {}).nama;

function login(username, password) {
  const cache = CacheService.getScriptCache();
  const u = String(username).trim().toLowerCase();
  const gagal = Number(cache.get('gagal_' + u) || 0);
  if (gagal >= 5) throw new Error('Terlalu banyak percobaan. Tunggu 5 menit.');
  const a = akun_()[u];
  const cocok = u === 'superadmin' ? password === (props.getProperty('SUPER_PASS') || '@superadmin@') : u === 'admin' ? password === props.getProperty('PASS') : !!a && hash_(password, a.salt) === a.hash;
  if (!cocok) {
    cache.put('gagal_' + u, String(gagal + 1), 300);
    throw new Error('Username atau password salah.');
  }
  const token = Utilities.getUuid();
  cache.put(token, u, 1800);
  return token;
}

function auth_(token) {
  const cache = CacheService.getScriptCache();
  const u = token && cache.get(token);
  const nama = u && namaAdmin_(u);
  if (!nama) throw new Error('Sesi habis. Muat ulang lalu login lagi.');
  cache.put(token, u, 1800); // perpanjang sesi
  return nama;
}

function daftarAdmin(token) {
  auth_(token);
  return [['admin', namaAdmin_('admin')], ...Object.entries(akun_()).map(([u, a]) => [u, a.nama])];
}
function tambahAdmin(token, username, nama, password) {
  auth_(token);
  const u = String(username).trim().toLowerCase();
  if (!/^[a-z0-9._]{3,20}$/.test(u) || !String(nama).trim() || String(password).length < 8) {
    throw new Error('Username 3-20 huruf/angka, nama wajib diisi, password minimal 8 karakter.');
  }
  kunci_(() => {
    const semua = akun_();
    if (u === 'admin' || u === 'superadmin' || Object.prototype.hasOwnProperty.call(semua, u)) throw new Error('Username sudah dipakai.');
    const salt = Utilities.getUuid();
    semua[u] = { nama: String(nama).trim(), salt, hash: hash_(password, salt) };
    props.setProperty('ADMIN', JSON.stringify(semua));
  });
  return daftarAdmin(token);
}
function hapusAdmin(token, u) {
  auth_(token);
  if (u === 'admin') throw new Error('Akun utama tidak bisa dihapus.');
  kunci_(() => {
    const semua = akun_();
    delete semua[u];
    props.setProperty('ADMIN', JSON.stringify(semua));
  });
  return daftarAdmin(token);
}

// ---------- Lokasi ----------
// Daftar maksimal 3 titik; data lama (satu titik) tetap terbaca
const lokasi_ = () => [].concat(JSON.parse(props.getProperty('LOKASI') || '[]'));
function getLokasi(token) { auth_(token); return lokasi_(); }
function setLokasi(token, daftar) {
  auth_(token);
  const isi = daftar.slice(0, 3).filter(d => d.lat !== '' || d.lng !== '' || d.radius !== '').map(d => {
    const l = { nama: String(d.nama).trim(), lat: Number(d.lat), lng: Number(d.lng), radius: Number(d.radius) };
    if (d.lat === '' || d.lng === '' || !(Math.abs(l.lat) <= 90 && Math.abs(l.lng) <= 180 && l.radius > 0)) {
      throw new Error('Lengkapi lintang, bujur, dan radius dengan benar (gunakan titik, bukan koma).');
    }
    return l;
  });
  props.setProperty('LOKASI', JSON.stringify(isi));
}
function cekJarak_(p) {
  const daftar = lokasi_();
  if (!daftar.length) return;
  if (!p || !isFinite(p.lat) || !isFinite(p.lng)) throw new Error('Lokasi tidak terbaca. Aktifkan GPS.');
  const r = x => x * Math.PI / 180;
  const hasil = daftar.map(l => {
    const a = Math.sin(r(p.lat - l.lat) / 2) ** 2 + Math.cos(r(l.lat)) * Math.cos(r(p.lat)) * Math.sin(r(p.lng - l.lng) / 2) ** 2;
    return { ...l, jarak: Math.round(12742000 * Math.asin(Math.sqrt(a))) };
  });
  if (hasil.some(h => h.jarak <= h.radius)) return;
  const d = hasil.sort((a, b) => (a.jarak - a.radius) - (b.jarak - b.radius))[0];
  throw new Error(`Anda di luar area presensi: ${d.jarak} m dari ${d.nama || 'titik terdekat'} (batas ${d.radius} m).`);
}

// ---------- Atur kehadiran oleh admin ----------
const ABSEN = ['Izin', 'Sakit', 'Alpa'];
function aturPresensi(token, tgl, nip, status, masuk, pulang, surat) {
  const admin = auth_(token);
  const nama = cekGuru(nip);
  const absen = ABSEN.includes(status);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl) || !(absen || (['Tepat waktu', 'Terlambat'].includes(status) && masuk))) {
    throw new Error('Lengkapi tanggal, keterangan, dan jam masuk.');
  }
  let file = null;
  if (absen && status !== 'Alpa' && surat) {
    const m = String(surat).match(/^data:(image\/(?:jpeg|png)|application\/pdf);base64,(.+)$/);
    const isi = m && Utilities.base64Decode(m[2]);
    if (!isi || isi.length > 1048576) throw new Error('Surat harus JPG, PNG, atau PDF, maksimal 1 MB.');
    file = Utilities.newBlob(isi, m[1], `Surat_${tgl}_${nip}.${m[1].split('/')[1]}`);
  }
  kunci_(() => {
    const s = sheet_('Presensi');
    let suratLama = '';
    const foto = {};
    const data = rows_('Presensi');
    for (let i = data.length - 1; i >= 0; i--) {
      if (data[i][0] !== tgl || data[i][2] !== nip) continue;
      if (ABSEN.includes(data[i][6])) suratLama = data[i][5];
      else foto[data[i][4]] = data[i][5];
      s.deleteRow(i + 2);
    }
    const url = file ? DriveApp.getFolderById(props.getProperty('FOLDER')).createFile(file).getUrl() : suratLama;
    const tulis = (jam, jenis, st) => s.appendRow([tgl, jam, nip, nama, jenis, absen ? (status === 'Alpa' ? '' : url) : (foto[jenis] || ''), st]);
    tulis(absen ? '-' : masuk + ':00', 'Masuk', status);
    if (!absen && pulang) tulis(pulang + ':00', 'Pulang', 'Pulang');
    console.log(`${admin} mengubah ${tgl} ${nip}: ${status}`);
  });
}

function daftarGuru(token) {
  auth_(token);
  return rows_('Pegawai');
}

function simpanGuru(token, nipLama, nip, nama, jabatan, status, jenis, gol, shift) {
  auth_(token);
  nip = String(nip).trim();
  nama = String(nama).trim();
  if (!/^\d{5,20}$/.test(nip) || !nama) throw new Error('Isi NIP (angka saja) dan nama.');
  return kunci_(() => {
    const data = rows_('Pegawai');
    if (nip !== nipLama && data.some(r => r[0] === nip)) throw new Error('NIP sudah dipakai.');
    const i = data.findIndex(r => r[0] === nipLama);
    const baris = i >= 0 ? i + 2 : sheet_('Pegawai').getLastRow() + 1;
    sheet_('Pegawai').getRange(baris, 1, 1, 7).setNumberFormat('@').setValues([[nip, nama, ...[jabatan, status, jenis, gol, shift].map(x => String(x || '').trim())]]);
    return rows_('Pegawai');
  });
}

function hapusGuru(token, nip) {
  auth_(token);
  return kunci_(() => {
    const i = rows_('Pegawai').findIndex(r => r[0] === nip);
    if (i >= 0) sheet_('Pegawai').deleteRow(i + 2);
    SpreadsheetApp.flush();
    return rows_('Pegawai');
  });
}

function rekap(token, dari, sampai) {
  auth_(token);
  return rows_('Presensi').filter(r => r[0] >= dari && r[0] <= sampai);
}

function rekapHarian(token, dari, sampai) {
  const peta = {};
  rekap(token, dari, sampai).forEach(([tgl, jam, nip, nama, jenis, foto, status]) => {
    const p = peta[tgl + '|' + nip] = peta[tgl + '|' + nip] || [tgl, nip, nama, '-', '-', '-', '', ''];
    const masuk = jenis === 'Masuk';
    p[masuk ? 3 : 4] = jam;
    p[masuk ? 6 : 7] = foto;
    if (masuk) p[5] = status || '-';
  });
  const urut = peringkat_();
  return Object.values(peta).sort((a, b) => a[0].localeCompare(b[0]) || urut(a[1]).localeCompare(urut(b[1])));
}

function unduh(token, dari, sampai, format, cetak) {
  return ekspor_([['Tanggal', 'NIP', 'Nama', 'Absen masuk', 'Absen pulang', 'Keterangan'],
    ...rekapHarian(token, dari, sampai).map(r => r.slice(0, 6))], `Rekap_${dari}_sd_${sampai}`, format, auth_(token), [],
    judul_('Tanggal ' + tanggal_(dari) + (dari === sampai ? '' : ' s.d. ' + tanggal_(sampai))), cetak);
}

function rekapBulanan(token, bulan) {
  auth_(token);
  if (!/^\d{4}-\d{2}$/.test(bulan)) throw new Error('Pilih bulan.');
  const [th, bl] = bulan.split('-').map(Number);
  const hari = Array.from({ length: new Date(th, bl, 0).getDate() }, (_, i) => String(i + 1).padStart(2, '0'));
  const guru = {};
  rows_('Pegawai').forEach(([nip, nama, jabatan]) => guru[nip] = { nip, nama, jabatan, hari: {} });
  rows_('Presensi').filter(r => r[0].startsWith(bulan)).forEach(([tgl, jam, nip, nama, jenis, , status]) => {
    const p = guru[nip] = guru[nip] || { nip, nama, jabatan: '', hari: {} };
    const h = p.hari[tgl.slice(8)] = p.hari[tgl.slice(8)] || {};
    if (ABSEN.includes(status)) { h.absen = status; return; }
    h[jenis] = jam.slice(0, 5);
    if (status === 'Terlambat') h.telat = true;
  });
  const libur = libur_();
  const jadwal = jadwal_();
  const shiftNya = {};
  rows_('Pegawai').forEach(r => shiftNya[r[0]] = shift_(r[6]));
  const urut = peringkat_();
  return [['NIP', 'Nama', 'Jabatan', ...hari, 'Hadir', 'Terlambat', ...ABSEN],
    ...Object.values(guru).sort((a, b) => urut(a.nip).localeCompare(urut(b.nip))).map(p => {
      p.shift = shiftNya[p.nip] || 0;
      const ada = Object.values(p.hari);
      return [p.nip, p.nama, p.jabatan, ...hari.map(d => {
        const h = p.hari[d];
        if (h && h.absen) return h.absen[0];
        const tgl = `${bulan}-${d}`;
        if (!h && (libur[tgl] || !jadwal[p.shift][new Date(th, bl - 1, Number(d)).getDay()].masuk)) return 'L';
        return h ? `${h.Masuk || '-'}${h.telat ? ' (T)' : ''}\n${h.Pulang || '-'}` : '-';
      }), ada.filter(h => h.Masuk).length, ada.filter(h => h.telat).length,
        ...ABSEN.map(x => ada.filter(h => h.absen === x).length)];
    })];
}

function unduhBulanan(token, bulan, format, cetak) {
  return ekspor_(rekapBulanan(token, bulan), 'Rekap_' + bulan, format, auth_(token),
    Object.entries(libur_()).filter(([t]) => t.startsWith(bulan)).sort().map(([t, k]) => `Libur ${t}: ${k}`), judul_('Bulan ' + tanggal_(bulan)), cetak);
}

function ekspor_(isi, nama, format, admin, catatan = [], judul = [], cetak, foto) {
  const c = cetak_(cetak, cetak && cetak.orientasi ? cetak.orientasi === 'Lanskap' : isi[0].length > 10);
  const tmp = SpreadsheetApp.create('Rekap sementara');
  try {
    const s = tmp.getSheets()[0];
    if (isi[0].length > s.getMaxColumns()) s.insertColumnsAfter(s.getMaxColumns(), isi[0].length - s.getMaxColumns());
    const awal = judul.length ? judul.length + 2 : 1;
    s.getRange(awal, 1, isi.length, isi[0].length).setNumberFormat('@').setValues(isi.map(r => r.map(String))).setBorder(true, true, true, true, true, true);
    s.getRange(awal, 1, 1, isi[0].length).setFontWeight('bold');
    s.autoResizeColumns(1, isi[0].length);
    judul.forEach((t, i) => s.getRange(i + 1, 1, 1, isi[0].length).merge().setValue(t)
      .setHorizontalAlignment('center').setFontWeight('bold').setFontSize(i ? 11 : 14));
    if (foto) pasangFoto_(s, awal, foto);
    if (judul.length) tandaTangan_(s, awal + isi.length + 1, isi[0].length);
    s.getDataRange().setVerticalAlignment('middle').setFontFamily('Arial');
    s.setFrozenRows(awal);
    const kaki = [...catatan, 'Diunduh oleh: ' + admin, 'Waktu unduh: ' + now_('dd-MM-yyyy HH:mm')];
    s.getRange(awal + isi.length + 1, 1, kaki.length, 1).setNumberFormat('@').setValues(kaki.map(x => [x]))
      .setWrapStrategy(SpreadsheetApp.WrapStrategy.OVERFLOW);
    SpreadsheetApp.flush();
    const ext = format === 'pdf' ? 'pdf' : 'xlsx';
    const inci = cm => (cm / 2.54).toFixed(2);
    const opsi = ext === 'pdf' ? `&size=${c.kertas === 'F4' ? '8.46x12.99' : 'A4'}&portrait=${!c.lanskap}&scale=${c.satu ? 4 : 2}&fzr=true&gridlines=false` +
      `&horizontal_alignment=CENTER&top_margin=${inci(c.atas)}&bottom_margin=${inci(c.bawah)}&left_margin=${inci(c.kiri)}&right_margin=${inci(c.kanan)}` : '';
    const url = `https://docs.google.com/spreadsheets/d/${tmp.getId()}/export?format=${ext}${opsi}`;
    let blob = UrlFetchApp.fetch(url, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
    }).getBlob();
    if (ext === 'xlsx') blob = aturCetakXlsx_(blob, c, s.getName(), awal);
    return {
      nama: `${nama}.${ext}`,
      tipe: blob.getContentType(),
      data: Utilities.base64Encode(blob.getBytes())
    };
  } finally {
    DriveApp.getFileById(tmp.getId()).setTrashed(true);
  }
}

// ---------- Jadwal & impor ----------
const shift_ = x => ['1', '2', '3'].indexOf(String(x)) > 0 ? Number(x) - 1 : 0; // kosong = Shift 1
function jadwal_() {
  const libur = () => Array.from({ length: 7 }, () => ({ masuk: '', batas: '', pulang: '', akhir: '' }));
  let s = JSON.parse(props.getProperty('JADWAL') || 'null');
  if (!s) s = libur().map((h, i) => i ? { masuk: '06:00', batas: '07:15', pulang: '14:00', akhir: '' } : h);
  if (!Array.isArray(s[0])) s = [s, libur(), libur()]; // jadwal lama menjadi Shift 1
  return s;
}
function getJadwal(token) { auth_(token); return jadwal_(); }
function setJadwal(token, shift, j) {
  auth_(token);
  const sah = j.length === 7 && j.every(h => (!h.masuk && !h.batas && !h.pulang) ||
    (h.masuk && h.batas && h.pulang && (rentang_(h).a || rentang_(h).p) - rentang_(h).m < 1440));
  if (!sah) throw new Error('Isi jam secara berurutan, atau kosongkan semua untuk libur.');
  kunci_(() => {
    const semua = jadwal_();
    semua[shift_(shift)] = j;
    props.setProperty('JADWAL', JSON.stringify(semua));
  });
  return jadwal_();
}

function imporGuru(token, baris) {
  auth_(token);
  return kunci_(() => {
    const data = rows_('Pegawai').map(r => [0, 1, 2, 3, 4, 5, 6].map(i => r[i] || ''));
    let tambah = 0, ubah = 0, gagal = 0;
    baris.forEach(r => {
      const v = [0, 1, 2, 3, 4, 5, 6].map(i => String(r[i] || '').trim());
      v[3] = v[3].toUpperCase();
      v[5] = v[5].replace('/', '.').toLowerCase().replace(/^[ivx]+/, x => x.toUpperCase());
      if (!/^\d{5,20}$/.test(v[0]) || !v[1] || (v[3] && !STATUS.includes(v[3])) || (v[5] && !GOL.includes(v[5])) || (v[6] && !['1', '2', '3'].includes(v[6]))) return gagal++;
      const i = data.findIndex(d => d[0] === v[0]);
      if (i >= 0) { data[i] = v.map((x, k) => x || data[i][k]); ubah++; }
      else { data.push(v); tambah++; }
    });
    if (data.length) sheet_('Pegawai').getRange(2, 1, data.length, 7).setNumberFormat('@').setValues(data);
    return `Impor selesai: ${tambah} ditambah, ${ubah} diperbarui, ${gagal} dilewati.`;
  });
}

// ---------- Urutan & judul rekap ----------
const STATUS = ['PNS', 'PPPK', 'PPPKPW', 'TKS'];
const GOL = 'IV.d IV.c IV.b IV.a III.d III.c III.b III.a II.d II.c II.b II.a XII XI X IX VIII VII VI V IV III II I'.split(' ');
function peringkat_() {
  const p = {};
  const ke = (list, x) => { const i = list.indexOf(x); return String(i < 0 ? 99 : i).padStart(2, '0'); };
  rows_('Pegawai').forEach(r => p[r[0]] = ke(STATUS, r[3]) + ke(GOL, r[5]) + r[1]);
  return nip => p[nip] || '9999';
}
const tanggal_ = t => {
  const [y, m, d] = t.split('-').map(Number);
  const bln = 'Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember'.split(' ')[m - 1];
  return (d ? d + ' ' : '') + bln + ' ' + y;
};
const judul_ = periode => [('Rekap Kehadiran Pegawai ' + (props.getProperty('SEKOLAH') || '')).trim(), periode];


function ubahAdmin(token, u, nama, password) {
  auth_(token);
  nama = String(nama).trim();
  password = String(password || '');
  if (!nama || (password && password.length < 8)) throw new Error('Nama wajib diisi, password baru minimal 8 karakter.');
  kunci_(() => {
    if (u === 'admin') {
      props.setProperty('NAMA_ADMIN', nama);
      if (password) props.setProperty('PASS', password);
      return;
    }
    const semua = akun_();
    if (!Object.prototype.hasOwnProperty.call(semua, u)) throw new Error('Akun tidak ditemukan.');
    semua[u].nama = nama;
    if (password) semua[u].hash = hash_(password, semua[u].salt);
    props.setProperty('ADMIN', JSON.stringify(semua));
  });
  return daftarAdmin(token);
}

// ---------- Identitas instansi ----------
function getSekolah() {
  const id = props.getProperty('LOGO');
  return {
    nama: props.getProperty('SEKOLAH') || '',
    logo: id ? 'data:image/png;base64,' + Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes()) : ''
  };
}
function setSekolah(token, nama, logo) {
  auth_(token);
  props.setProperty('SEKOLAH', String(nama).trim());
  if (logo) {
    if (!/^data:image\/png;base64,/.test(logo) || logo.length > 500000) throw new Error('Logo tidak valid.');
    const blob = Utilities.newBlob(Utilities.base64Decode(logo.split(',')[1]), 'image/png', 'logo.png');
    const lama = props.getProperty('LOGO');
    props.setProperty('LOGO', DriveApp.getFolderById(props.getProperty('FOLDER')).createFile(blob).getId());
    if (lama) DriveApp.getFileById(lama).setTrashed(true);
  }
  return getSekolah();
}

// hanyaPulang = true: reset absen pulang saja; false: hapus data hari itu
function hapusPresensi(token, tgl, nip, hanyaPulang) {
  const admin = auth_(token);
  kunci_(() => {
    const data = rows_('Presensi');
    for (let i = data.length - 1; i >= 0; i--) {
      if (data[i][0] === tgl && data[i][2] === nip && (!hanyaPulang || data[i][4] === 'Pulang')) {
        sheet_('Presensi').deleteRow(i + 2);
      }
    }
    console.log(`${admin} ${hanyaPulang ? 'mereset pulang' : 'menghapus'} ${tgl} ${nip}`);
  });
}

// ---------- Hari libur ----------
function libur_() { return JSON.parse(props.getProperty('LIBUR') || '{}'); }
function getLibur(token) { auth_(token); return Object.entries(libur_()).sort(); }
function setLibur(token, tgl, ket) { // ket kosong = hapus
  auth_(token);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl)) throw new Error('Pilih tanggal libur.');
  kunci_(() => {
    const semua = libur_();
    if (ket) semua[tgl] = String(ket).trim().slice(0, 60);
    else delete semua[tgl];
    props.setProperty('LIBUR', JSON.stringify(semua));
  });
  return getLibur(token);
}

// ---------- Tukin ----------
function tukinSheet_() {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName('Tukin');
  if (!s) {
    s = ss.insertSheet('Tukin');
    s.getRange('A:F').setNumberFormat('@');
    s.appendRow(['Bulan', 'NIP', 'Total', '% Terlambat', '% Alpa', '% Sakit']);
  }
  return s;
}
const barisTukin_ = () => tukinSheet_().getDataRange().getDisplayValues().slice(1);

function simpanTukin(token, bulan, nip, total, telat, alpa, sakit) {
  auth_(token);
  cekGuru(nip);
  const angka = [total, telat, alpa, sakit].map(x => x === '' ? NaN : Number(x));
  if (!/^\d{4}-\d{2}$/.test(bulan) || !angka.every(x => x >= 0) || angka.slice(1).some(x => x > 100)) {
    throw new Error('Isi bulan, total Tukin, dan persentase (0-100).');
  }
  kunci_(() => {
    const s = tukinSheet_();
    const i = barisTukin_().findIndex(r => r[0] === bulan && r[1] === nip);
    s.getRange(i >= 0 ? i + 2 : s.getLastRow() + 1, 1, 1, 6).setNumberFormat('@')
      .setValues([[bulan, nip, ...angka.map(String)]]);
  });
}
function hapusTukin(token, bulan, nip) {
  auth_(token);
  kunci_(() => {
    const i = barisTukin_().findIndex(r => r[0] === bulan && r[1] === nip);
    if (i >= 0) tukinSheet_().deleteRow(i + 2);
  });
}
function rekapTukin(token, bulan) {
  const hadir = {};
  rekapBulanan(token, bulan).slice(1).forEach(r => hadir[r[0]] = { nama: r[1], n: r.slice(-5) });
  return barisTukin_().filter(r => r[0] === bulan && hadir[r[1]]).map(([, nip, ...v]) => {
    const [total, pT, pA, pS] = v.map(Number);
    const [, nT, nI, nS, nA] = hadir[nip].n;
    const potong = (n, p) => Math.round(total * p / 100 * n);
    const potT = potong(nT, pT), potA = potong(nA, pA), potS = potong(nS, pS);
    const jumlah = Math.min(total, potT + potA + potS);
    return [nip, hadir[nip].nama, total, pT, pA, pS, nT, potT, nA, potA, nS, potS, nI, jumlah, total - jumlah];
  });
}
function unduhTukin(token, bulan, format) {
  const rp = x => 'Rp ' + String(x).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const isi = rekapTukin(token, bulan).map(([nip, nama, total, pT, pA, pS, nT, potT, nA, potA, nS, potS, nI, jumlah, bersih]) =>
    [nip, nama, rp(total), `${nT} x ${pT}%`, rp(potT), `${nA} x ${pA}%`, rp(potA), `${nS} x ${pS}%`, rp(potS), nI, rp(jumlah), rp(bersih)]);
  return ekspor_([['NIP', 'Nama', 'Total Tukin', 'Terlambat', 'Potongan', 'Alpa', 'Potongan', 'Sakit', 'Potongan', 'Izin', 'Total potongan', 'Bersih diterima'], ...isi],
    'Tukin_' + bulan, format, auth_(token));
}

function versi() { return 20; }

// ---------- Penentuan masuk/pulang (mendukung shift malam) ----------
const menit_ = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const jam_ = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
// Menit dihitung dari 00:00 tanggal mulai shift; nilai >= 1440 berarti keesokan harinya
function rentang_(h) {
  const m = menit_(h.masuk);
  const setelah = (t, batas) => { const x = menit_(t); return x < batas ? x + 1440 : x; };
  const b = setelah(h.batas, m), p = setelah(h.pulang, b);
  return { m, b, p, a: h.akhir ? setelah(h.akhir, p) : null };
}
function tentukan_(hariIni, kemarin, kini, jadwal, libur, data) {
  const shiftTgl = tgl => {
    const h = jadwal[new Date(tgl + 'T00:00:00Z').getUTCDay()];
    return !libur[tgl] && h.masuk ? rentang_(h) : null;
  };
  // 1. Masih dalam shift malam yang dimulai kemarin?
  let tgl = kemarin, r = shiftTgl(kemarin), t = kini + 1440;
  const baris = x => data.filter(d => d[0] === x);
  const malam = r && r.p >= 1440 && t <= (r.a || r.p + 240) &&
    !baris(kemarin).some(d => d[4] === 'Pulang' || ABSEN.includes(d[6])) &&
    (baris(kemarin).length || t < r.p);
  // 2. Jika tidak, shift hari ini
  if (!malam) {
    tgl = hariIni;
    r = shiftTgl(hariIni);
    t = kini;
    if (libur[hariIni]) throw new Error('Hari ini libur: ' + libur[hariIni]);
    if (!r) throw new Error('Hari ini libur.');
  }
  const ada = baris(tgl);
  if (ada.some(d => ABSEN.includes(d[6]))) throw new Error('Anda tercatat ' + ada[0][6] + '. Hubungi admin.');
  if (ada.length >= 2) throw new Error('Presensi masuk dan pulang sudah lengkap.');
  if (!ada.length) {
    if (t < r.m) throw new Error('Absen masuk dibuka pukul ' + jam_(r.m) + '.');
    return { tgl, jenis: 'Masuk', status: t > r.b ? 'Terlambat' : 'Tepat waktu' };
  }
  if (t < r.p) throw new Error('Absen pulang baru bisa pukul ' + jam_(r.p) + (r.p >= 1440 && !malam ? ' besok.' : '.'));
  if (r.a && t > r.a) throw new Error('Batas absen pulang pukul ' + jam_(r.a) + ' sudah lewat.');
  return { tgl, jenis: 'Pulang', status: 'Pulang' };
}

function sesi(token) { return auth_(token); }
function keluar(token) { CacheService.getScriptCache().remove(String(token)); }

// ---------- Penandatangan rekap ----------
const atasan_ = () => JSON.parse(props.getProperty('ATASAN') || '{}');
function getAtasan(token) { auth_(token); return atasan_(); }
function setAtasan(token, tempat, tanggal, nama, nip) {
  auth_(token);
  const [t, n, id] = [tempat, nama, nip].map(x => String(x || '').trim());
  if (tanggal && !/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) throw new Error('Tanggal tidak valid.');
  props.setProperty('ATASAN', JSON.stringify({ tempat: t, tanggal, nama: n, nip: id }));
}
// Blok tanda tangan di bawah tabel sebelah kanan
function tandaTangan_(s, baris, jumlahKolom) {
  const a = atasan_();
  if (!a.nama) return;
  let mulai = jumlahKolom, lebar = s.getColumnWidth(mulai);
  while (mulai > 1 && lebar < 260) lebar += s.getColumnWidth(--mulai);
  const tgl = tanggal_(a.tanggal || now_('yyyy-MM-dd'));
  [(a.tempat ? a.tempat + ', ' : '') + tgl,
    ('Kepala ' + (props.getProperty('SEKOLAH') || '')).trim(),
    '', '', '', a.nama, a.nip ? 'NIP. ' + a.nip : ''].forEach((teks, i) => {
    const sel = s.getRange(baris + i, mulai, 1, jumlahKolom - mulai + 1).merge()
      .setNumberFormat('@').setValue(teks).setHorizontalAlignment('left');
    if (i === 5) sel.setFontWeight('bold').setFontLine('underline');
  });
}

// ---------- Pengaturan cetak ----------
function cetak_(x, lanskap) {
  x = x || {};
  const cm = v => v !== '' && v >= 0 && v <= 5 ? Number(v) : 1.5;
  return { satu: !!x.satu, kertas: x.kertas === 'F4' ? 'F4' : 'A4', lanskap, kiri: cm(x.kiri), kanan: cm(x.kanan), atas: cm(x.atas), bawah: cm(x.bawah) };
}
// Ekspor xlsx tidak membawa setelan cetak, jadi ditulis langsung ke dalam berkasnya
function aturCetakXlsx_(blob, c, namaSheet, barisJudul) {
  const tipe = blob.getContentType();
  const berkas = Utilities.unzip(blob.setContentType('application/zip')).map(f => {
    const nama = f.getName();
    let xml;
    if (nama === 'xl/worksheets/sheet1.xml') xml = xmlLembar_(f.getDataAsString(), c);
    else if (nama === 'xl/workbook.xml') xml = xmlBuku_(f.getDataAsString(), namaSheet, barisJudul);
    else return f;
    return Utilities.newBlob('', 'application/xml', nama).setDataFromString(xml, 'UTF-8');
  });
  return Utilities.zip(berkas).setContentType(tipe);
}
function xmlLembar_(xml, c) {
  const inci = cm => (cm / 2.54).toFixed(3);
  const atur = '<printOptions horizontalCentered="1"/>' +
    `<pageMargins left="${inci(c.kiri)}" right="${inci(c.kanan)}" top="${inci(c.atas)}" bottom="${inci(c.bawah)}" header="0" footer="0"/>` +
    `<pageSetup paperSize="${c.kertas === 'F4' ? 14 : 9}" orientation="${c.lanskap ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`;
  return xml
    .replace(/<sheetPr[^>]*\/>|<sheetPr[\s\S]*?<\/sheetPr>/, '')
    .replace(/<(printOptions|pageMargins|pageSetup)\b[^>]*\/>/g, '')
    .replace(/<worksheet\b[^>]*>/, m => m + '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>')
    .replace(/<headerFooter|<drawing|<legacyDrawing|<\/worksheet>/, m => atur + m);
}
function xmlBuku_(xml, namaSheet, baris) { // ulangi judul kolom di tiap halaman
  return xml.replace(/<definedNames\s*\/>|<definedNames>[\s\S]*?<\/definedNames>/, '')
    .replace('</sheets>', `</sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${namaSheet}'!$${baris}:$${baris}</definedName></definedNames>`);
}

// ---------- Lisensi (hanya superadmin) ----------
const lisensi_ = () => JSON.parse(props.getProperty('LISENSI') || '[]');
function super_(token) {
  auth_(token);
  if (CacheService.getScriptCache().get(token) !== 'superadmin') throw new Error('Hanya superadmin.');
}
function peran(token) { auth_(token); return CacheService.getScriptCache().get(token) === 'superadmin'; }
function statusLisensi() {
  const l = lisensi_().find(x => x.kode === props.getProperty('KODE_AKTIF'));
  const kini = now_('yyyy-MM-dd');
  return l ? { aktif: l.mulai <= kini && kini <= l.akhir, nama: l.nama, akhir: l.akhir } : { aktif: false };
}
function daftarLisensi(token) { super_(token); return lisensi_(); }
function buatLisensi(token, nama, mulai, akhir) {
  super_(token);
  nama = String(nama).trim();
  if (!nama || !mulai || !akhir || mulai > akhir) throw new Error('Isi nama pengguna, tanggal mulai, dan tanggal akhir.');
  kunci_(() => {
    const kode = Utilities.getUuid().replace(/-/g, '').slice(0, 16).toUpperCase().match(/.{4}/g).join('-');
    props.setProperty('LISENSI', JSON.stringify([{ nama, mulai, akhir, kode }, ...lisensi_()].slice(0, 40)));
  });
  return lisensi_();
}
function hapusLisensi(token, kode) {
  super_(token);
  kunci_(() => props.setProperty('LISENSI', JSON.stringify(lisensi_().filter(x => x.kode !== kode))));
  return lisensi_();
}
function batasi_(kunci) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(kunci) || 0);
  if (n >= 10) throw new Error('Terlalu banyak percobaan. Tunggu 5 menit.');
  return () => cache.put(kunci, String(n + 1), 300);
}
function aktifkanLisensi(kode) {
  const gagal = batasi_('gagal_lisensi');
  kode = String(kode).trim().toUpperCase();
  const l = lisensi_().find(x => x.kode === kode);
  const kini = now_('yyyy-MM-dd');
  if (!l || kini < l.mulai || kini > l.akhir) { gagal(); throw new Error('Kode salah atau di luar masa berlaku.'); }
  props.setProperty('KODE_AKTIF', kode);
  return statusLisensi();
}

// ---------- Kunci layar penuh ----------
function setKunci(token, password) {
  auth_(token);
  if (String(password).length < 4) throw new Error('Password layar minimal 4 karakter.');
  const salt = Utilities.getUuid();
  props.setProperty('KUNCI', JSON.stringify({ salt, hash: hash_(password, salt) }));
}
function cekKunci(password) { // password null = cek apakah sudah dibuat
  const k = JSON.parse(props.getProperty('KUNCI') || 'null');
  if (!k) throw new Error('Admin belum membuat password layar penuh (menu Identitas).');
  if (password === null) return true;
  const gagal = batasi_('gagal_layar');
  if (hash_(password, k.salt) !== k.hash) { gagal(); throw new Error('Password layar salah.'); }
  return true;
}

// ---------- Pencarian pegawai (NIP disamarkan) ----------
const kunciCari_ = nip => '#' + hash_(nip, 'cari').slice(0, 16);
function asli_(x) {
  x = String(x).trim();
  if (x[0] !== '#') return x;
  const r = rows_('Pegawai').find(r => kunciCari_(r[0]) === x);
  return r ? r[0] : '';
}
function cariPegawai(q) {
  q = String(q).trim().toLowerCase();
  const nomor = /^\d{1,4}$/.test(q);
  if (!nomor && q.length < 3) return [];
  const urut = peringkat_();
  return rows_('Pegawai').sort((a, b) => urut(a[0]).localeCompare(urut(b[0])))
    .map((r, i) => ({ no: i + 1, nama: r[1], ujung: r[0].slice(-4), nip: r[0] }))
    .filter(p => nomor ? p.no === Number(q) : p.nama.toLowerCase().includes(q))
    .slice(0, 5).map(({ nip, ...p }) => ({ ...p, kunci: kunciCari_(nip) }));
}

// ---------- Rekap harian lengkap dengan foto (F4) ----------
function unduhFoto(token, dari, sampai, format) {
  const admin = auth_(token);
  const data = rekapHarian(token, dari, sampai);
  if (!data.length) throw new Error('Belum ada presensi pada rentang tanggal ini.');
  if (data.length > 100) throw new Error(`Ada ${data.length} baris. Persempit tanggal (maksimal 100 baris sekali unduh).`);
  const isi = [['No', 'Tanggal', 'Nama', 'NIP', 'Jam masuk', 'Foto masuk', 'Jam pulang', 'Foto pulang', 'Keterangan'],
    ...data.map((r, i) => [i + 1, r[0], r[2], r[1], r[3], '', r[4], '', r[5]])];
  return ekspor_(isi, `Rekap_Foto_${dari}_sd_${sampai}`, format, admin, [],
    judul_('Tanggal ' + tanggal_(dari) + ' s.d. ' + tanggal_(sampai)),
    { kertas: 'F4', orientasi: 'Potret', kiri: 1, kanan: 1, atas: 1, bawah: 1 }, data.map(r => [r[6], r[7]]));
}
function pasangFoto_(s, awal, foto) {
  s.setColumnWidth(6, 80).setColumnWidth(8, 80);
  foto.forEach((pasangan, i) => {
    s.setRowHeight(awal + 1 + i, 100);
    pasangan.forEach((url, k) => {
      const id = String(url).match(/[-\w]{25,}/);
      if (!id) return;
      try {
        const blob = DriveApp.getFileById(id[0]).getBlob();
        if (!blob.getContentType().startsWith('image/')) return;
        const img = s.insertImage(blob, k ? 8 : 6, awal + 1 + i, 3, 3);
        const skala = Math.min(74 / img.getWidth(), 94 / img.getHeight());
        img.setWidth(Math.round(img.getWidth() * skala)).setHeight(Math.round(img.getHeight() * skala));
      } catch (e) { console.log('Foto tidak terbaca: ' + e.message); }
    });
  });
}

// ---------- Backup & restore ----------
const TABEL = { Pegawai: 7, Presensi: 7, Tukin: 6 };
const SETELAN = ['JADWAL', 'LOKASI', 'LIBUR', 'SEKOLAH', 'ATASAN', 'ADMIN', 'KUNCI', 'NAMA_ADMIN'];
function backup(token) {
  auth_(token);
  tukinSheet_();
  const data = { app: 'presensi', waktu: now_('yyyy-MM-dd_HHmm'), tabel: {}, setelan: {} };
  Object.entries(TABEL).forEach(([n, k]) => data.tabel[n] = rows_(n).map(r => Array.from({ length: k }, (_, i) => r[i] || '')));
  SETELAN.forEach(k => { const v = props.getProperty(k); if (v !== null) data.setelan[k] = v; });
  return data;
}
function restore(token, data) {
  auth_(token);
  const sah = data && data.app === 'presensi' && data.tabel && data.setelan &&
    Object.entries(TABEL).every(([n, k]) => Array.isArray(data.tabel[n]) && data.tabel[n].every(r => r.length === k));
  if (!sah) throw new Error('Berkas backup tidak valid.');
  kunci_(() => {
    tukinSheet_();
    Object.entries(TABEL).forEach(([n, k]) => {
      const s = sheet_(n), isi = data.tabel[n];
      if (isi.length + 1 > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), isi.length + 1 - s.getMaxRows());
      if (s.getLastRow() > 1) s.getRange(2, 1, s.getLastRow() - 1, k).clearContent();
      if (isi.length) s.getRange(2, 1, isi.length, k).setNumberFormat('@').setValues(isi);
    });
    SETELAN.forEach(k => { if (typeof data.setelan[k] === 'string') props.setProperty(k, data.setelan[k]); });
  });
  return 'Data berhasil dipulihkan.';
}

// ---------- Unduh data pegawai & jadwal ----------
function unduhPegawai(token, format, cetak) {
  const admin = auth_(token);
  const urut = peringkat_();
  const data = rows_('Pegawai').sort((a, b) => urut(a[0]).localeCompare(urut(b[0])))
    .map((r, i) => [i + 1, r[1], r[0], r[2] || '-', r[3] || '-', r[4] || '-', r[5] || '-', shift_(r[6]) + 1])
    .sort((a, b) => a[7] - b[7] || a[0] - b[0]);
  const instansi = props.getProperty('SEKOLAH') || '';
  return ekspor_([['No urut', 'Nama', 'NIP', 'Jabatan', 'Status', 'Jenis PTK', 'Golongan', 'Shift'], ...data],
    'Data_Pegawai', format, admin, [], [('Daftar Pegawai ' + instansi).trim(), 'Per ' + tanggal_(now_('yyyy-MM-dd'))], cetak);
}
function unduhJadwal(token, bulan, cetak) {
  const admin = auth_(token);
  if (!/^\d{4}-\d{2}$/.test(bulan)) throw new Error('Pilih bulan.');
  const [th, bl] = bulan.split('-').map(Number);
  const jadwal = jadwal_(), libur = libur_();
  const hari = 'Minggu Senin Selasa Rabu Kamis Jumat Sabtu'.split(' ');
  const isi = [['Tanggal', 'Hari', 'Shift 1', 'Shift 2', 'Shift 3', 'Keterangan']];
  for (let d = 1; d <= new Date(th, bl, 0).getDate(); d++) {
    const tgl = `${bulan}-${String(d).padStart(2, '0')}`, h = new Date(th, bl - 1, d).getDay();
    const shift = jadwal.map(j => libur[tgl] ? 'Libur' : j[h].masuk ? `${j[h].masuk} (${j[h].batas}) - ${j[h].pulang}` : 'Tidak presensi');
    isi.push([d, hari[h], ...shift, libur[tgl] || (shift.every(x => x === 'Tidak presensi') ? 'Libur mingguan' : '-')]);
  }
  const instansi = props.getProperty('SEKOLAH') || '';
  return ekspor_(isi, 'Jadwal_' + bulan, 'pdf', admin, ['Format jam: masuk (batas terlambat) - pulang'],
    [('Jadwal Presensi Pegawai ' + instansi).trim(), 'Bulan ' + tanggal_(bulan)], { ...cetak, satu: true });
}