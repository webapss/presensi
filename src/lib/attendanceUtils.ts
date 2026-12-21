import {
  ABSEN_STATUSES,
  DaySchedule,
  Employee,
  GOLONGAN_LIST,
  Holiday,
  LocationPoint,
  STATUS_KEPEGAWAIAN_LIST,
  ShiftCode,
} from './types';

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizePhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  return digits;
}

export function formatPhoneDisplay(raw: string): string {
  const p = normalizePhone(raw);
  if (!p) return '-';
  if (p.startsWith('62')) return '+' + p;
  return p;
}

export function todayIso(date = new Date()): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function yesterdayIso(date = new Date()): string {
  const y = new Date(date.getTime() - 86400000);
  return todayIso(y);
}

export function currentTimeStr(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function currentMonthIso(date = new Date()): string {
  return todayIso(date).slice(0, 7);
}

export function formatIndoDate(t: string): string {
  if (!t) return '';
  const parts = t.split('-').map(Number);
  const bln = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ][parts[1] - 1];
  if (!bln) return t;
  return (parts[2] ? `${parts[2]} ` : '') + `${bln} ${parts[0]}`;
}

export function formatRupiah(val: number): string {
  return 'Rp ' + Math.round(val).toLocaleString('id-ID');
}

export function shiftIndex(shift?: string): 0 | 1 | 2 {
  if (shift === '2') return 1;
  if (shift === '3') return 2;
  return 0;
}

export function normalizeShiftCode(shift?: string): ShiftCode {
  if (shift === '2') return '2';
  if (shift === '3') return '3';
  return '1';
}

export function employeeRankKey(e: Pick<Employee, 'status' | 'golongan' | 'name'>): string {
  const sIdx = STATUS_KEPEGAWAIAN_LIST.indexOf(e.status);
  const gIdx = GOLONGAN_LIST.indexOf(e.golongan as (typeof GOLONGAN_LIST)[number]);
  const sKey = String(sIdx < 0 ? 99 : sIdx).padStart(2, '0');
  const gKey = String(gIdx < 0 ? 99 : gIdx).padStart(2, '0');
  return `${sKey}${gKey}${e.name.toLowerCase()}`;
}

export function sortEmployeesByRank<T extends Pick<Employee, 'status' | 'golongan' | 'name'>>(list: T[]): T[] {
  return [...list].sort((a, b) => employeeRankKey(a).localeCompare(employeeRankKey(b)));
}

export const timeToMinutes = (t: string): number =>
  Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export const minutesToTime = (m: number): string =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function scheduleRange(h: DaySchedule) {
  const m = timeToMinutes(h.masuk);
  const after = (t: string, limit: number) => {
    const x = timeToMinutes(t);
    return x < limit ? x + 1440 : x;
  };
  const b = after(h.batas, m);
  const p = after(h.pulang, b);
  return { m, b, p, a: h.akhir ? after(h.akhir, p) : null };
}

export interface SimpleAttendanceState {
  date: string;
  status: string;
  masukTime: string;
  pulangTime: string;
}

export function determineAttendanceAction(params: {
  today: string;
  yesterday: string;
  nowMinutes: number;
  weekSchedule: DaySchedule[];
  holidaysMap: Record<string, Holiday | string>;
  recentRecords: SimpleAttendanceState[];
}): { date: string; kind: 'Masuk' | 'Pulang'; status: 'Tepat waktu' | 'Terlambat' | 'Pulang' } {
  const { today, yesterday, nowMinutes, weekSchedule, holidaysMap, recentRecords } = params;

  const holidayLabel = (tgl: string): string => {
    const val = holidaysMap[tgl];
    if (!val) return '';
    return typeof val === 'string' ? val : val.description;
  };

  const shiftRangeFor = (tgl: string) => {
    const h = weekSchedule[new Date(`${tgl}T00:00:00Z`).getUTCDay()];
    if (holidayLabel(tgl) || !h || !h.masuk || !h.batas || !h.pulang) return null;
    return scheduleRange(h);
  };

  const byDate = (tgl: string) => recentRecords.find((r) => r.date === tgl) || null;

  // 1. Check active overnight shift started yesterday
  let targetDate = yesterday;
  let range = shiftRangeFor(yesterday);
  let t = nowMinutes + 1440;
  const yRec = byDate(yesterday);
  const isOvernight = Boolean(
    range &&
      range.p >= 1440 &&
      t <= (range.a ?? range.p + 240) &&
      !(yRec && (yRec.pulangTime !== '-' && yRec.pulangTime !== '' || ABSEN_STATUSES.includes(yRec.status as never))) &&
      (yRec || t < range.p)
  );

  // 2. Otherwise evaluate today's shift
  if (!isOvernight) {
    targetDate = today;
    range = shiftRangeFor(today);
    t = nowMinutes;
    const hLabel = holidayLabel(today);
    if (hLabel) throw new Error(`Hari ini libur: ${hLabel}.`);
    if (!range) throw new Error('Hari ini libur mingguan sesuai jadwal shift.');
  }

  const existing = byDate(targetDate);
  if (existing && ABSEN_STATUSES.includes(existing.status as never)) {
    throw new Error(`Anda tercatat ${existing.status}. Hubungi admin jika ada perubahan.`);
  }
  const hasMasuk = Boolean(existing && existing.masukTime && existing.masukTime !== '-');
  const hasPulang = Boolean(existing && existing.pulangTime && existing.pulangTime !== '-');

  if (hasMasuk && hasPulang) {
    throw new Error('Presensi masuk dan pulang untuk shift ini sudah lengkap.');
  }
  if (!hasMasuk) {
    if (t < range!.m) {
      throw new Error(`Absen masuk dibuka pukul ${minutesToTime(range!.m)}.`);
    }
    return {
      date: targetDate,
      kind: 'Masuk',
      status: t > range!.b ? 'Terlambat' : 'Tepat waktu',
    };
  }
  if (t < range!.p) {
    throw new Error(
      `Absen pulang baru bisa dilakukan pukul ${minutesToTime(range!.p)}${range!.p >= 1440 && !isOvernight ? ' besok.' : '.'}`
    );
  }
  if (range!.a && t > range!.a) {
    throw new Error(`Batas absen pulang pukul ${minutesToTime(range!.a)} sudah lewat.`);
  }
  return { date: targetDate, kind: 'Pulang', status: 'Pulang' };
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const a =
    Math.sin(rad(lat1 - lat2) / 2) ** 2 +
    Math.cos(rad(lat2)) * Math.cos(rad(lat1)) * Math.sin(rad(lng1 - lng2) / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.sqrt(a)));
}

export function validateGeofence(
  coords: { lat: number; lng: number } | null,
  points: LocationPoint[]
): { ok: true; matchedName?: string; distance?: number } | { ok: false; error: string } {
  const validPoints = points
    .filter((p) => p.lat !== '' && p.lng !== '' && p.radius !== '')
    .map((p) => ({
      nama: p.nama || 'Titik Presensi',
      lat: Number(p.lat),
      lng: Number(p.lng),
      radius: Number(p.radius),
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.radius > 0);

  if (!validPoints.length) return { ok: true };
  if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) {
    return { ok: false, error: 'Lokasi GPS tidak terbaca. Aktifkan izin lokasi di perangkat Anda.' };
  }

  const results = validPoints.map((p) => ({
    ...p,
    jarak: haversineMeters(coords.lat, coords.lng, p.lat, p.lng),
  }));
  const inside = results.find((r) => r.jarak <= r.radius);
  if (inside) return { ok: true, matchedName: inside.nama, distance: inside.jarak };

  const nearest = results.sort((a, b) => a.jarak - a.radius - (b.jarak - b.radius))[0];
  return {
    ok: false,
    error: `Anda di luar area presensi: ${nearest.jarak} m dari ${nearest.nama} (batas ${nearest.radius} m).`,
  };
}

export function captureVideoDataUrl(video: HTMLVideoElement, maxWidth = 360, quality = 0.65): string {
  const canvas = document.createElement('canvas');
  const ratio = video.videoHeight && video.videoWidth ? video.videoHeight / video.videoWidth : 0.75;
  canvas.width = maxWidth;
  canvas.height = Math.round(maxWidth * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function resizeImageToDataUrl(file: File, maxDim = 240, mime: 'image/png' | 'image/jpeg' = 'image/png', quality = 0.85): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL(mime, quality);
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas.'));
    reader.readAsDataURL(file);
  });
}

export function renderWaTemplate(
  template: string,
  vars: {
    nama?: string;
    nip?: string;
    tanggal?: string;
    jam?: string;
    jenis?: string;
    status?: string;
    instansi?: string;
    keterangan?: string;
  }
): string {
  return template
    .replaceAll('{nama}', vars.nama || '-')
    .replaceAll('{nip}', vars.nip || '-')
    .replaceAll('{tanggal}', vars.tanggal || '-')
    .replaceAll('{jam}', vars.jam || '-')
    .replaceAll('{jenis}', vars.jenis || '-')
    .replaceAll('{status}', vars.status || '-')
    .replaceAll('{instansi}', vars.instansi || 'Instansi')
    .replaceAll('{keterangan}', vars.keterangan || '-');
}

export function buildWaMeUrl(phone: string, message: string): string {
  const normalized = normalizePhone(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function generateLicenseCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return hex.match(/.{4}/g)!.join('-');
}

export function isValidScheduleWeek(week: DaySchedule[]): boolean {
  return (
    week.length === 7 &&
    week.every((h) => {
      if (!h.masuk && !h.batas && !h.pulang && !h.akhir) return true;
      if (!h.masuk || !h.batas || !h.pulang) return false;
      const r = scheduleRange(h);
      return (r.a ?? r.p) - r.m < 1440;
    })
  );
}
