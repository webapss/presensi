import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  LayoutDashboard,
  Lock,
  LogIn,
  MapPin,
  Maximize2,
  RefreshCw,
  Search,
  Unlock,
} from 'lucide-react';
import {
  DEFAULT_SCHEDULES,
  DEFAULT_WA_TEMPLATES,
  Employee,
  Holiday,
  KioskEmployee,
  LicenseSettings,
  LocationsSettings,
  SchedulesSettings,
  SchoolSettings,
  UserProfile,
  WaEventType,
  WaGatewayStatus,
  WaTemplatesSettings,
} from '../lib/types';
import {
  buildWaMeUrl,
  captureVideoDataUrl,
  currentTimeStr,
  determineAttendanceAction,
  formatIndoDate,
  renderWaTemplate,
  shiftIndex,
  timeToMinutes,
  todayIso,
  validateGeofence,
  yesterdayIso,
} from '../lib/attendanceUtils';
import {
  computeKioskNipHash,
  getAttendanceRecord,
  listEmployees,
  listHolidays,
  listKioskEmployees,
  logWaNotification,
  markAttendanceWaNotified,
  recordKioskAttendance,
  sendViaServerWaGateway,
  verifyKioskLockPassword,
} from '../lib/dataService';

interface KioskViewProps {
  school: SchoolSettings;
  userProfile: UserProfile | null;
  authReady: boolean;
  locations: LocationsSettings;
  schedules: SchedulesSettings;
  holidays: Holiday[];
  waTemplates: WaTemplatesSettings;
  waStatus: WaGatewayStatus;
  licenseSettings: LicenseSettings;
  onGoogleLogin: () => void;
  onOpenAdmin: () => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
  onRefresh: () => Promise<void>;
}

interface LastResult {
  employeeName: string;
  phone: string;
  kind: 'Masuk' | 'Pulang';
  status: string;
  time: string;
  date: string;
  waMessage: string;
  waAutoSent: boolean;
}

export function KioskView({
  school,
  userProfile,
  authReady,
  locations,
  schedules,
  holidays,
  waTemplates,
  waStatus,
  licenseSettings,
  onGoogleLogin,
  onOpenAdmin,
  onNotify,
  onRefresh,
}: KioskViewProps) {
  const [now, setNow] = useState(() => new Date());
  const [kioskIndex, setKioskIndex] = useState<KioskEmployee[]>([]);
  const [staffEmployees, setStaffEmployees] = useState<Employee[]>([]);
  const [queryText, setQueryText] = useState('');
  const [selectedKiosk, setSelectedKiosk] = useState<KioskEmployee | null>(null);
  const [resolvedFullNip, setResolvedFullNip] = useState('');
  const [matchedName, setMatchedName] = useState('');
  const [step, setStep] = useState<'search' | 'camera'>('search');
  const [submitting, setSubmitting] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string>('');
  const [lastResult, setLastResult] = useState<LastResult | null>(null);

  // Fullscreen kiosk lock
  const [locked, setLocked] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kiosk_locked') === '1';
    } catch {
      return false;
    }
  });
  const [lockModalOpen, setLockModalOpen] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const canRecord =
    userProfile &&
    userProfile.active &&
    ['superadmin', 'admin', 'operator'].includes(userProfile.role);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    listKioskEmployees()
      .then(setKioskIndex)
      .catch(() => {});
  }, [userProfile?.uid]);

  useEffect(() => {
    if (!canRecord) {
      setStaffEmployees([]);
      return;
    }
    listEmployees()
      .then(setStaffEmployees)
      .catch(() => {});
  }, [canRecord]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && locked) {
        setLockModalOpen(true);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [locked]);

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const todayStr = todayIso(now);
  const clockStr = currentTimeStr(now);
  const dateLabel = now.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const licenseExpired = useMemo(() => {
    if (!licenseSettings.enforceLicense) return false;
    if (!licenseSettings.activeCode || !licenseSettings.activeEnd) return true;
    return todayStr < licenseSettings.activeStart || todayStr > licenseSettings.activeEnd;
  }, [licenseSettings, todayStr]);

  // Search matching over non-PII kiosk index (or full staff list when signed in)
  const searchResults = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q || selectedKiosk) return [];
    const isNumber = /^\d{1,4}$/.test(q);
    if (isNumber) {
      return kioskIndex.filter((e) => e.no === Number(q)).slice(0, 6);
    }
    if (/^\d{5,}$/.test(q)) {
      if (canRecord) {
        const matched = staffEmployees.filter((e) => e.nip === q);
        return matched.map((m) => ({
          key: m.nip,
          no: 0,
          name: m.name,
          nipLast4: m.nip.slice(-4),
          nipHash: '',
          shift: m.shift,
          active: m.active,
        }));
      }
      return [];
    }
    if (q.length < 2) return [];
    return kioskIndex
      .filter((e) => e.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [queryText, kioskIndex, selectedKiosk, canRecord, staffEmployees]);

  // Match full NIP via hash when signed in
  const resolveEmployeeForKiosk = async (item: KioskEmployee | null, rawQuery: string) => {
    if (!canRecord) return null;
    const trimmed = rawQuery.trim();
    if (/^\d{5,}$/.test(trimmed)) {
      const byNip = staffEmployees.find((e) => e.nip === trimmed);
      if (byNip) return byNip;
    }
    if (item) {
      for (const emp of staffEmployees) {
        if (item.nipHash) {
          const h = await computeKioskNipHash(emp.nip);
          if (h === item.nipHash) return emp;
        } else if (emp.nip === item.key) {
          return emp;
        }
      }
    }
    return null;
  };

  const handleSelectSuggestion = (item: KioskEmployee) => {
    setSelectedKiosk(item);
    setMatchedName(item.name);
    setQueryText(item.name);
    setLastResult(null);
    if (canRecord && item.key && /^\d{5,}$/.test(item.key)) {
      setResolvedFullNip(item.key);
    }
  };

  const handleOpenCamera = async () => {
    if (!canRecord) {
      onNotify(
        'Hubungkan akun Operator / Admin terlebih dahulu melalui tombol Login di pojok kanan atas untuk mencatat presensi.',
        'warning'
      );
      return;
    }
    if (licenseExpired && userProfile?.role !== 'superadmin') {
      onNotify('Lisensi aplikasi belum aktif atau sudah berakhir. Hubungi Super Admin.', 'error');
      return;
    }
    const targetEmp = await resolveEmployeeForKiosk(selectedKiosk, queryText);
    if (!targetEmp) {
      onNotify('Pilih pegawai dari daftar pencarian atau masukkan NIP lengkap yang terdaftar.', 'warning');
      return;
    }

    setSelectedKiosk({
      key: targetEmp.nip,
      no: selectedKiosk?.no || 0,
      name: targetEmp.name,
      nipLast4: targetEmp.nip.slice(-4),
      nipHash: '',
      shift: targetEmp.shift,
      active: targetEmp.active,
    });
    setMatchedName(targetEmp.name);
    setResolvedFullNip(targetEmp.nip);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setStep('camera');
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 60);
    } catch {
      onNotify(
        'Kamera tidak dapat diakses. Izinkan akses kamera pada browser dan pastikan menggunakan HTTPS.',
        'error'
      );
    }
  };

  const handleCancelCamera = () => {
    stopCamera();
    setStep('search');
    setQueryText('');
    setSelectedKiosk(null);
    setMatchedName('');
    setResolvedFullNip('');
    setGpsStatus('');
  };

  const readCurrentPosition = () =>
    new Promise<{ lat: number; lng: number } | null>((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    });

  const handleRecordAttendance = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      onNotify('Kamera belum siap. Tunggu sebentar lalu coba lagi.', 'warning');
      return;
    }
    const emp = staffEmployees.find((e) => e.nip === resolvedFullNip);
    if (!emp) {
      onNotify('Data pegawai tidak ditemukan. Silakan cari ulang.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      // 1. Validate GPS geofence
      const validPoints = (locations.items || []).filter((p) => p.lat && p.lng && p.radius);
      if (validPoints.length > 0) {
        setGpsStatus('Memeriksa lokasi GPS...');
        const coords = await readCurrentPosition();
        const geo = validateGeofence(coords, validPoints);
        if (!geo.ok) {
          throw new Error(geo.error);
        }
        setGpsStatus(geo.matchedName ? `Lokasi valid: ${geo.matchedName} (${geo.distance} m)` : '');
      }

      // 2. Fetch fresh holidays & recent attendance records
      const freshHolidays = holidays.length ? holidays : await listHolidays();
      const holidaysMap = Object.fromEntries(freshHolidays.map((h) => [h.date, h]));
      const yesterday = yesterdayIso(new Date());
      const [todayRec, yesterdayRec] = await Promise.all([
        getAttendanceRecord(todayStr, emp.nip),
        getAttendanceRecord(yesterday, emp.nip),
      ]);
      const recent = [todayRec, yesterdayRec].filter(Boolean).map((r) => ({
        date: r!.date,
        status: r!.status,
        masukTime: r!.masukTime,
        pulangTime: r!.pulangTime,
      }));

      const weekList = [
        schedules.shift1 || DEFAULT_SCHEDULES.shift1,
        schedules.shift2 || DEFAULT_SCHEDULES.shift2,
        schedules.shift3 || DEFAULT_SCHEDULES.shift3,
      ];
      const activeWeek = weekList[shiftIndex(emp.shift)];
      const nowTime = currentTimeStr(new Date());
      const decision = determineAttendanceAction({
        today: todayStr,
        yesterday,
        nowMinutes: timeToMinutes(nowTime),
        weekSchedule: activeWeek,
        holidaysMap,
        recentRecords: recent,
      });

      // 3. Compress photo & save to Firestore
      const photoDataUrl = captureVideoDataUrl(video, 360, 0.65);
      await recordKioskAttendance({
        date: decision.date,
        nip: emp.nip,
        name: emp.name,
        shift: emp.shift,
        kind: decision.kind,
        status: decision.status,
        time: nowTime,
        photoDataUrl,
      });

      // 4. Prepare WhatsApp message (and auto-send if gateway active + autoSend on)
      const tplSet = waTemplates || DEFAULT_WA_TEMPLATES;
      const eventType: WaEventType =
        decision.kind === 'Pulang'
          ? 'pulang'
          : decision.status === 'Terlambat'
            ? 'terlambat'
            : 'masuk';
      const templateStr =
        eventType === 'pulang'
          ? tplSet.pulang
          : eventType === 'terlambat'
            ? tplSet.terlambat
            : tplSet.masuk;
      const waMessage = renderWaTemplate(templateStr, {
        nama: emp.name,
        nip: emp.nip,
        tanggal: formatIndoDate(decision.date),
        jam: nowTime,
        jenis: decision.kind,
        status: decision.status,
        instansi: school.schoolName || 'Instansi',
      });

      let waAutoSent = false;
      if (tplSet.autoSend && waStatus.configured && emp.phone) {
        const res = await sendViaServerWaGateway(emp.phone, waMessage);
        if (res.ok) {
          waAutoSent = true;
          await markAttendanceWaNotified(
            decision.date,
            emp.nip,
            decision.kind === 'Masuk' ? 'waNotifiedMasuk' : 'waNotifiedPulang'
          );
          await logWaNotification({
            date: decision.date,
            nip: emp.nip,
            employeeName: emp.name,
            phone: emp.phone,
            eventType,
            channel: 'gateway_api',
            message: waMessage,
            status: 'terkirim',
            sentByName: userProfile?.displayName || 'Sistem Kiosk',
          });
        } else {
          await logWaNotification({
            date: decision.date,
            nip: emp.nip,
            employeeName: emp.name,
            phone: emp.phone,
            eventType,
            channel: 'gateway_api',
            message: waMessage,
            status: 'gagal',
            errorDetail: res.error || 'Gagal',
            sentByName: userProfile?.displayName || 'Sistem Kiosk',
          });
        }
      }

      handleCancelCamera();
      setLastResult({
        employeeName: emp.name,
        phone: emp.phone,
        kind: decision.kind,
        status: decision.status,
        time: nowTime,
        date: decision.date,
        waMessage,
        waAutoSent,
      });
      onNotify(
        `${emp.name}, presensi ${decision.kind.toLowerCase()} tercatat pukul ${nowTime} (${decision.status}).`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan presensi.';
      onNotify(msg, 'error');
    } finally {
      setSubmitting(false);
      setGpsStatus('');
    }
  };

  const handleLockClick = async () => {
    if (locked) {
      setLockModalOpen(true);
      return;
    }
    try {
      await verifyKioskLockPassword('__check_exists__').catch((e) => {
        if (String(e?.message || '').includes('belum mengatur')) throw e;
      });
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen().catch(() => {});
      }
      setLocked(true);
      localStorage.setItem('kiosk_locked', '1');
      onNotify('Mode layar penuh terkunci diaktifkan.', 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Atur password layar penuh dulu.', 'warning');
    }
  };

  const handleUnlock = async () => {
    setUnlockBusy(true);
    try {
      const ok = await verifyKioskLockPassword(unlockPassword);
      if (!ok) {
        onNotify('Password layar penuh salah.', 'error');
        return;
      }
      setLocked(false);
      localStorage.removeItem('kiosk_locked');
      setUnlockPassword('');
      setLockModalOpen(false);
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      onNotify('Kunci layar penuh dibuka.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membuka kunci.', 'error');
    } finally {
      setUnlockBusy(false);
    }
  };

  const todayShiftPreview = useMemo(() => {
    const dayIdx = now.getDay();
    const s1 = (schedules.shift1 || DEFAULT_SCHEDULES.shift1)[dayIdx];
    const hToday = holidays.find((h) => h.date === todayStr);
    if (hToday) return `Libur · ${hToday.description}`;
    if (!s1 || !s1.masuk) return 'Libur mingguan';
    return `Shift 1 · Masuk ${s1.masuk} (batas ${s1.batas}) · Pulang ${s1.pulang}`;
  }, [schedules, holidays, now, todayStr]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7F6]">
      {/* Clean 3-zone top bar */}
      <header className="h-16 bg-white border-b border-[#DDE4E2] px-4 sm:px-8 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3 min-w-0">
          {school.logoDataUrl ? (
            <img
              src={school.logoDataUrl}
              alt={school.schoolName || 'Logo instansi'}
              referrerPolicy="no-referrer"
              className="w-8 h-8 object-contain shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-[#0F5E56] text-white flex items-center justify-center text-xs font-bold shrink-0">
              EP
            </div>
          )}
          <span className="font-semibold text-[#142422] tracking-tight truncate whitespace-nowrap">
            e-Presensi Pegawai
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#566B68]">
          <span className="whitespace-nowrap shrink-0 text-[#142422]">Terminal Kiosk</span>
          <span aria-hidden="true" className="text-[#CBD5D3]">·</span>
          <span className="whitespace-nowrap shrink-0 truncate max-w-[260px]">
            {school.schoolName || 'Instansi Anda'}
          </span>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {!locked && authReady && (
            userProfile ? (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] transition-colors whitespace-nowrap shrink-0"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>Dashboard</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoogleLogin}
                className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-4 h-4" />
                <span>Login Google</span>
              </button>
            )
          )}
          {locked && (
            <button
              type="button"
              onClick={() => setLockModalOpen(true)}
              className="flex items-center gap-2 px-3.5 py-2 text-sm font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6] transition-colors whitespace-nowrap shrink-0"
            >
              <Unlock className="w-4 h-4" />
              <span>Buka Kunci</span>
            </button>
          )}
        </div>
      </header>

      {/* Main 1440px-ready 2-column split canvas */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-8 py-8 sm:py-12 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left column: Agency identity + Live Clock */}
          <section className="lg:col-span-5 bg-white border border-[#DDE4E2] rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-8">
            <div className="space-y-6">
              {school.logoDataUrl && (
                <img
                  src={school.logoDataUrl}
                  alt={school.schoolName || 'Logo instansi'}
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 object-contain"
                />
              )}
              <div className="space-y-2">
                <p className="text-sm font-medium text-[#0F5E56]">
                  {school.schoolName || 'Portal Kehadiran Pegawai'}
                </p>
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#142422] text-balance leading-tight">
                  Presensi cepat, akurat, dan terhubung WhatsApp
                </h1>
              </div>

              <div className="pt-4 border-t border-[#EAEFEE] space-y-1.5">
                <div className="font-mono text-4xl sm:text-5xl font-medium text-[#142422] tabular-nums tracking-tight">
                  {clockStr}
                </div>
                <p className="text-sm text-[#566B68]">{dateLabel}</p>
              </div>
            </div>

            <div className="space-y-4 pt-6 border-t border-[#EAEFEE]">
              <div className="text-xs text-[#566B68] space-y-1">
                <p className="font-medium text-[#142422]">Jadwal Hari Ini</p>
                <p>{todayShiftPreview}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRefresh()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#142422] bg-[#EEF3F2] hover:bg-[#DFE8E6] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Segarkan</span>
                </button>
                <button
                  type="button"
                  onClick={handleLockClick}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#142422] bg-[#EEF3F2] hover:bg-[#DFE8E6] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {locked ? <Lock className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  <span>{locked ? 'Terkunci' : 'Layar Penuh'}</span>
                </button>
              </div>
            </div>
          </section>

          {/* Right column: Employee Search / Camera Check-In */}
          <section className="lg:col-span-7 bg-white border border-[#DDE4E2] rounded-2xl p-6 sm:p-8 flex flex-col justify-center">
            {licenseExpired && userProfile?.role !== 'superadmin' && (
              <div className="mb-6 p-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-sm text-[#7F1D1D]">
                Lisensi aplikasi belum aktif atau sudah berakhir. Silakan hubungi Super Admin untuk memperpanjang masa berlaku lisensi.
              </div>
            )}

            {!canRecord && authReady && (
              <div className="mb-6 p-4 rounded-lg border border-[#DDE4E2] bg-[#F8FAF9] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="text-sm text-[#566B68]">
                  <span className="font-semibold text-[#142422] block">Kiosk belum terhubung akun operator</span>
                  {userProfile?.role === 'pending'
                    ? 'Akun Anda sedang menunggu persetujuan Super Admin.'
                    : 'Masuk dengan Google (Operator/Admin) untuk mengaktifkan pencatatan presensi.'}
                </div>
                {!userProfile && (
                  <button
                    type="button"
                    onClick={onGoogleLogin}
                    className="px-4 py-2 text-xs font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] transition-colors whitespace-nowrap shrink-0"
                  >
                    Hubungkan Akun
                  </button>
                )}
              </div>
            )}

            {step === 'search' ? (
              <div className="space-y-6">
                <div className="space-y-1.5">
                  <h2 className="text-xl font-bold text-[#142422]">Identifikasi Pegawai</h2>
                  <p className="text-sm text-[#566B68]">
                    Ketik nama pegawai, nomor urut (1–4 digit), atau NIP lengkap Anda.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#566B68] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoComplete="off"
                      value={queryText}
                      onChange={(e) => {
                        setQueryText(e.target.value);
                        setSelectedKiosk(null);
                        setMatchedName('');
                        setResolvedFullNip('');
                      }}
                      placeholder="Nama, nomor urut, atau NIP..."
                      className="w-full pl-10 pr-4 py-3.5 text-base bg-white border border-[#C6D3D0] rounded-xl text-[#142422] placeholder:text-[#869995] focus:outline-none focus:ring-2 focus:ring-[#0F5E56]/25 focus:border-[#0F5E56]"
                    />
                  </div>

                  {searchResults.length > 0 && (
                    <div className="border border-[#DDE4E2] rounded-xl overflow-hidden divide-y divide-[#EAEFEE]">
                      {searchResults.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => handleSelectSuggestion(item)}
                          className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 bg-white hover:bg-[#EFF7F6] transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#142422] truncate">
                              {item.no > 0 ? `${item.no}. ` : ''}{item.name}
                            </p>
                            <p className="text-xs text-[#566B68] font-mono tabular-nums">
                              NIP ••••{item.nipLast4} · Shift {item.shift}
                            </p>
                          </div>
                          <span className="text-xs font-medium text-[#0F5E56] shrink-0">Pilih</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {selectedKiosk && (
                    <div className="p-4 rounded-xl bg-[#EFF7F6] border border-[#CBE0DC] flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-[#142422]">{matchedName}</p>
                        <p className="text-xs text-[#3C605C] font-mono tabular-nums">
                          NIP ••••{selectedKiosk.nipLast4} · Shift {selectedKiosk.shift}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCancelCamera}
                        className="text-xs font-medium text-[#566B68] hover:text-[#142422] whitespace-nowrap"
                      >
                        Ganti
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleOpenCamera}
                  className="w-full flex items-center justify-center gap-2.5 py-3.5 px-6 text-sm font-semibold bg-[#0F5E56] text-white rounded-xl hover:bg-[#0B4A44] transition-colors disabled:opacity-50"
                >
                  <Camera className="w-4 h-4" />
                  <span>Buka Kamera & Lanjutkan Presensi</span>
                </button>

                {lastResult && (
                  <div className="p-4 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] space-y-3">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                      <div className="space-y-0.5 text-sm">
                        <p className="font-semibold text-[#14532D]">
                          Presensi {lastResult.kind} Berhasil · {lastResult.status}
                        </p>
                        <p className="text-[#166534] tabular-nums">
                          {lastResult.employeeName} · {lastResult.date} pukul {lastResult.time}
                        </p>
                        {lastResult.waAutoSent && (
                          <p className="text-xs text-[#15803D]">
                            Notifikasi WhatsApp otomatis telah dikirim ke nomor pegawai.
                          </p>
                        )}
                      </div>
                    </div>
                    {!lastResult.waAutoSent && lastResult.phone && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <a
                          href={buildWaMeUrl(lastResult.phone, lastResult.waMessage)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#BBF7D0] text-[#14532D] rounded-lg hover:bg-[#DCFCE7] transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Kirim Bukti ke WhatsApp Pegawai</span>
                        </a>
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-4 border-t border-[#EAEFEE] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#566B68]">
                  <span>{kioskIndex.length} pegawai aktif terdaftar</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {(locations.items || []).length > 0
                      ? `${locations.items.length} titik lokasi GPS aktif`
                      : 'Tanpa batas radius GPS'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#142422]">{matchedName}</h2>
                    <p className="text-xs text-[#566B68] font-mono tabular-nums">
                      NIP ••••{selectedKiosk?.nipLast4} · Shift {selectedKiosk?.shift}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelCamera}
                    className="px-3 py-1.5 text-xs font-medium text-[#142422] bg-[#EEF3F2] hover:bg-[#DFE8E6] rounded-lg transition-colors"
                  >
                    Batal
                  </button>
                </div>

                <div className="relative rounded-xl overflow-hidden bg-[#0D1A18] aspect-[4/3]">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                  {gpsStatus && (
                    <div className="absolute bottom-3 left-3 right-3 flex items-center gap-2 px-3 py-2 rounded-lg bg-black/70 text-white text-xs">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>{gpsStatus}</span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleRecordAttendance}
                    className="sm:col-span-2 flex items-center justify-center gap-2 py-3.5 px-6 text-sm font-semibold bg-[#0F5E56] text-white rounded-xl hover:bg-[#0B4A44] transition-colors disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{submitting ? 'Memproses presensi...' : 'Ambil Foto & Simpan Presensi'}</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="py-4 px-4 sm:px-8 border-t border-[#EAEFEE] text-center text-xs text-[#566B68]">
        <span>{school.schoolName || 'e-Presensi Pegawai'}</span>
        <span aria-hidden="true" className="mx-2">·</span>
        <span>Berbasis Firebase Cloud Firestore & GitHub</span>
      </footer>

      {/* Kiosk Fullscreen Lock Modal */}
      {lockModalOpen && (
        <div className="fixed inset-0 z-[95] bg-[#0B3D38]/95 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#142422]">Layar Kiosk Terkunci</h3>
            <p className="text-sm text-[#566B68]">
              Masukkan password admin untuk keluar dari mode layar penuh atau membuka dashboard.
            </p>
            <input
              type="password"
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleUnlock()}
              placeholder="Password layar penuh"
              className="w-full px-3.5 py-2.5 text-sm border border-[#C6D3D0] rounded-lg"
            />
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={unlockBusy}
                onClick={handleUnlock}
                className="w-full py-2.5 text-sm font-semibold bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
              >
                {unlockBusy ? 'Memeriksa...' : 'Buka Kunci'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLockModalOpen(false);
                  if (document.documentElement.requestFullscreen) {
                    document.documentElement.requestFullscreen().catch(() => {});
                  }
                }}
                className="w-full py-2.5 text-sm font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
              >
                Kembali ke Layar Penuh
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
