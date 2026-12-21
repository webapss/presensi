export type UserRole = 'superadmin' | 'admin' | 'operator' | 'viewer' | 'pending';
export type InviteRole = 'admin' | 'operator' | 'viewer';
export type EmployeeStatus = '' | 'PNS' | 'PPPK' | 'PPPKPW' | 'TKS';
export type ShiftCode = '1' | '2' | '3';
export type AttendanceStatus = 'Tepat waktu' | 'Terlambat' | 'Izin' | 'Sakit' | 'Alpa';
export type WaEventType =
  | 'masuk'
  | 'terlambat'
  | 'pulang'
  | 'belum_absen'
  | 'izin_sakit_alpa'
  | 'rekap_bulanan'
  | 'kustom';

export interface UserProfile {
  uid: string;
  email: string;
  emailHash: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserInvite {
  id: string;
  email: string;
  displayName: string;
  role: InviteRole;
  notes: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface Employee {
  nip: string;
  name: string;
  phone: string;
  jabatan: string;
  status: EmployeeStatus;
  jenisPtk: string;
  golongan: string;
  shift: ShiftCode;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KioskEmployee {
  key: string;
  no: number;
  name: string;
  nipLast4: string;
  nipHash: string;
  shift: ShiftCode;
  active: boolean;
  updatedAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  date: string;
  nip: string;
  name: string;
  shift: ShiftCode;
  status: AttendanceStatus;
  masukTime: string;
  pulangTime: string;
  hasMasukPhoto: boolean;
  hasPulangPhoto: boolean;
  hasSurat: boolean;
  notes: string;
  waNotifiedMasuk: boolean;
  waNotifiedPulang: boolean;
  recordedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceMedia {
  attendanceId: string;
  kind: 'masuk' | 'pulang' | 'surat';
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  dataUrl: string;
  uploadedBy: string;
  createdAt?: unknown;
}

export interface Holiday {
  date: string;
  description: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface TukinRecord {
  id: string;
  month: string;
  nip: string;
  total: number;
  pctLate: number;
  pctAlpha: number;
  pctSick: number;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface WaLog {
  id: string;
  date: string;
  nip: string;
  employeeName: string;
  phone: string;
  eventType: WaEventType;
  channel: 'gateway_api' | 'wa_me';
  message: string;
  status: 'terkirim' | 'gagal' | 'dibuka_wa';
  errorDetail: string;
  sentBy: string;
  sentByName: string;
  createdAt?: unknown;
}

export interface LicenseRecord {
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface SchoolSettings {
  schoolName: string;
  logoDataUrl: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface SignatorySettings {
  place: string;
  date: string;
  name: string;
  nip: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface LocationPoint {
  nama: string;
  lat: string;
  lng: string;
  radius: string;
}

export interface LocationsSettings {
  items: LocationPoint[];
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface DaySchedule {
  masuk: string;
  batas: string;
  pulang: string;
  akhir: string;
}

export interface SchedulesSettings {
  shift1: DaySchedule[];
  shift2: DaySchedule[];
  shift3: DaySchedule[];
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface KioskLockSettings {
  salt: string;
  hash: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface LicenseSettings {
  enforceLicense: boolean;
  activeCode: string;
  activeName: string;
  activeStart: string;
  activeEnd: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface WaTemplatesSettings {
  masuk: string;
  terlambat: string;
  pulang: string;
  belumAbsen: string;
  izinSakitAlpa: string;
  rekapBulanan: string;
  autoSend: boolean;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface PrintConfig {
  orientasi: 'Potret' | 'Lanskap';
  kertas: 'A4' | 'F4';
  kiri: number;
  kanan: number;
  atas: number;
  bawah: number;
}

export interface WaGatewayStatus {
  configured: boolean;
  provider: string;
  modeLabel: string;
}

export const BOOTSTRAPPED_SUPERADMIN_EMAIL = 'kruismpndua@gmail.com';

export const HARI_LIST = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;

export const STATUS_KEPEGAWAIAN_LIST: EmployeeStatus[] = ['PNS', 'PPPK', 'PPPKPW', 'TKS'];

export const GOLONGAN_LIST = [
  'IV.d', 'IV.c', 'IV.b', 'IV.a',
  'III.d', 'III.c', 'III.b', 'III.a',
  'II.d', 'II.c', 'II.b', 'II.a',
  'XII', 'XI', 'X', 'IX', 'VIII', 'VII', 'VI', 'V', 'IV', 'III', 'II', 'I',
] as const;

export const ABSEN_STATUSES: AttendanceStatus[] = ['Izin', 'Sakit', 'Alpa'];

export const ROLE_LABELS: Record<UserRole, string> = {
  superadmin: 'Super Admin',
  admin: 'Administrator',
  operator: 'Operator',
  viewer: 'Pemantau',
  pending: 'Menunggu Persetujuan',
};

export const WA_EVENT_LABELS: Record<WaEventType, string> = {
  masuk: 'Absen Masuk',
  terlambat: 'Terlambat',
  pulang: 'Absen Pulang',
  belum_absen: 'Pengingat Belum Absen',
  izin_sakit_alpa: 'Izin / Sakit / Alpa',
  rekap_bulanan: 'Rekap Bulanan',
  kustom: 'Pesan Kustom',
};

export const DEFAULT_EMPTY_WEEK = (): DaySchedule[] =>
  Array.from({ length: 7 }, () => ({ masuk: '', batas: '', pulang: '', akhir: '' }));

export const DEFAULT_SCHEDULES: SchedulesSettings = {
  shift1: Array.from({ length: 7 }, (_, i) =>
    i === 0
      ? { masuk: '', batas: '', pulang: '', akhir: '' }
      : { masuk: '06:00', batas: '07:15', pulang: '14:00', akhir: '' }
  ),
  shift2: DEFAULT_EMPTY_WEEK(),
  shift3: DEFAULT_EMPTY_WEEK(),
};

export const DEFAULT_WA_TEMPLATES: WaTemplatesSettings = {
  masuk:
    'Assalamu’alaikum / Selamat pagi, Yth. *{nama}*.\n\nPresensi *MASUK* Anda telah tercatat pada:\n• Tanggal: {tanggal}\n• Jam: {jam}\n• Status: {status}\n• Instansi: {instansi}\n\nTerima kasih dan selamat bertugas.',
  terlambat:
    'Assalamu’alaikum / Selamat pagi, Yth. *{nama}*.\n\nPresensi *MASUK* Anda tercatat pada:\n• Tanggal: {tanggal}\n• Jam: {jam}\n• Status: *{status}*\n• Instansi: {instansi}\n\nMohon memperhatikan jadwal masuk kerja berikutnya.',
  pulang:
    'Assalamu’alaikum / Selamat sore, Yth. *{nama}*.\n\nPresensi *PULANG* Anda telah tercatat pada:\n• Tanggal: {tanggal}\n• Jam: {jam}\n• Instansi: {instansi}\n\nTerima kasih atas dedikasi Anda hari ini.',
  belumAbsen:
    'Pengingat e-Presensi {instansi}\n\nYth. *{nama}*, sistem mencatat Anda *belum melakukan presensi* untuk tanggal {tanggal}. Mohon segera melakukan presensi atau menghubungi admin apabila terdapat kendala / izin.',
  izinSakitAlpa:
    'Pemberitahuan e-Presensi {instansi}\n\nYth. *{nama}*, status kehadiran Anda tanggal {tanggal} tercatat sebagai *{status}*. Jika ada kekeliruan data, silakan hubungi bagian kepegawaian.',
  rekapBulanan:
    'Rekap Kehadiran {instansi}\n\nYth. *{nama}*, berikut ringkasan kehadiran Anda:\n{keterangan}\n\nTerima kasih.',
  autoSend: false,
};

export const DEFAULT_PRINT_CONFIG = (orientasi: 'Potret' | 'Lanskap' = 'Potret'): PrintConfig => ({
  orientasi,
  kertas: 'A4',
  kiri: 1.5,
  kanan: 1.5,
  atas: 1.5,
  bawah: 1.5,
});
