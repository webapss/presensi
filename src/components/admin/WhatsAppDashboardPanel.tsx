import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  ExternalLink,
  History,
  MessageSquare,
  RefreshCw,
  Send,
  Settings2,
  Square,
} from 'lucide-react';
import {
  AttendanceRecord,
  Employee,
  SchoolSettings,
  UserProfile,
  WA_EVENT_LABELS,
  WaEventType,
  WaGatewayStatus,
  WaLog,
  WaTemplatesSettings,
} from '../../lib/types';
import {
  buildWaMeUrl,
  formatIndoDate,
  formatPhoneDisplay,
  renderWaTemplate,
  todayIso,
} from '../../lib/attendanceUtils';
import {
  listAttendanceByRange,
  listWaLogs,
  logWaNotification,
  markAttendanceWaNotified,
  saveWaTemplates,
  sendViaServerWaGateway,
} from '../../lib/dataService';

interface WhatsAppDashboardPanelProps {
  employees: Employee[];
  school: SchoolSettings;
  userProfile: UserProfile;
  templates: WaTemplatesSettings;
  gatewayStatus: WaGatewayStatus;
  onTemplatesChange: (next: WaTemplatesSettings) => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

type FilterKey = 'semua' | 'tepat' | 'terlambat' | 'belum_masuk' | 'belum_pulang' | 'absen';

export function WhatsAppDashboardPanel({
  employees,
  school,
  userProfile,
  templates,
  gatewayStatus,
  onTemplatesChange,
  onNotify,
}: WhatsAppDashboardPanelProps) {
  const [subTab, setSubTab] = useState<'kirim' | 'template' | 'riwayat'>('kirim');
  const [selectedDate, setSelectedDate] = useState(() => todayIso());
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<FilterKey>('semua');
  const [search, setSearch] = useState('');
  const [selectedNips, setSelectedNips] = useState<Set<string>>(new Set());
  const [eventOverride, setEventOverride] = useState<'otomatis' | WaEventType>('otomatis');
  const [customMessage, setCustomMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sendProgress, setSendProgress] = useState('');

  // Template editor state
  const [tplDraft, setTplDraft] = useState<WaTemplatesSettings>(templates);
  const [savingTpl, setSavingTpl] = useState(false);

  // History log state
  const [logs, setLogs] = useState<WaLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Preview modal
  const [previewTarget, setPreviewTarget] = useState<{
    emp: Employee;
    eventType: WaEventType;
    message: string;
    rec?: AttendanceRecord;
  } | null>(null);

  const canSend = ['superadmin', 'admin', 'operator'].includes(userProfile.role);
  const canEditTemplates = ['superadmin', 'admin'].includes(userProfile.role);

  useEffect(() => {
    setTplDraft(templates);
  }, [templates]);

  const loadDateAttendance = async () => {
    setLoading(true);
    try {
      const list = await listAttendanceByRange(selectedDate, selectedDate);
      setRecords(list);
      setSelectedNips(new Set());
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat data kehadiran.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDateAttendance();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  const loadLogs = async () => {
    setLoadingLogs(true);
    try {
      setLogs(await listWaLogs(200));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat riwayat WA.', 'error');
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (subTab === 'riwayat') {
      loadLogs();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab]);

  const recByNip = useMemo(() => new Map(records.map((r) => [r.nip, r])), [records]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .filter((e) => e.active)
      .map((emp) => {
        const rec = recByNip.get(emp.nip);
        let category: FilterKey = 'belum_masuk';
        if (rec) {
          if (['Izin', 'Sakit', 'Alpa'].includes(rec.status)) category = 'absen';
          else if (rec.status === 'Terlambat') category = 'terlambat';
          else category = 'tepat';
        }
        const belumPulang = Boolean(
          rec && !['Izin', 'Sakit', 'Alpa'].includes(rec.status) && (!rec.pulangTime || rec.pulangTime === '-')
        );
        return { emp, rec, category, belumPulang };
      })
      .filter((r) => {
        if (filter === 'tepat' && r.category !== 'tepat') return false;
        if (filter === 'terlambat' && r.category !== 'terlambat') return false;
        if (filter === 'belum_masuk' && r.category !== 'belum_masuk') return false;
        if (filter === 'belum_pulang' && !r.belumPulang) return false;
        if (filter === 'absen' && r.category !== 'absen') return false;
        if (q && !r.emp.name.toLowerCase().includes(q) && !r.emp.nip.includes(q)) return false;
        return true;
      });
  }, [employees, recByNip, filter, search]);

  const resolveEventAndMessage = (emp: Employee, rec?: AttendanceRecord) => {
    let eventType: WaEventType = 'belum_absen';
    if (eventOverride !== 'otomatis') {
      eventType = eventOverride;
    } else if (!rec) {
      eventType = 'belum_absen';
    } else if (['Izin', 'Sakit', 'Alpa'].includes(rec.status)) {
      eventType = 'izin_sakit_alpa';
    } else if (rec.pulangTime && rec.pulangTime !== '-') {
      eventType = 'pulang';
    } else if (rec.status === 'Terlambat') {
      eventType = 'terlambat';
    } else {
      eventType = 'masuk';
    }

    if (eventType === 'kustom') {
      return {
        eventType,
        message: renderWaTemplate(customMessage || 'Halo {nama}, informasi dari {instansi}.', {
          nama: emp.name,
          nip: emp.nip,
          tanggal: formatIndoDate(selectedDate),
          jam: rec?.masukTime !== '-' ? rec?.masukTime : '-',
          status: rec?.status || 'Belum absen',
          instansi: school.schoolName || 'Instansi',
        }),
      };
    }

    const templateMap: Record<Exclude<WaEventType, 'kustom'>, string> = {
      masuk: templates.masuk,
      terlambat: templates.terlambat,
      pulang: templates.pulang,
      belum_absen: templates.belumAbsen,
      izin_sakit_alpa: templates.izinSakitAlpa,
      rekap_bulanan: templates.rekapBulanan,
    };

    const jamStr =
      eventType === 'pulang'
        ? rec?.pulangTime || '-'
        : rec?.masukTime && rec.masukTime !== '-'
          ? rec.masukTime
          : '-';

    const message = renderWaTemplate(templateMap[eventType], {
      nama: emp.name,
      nip: emp.nip,
      tanggal: formatIndoDate(selectedDate),
      jam: jamStr,
      jenis: eventType === 'pulang' ? 'Pulang' : 'Masuk',
      status: rec?.status || 'Belum absen',
      instansi: school.schoolName || 'Instansi',
      keterangan: rec ? `Status: ${rec.status} | Masuk: ${rec.masukTime} | Pulang: ${rec.pulangTime}` : 'Belum ada presensi',
    });
    return { eventType, message };
  };

  const toggleSelect = (nip: string) => {
    setSelectedNips((prev) => {
      const next = new Set(prev);
      if (next.has(nip)) next.delete(nip);
      else next.add(nip);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const withPhone = rows.filter((r) => r.emp.phone).map((r) => r.emp.nip);
    if (withPhone.length && withPhone.every((n) => selectedNips.has(n))) {
      setSelectedNips(new Set());
    } else {
      setSelectedNips(new Set(withPhone));
    }
  };

  const handleLogManualWaMe = async (
    emp: Employee,
    eventType: WaEventType,
    message: string,
    rec?: AttendanceRecord
  ) => {
    await logWaNotification({
      date: selectedDate,
      nip: emp.nip,
      employeeName: emp.name,
      phone: emp.phone,
      eventType,
      channel: 'wa_me',
      message,
      status: 'dibuka_wa',
      sentByName: userProfile.displayName,
    });
    if (rec && (eventType === 'masuk' || eventType === 'terlambat')) {
      await markAttendanceWaNotified(selectedDate, emp.nip, 'waNotifiedMasuk');
    } else if (rec && eventType === 'pulang') {
      await markAttendanceWaNotified(selectedDate, emp.nip, 'waNotifiedPulang');
    }
    onNotify(`Tautan WhatsApp Web untuk ${emp.name} dicatat ke riwayat.`, 'info');
  };

  const handleSendSingleApi = async (
    emp: Employee,
    eventType: WaEventType,
    message: string,
    rec?: AttendanceRecord
  ) => {
    if (!emp.phone) {
      onNotify(`Nomor WhatsApp ${emp.name} belum diisi pada Data Pegawai.`, 'warning');
      return;
    }
    setSending(true);
    try {
      const res = await sendViaServerWaGateway(emp.phone, message);
      if (res.ok) {
        await logWaNotification({
          date: selectedDate,
          nip: emp.nip,
          employeeName: emp.name,
          phone: emp.phone,
          eventType,
          channel: 'gateway_api',
          message,
          status: 'terkirim',
          sentByName: userProfile.displayName,
        });
        if (rec && (eventType === 'masuk' || eventType === 'terlambat')) {
          await markAttendanceWaNotified(selectedDate, emp.nip, 'waNotifiedMasuk');
        } else if (rec && eventType === 'pulang') {
          await markAttendanceWaNotified(selectedDate, emp.nip, 'waNotifiedPulang');
        }
        onNotify(`Notifikasi WA terkirim ke ${emp.name}.`, 'success');
        setPreviewTarget(null);
        await loadDateAttendance();
      } else {
        await logWaNotification({
          date: selectedDate,
          nip: emp.nip,
          employeeName: emp.name,
          phone: emp.phone,
          eventType,
          channel: 'gateway_api',
          message,
          status: 'gagal',
          errorDetail: res.error || 'Gagal mengirim',
          sentByName: userProfile.displayName,
        });
        onNotify(res.error || 'Pengiriman gateway gagal. Gunakan tautan WhatsApp Web.', 'warning');
      }
    } finally {
      setSending(false);
    }
  };

  const handleBatchSend = async () => {
    const targets = rows.filter((r) => selectedNips.has(r.emp.nip) && r.emp.phone);
    if (!targets.length) {
      onNotify('Pilih minimal 1 pegawai yang memiliki nomor WhatsApp.', 'warning');
      return;
    }
    if (!gatewayStatus.configured) {
      onNotify(
        'Gateway server WhatsApp belum aktif. Untuk kirim massal otomatis, atur WA_GATEWAY_PROVIDER & WA_GATEWAY_TOKEN di environment server. Anda tetap dapat mengirim satu per satu via tombol WhatsApp Web.',
        'warning'
      );
      return;
    }

    setSending(true);
    let okCount = 0;
    let failCount = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const { emp, rec } = targets[i];
        setSendProgress(`Mengirim ${i + 1} dari ${targets.length}: ${emp.name}...`);
        const { eventType, message } = resolveEventAndMessage(emp, rec);
        const res = await sendViaServerWaGateway(emp.phone, message);
        await logWaNotification({
          date: selectedDate,
          nip: emp.nip,
          employeeName: emp.name,
          phone: emp.phone,
          eventType,
          channel: 'gateway_api',
          message,
          status: res.ok ? 'terkirim' : 'gagal',
          errorDetail: res.ok ? '' : res.error || 'Gagal',
          sentByName: userProfile.displayName,
        });
        if (res.ok) {
          okCount++;
          if (rec && (eventType === 'masuk' || eventType === 'terlambat')) {
            await markAttendanceWaNotified(selectedDate, emp.nip, 'waNotifiedMasuk');
          } else if (rec && eventType === 'pulang') {
            await markAttendanceWaNotified(selectedDate, emp.nip, 'waNotifiedPulang');
          }
        } else {
          failCount++;
        }
      }
      onNotify(
        `Pengiriman selesai: ${okCount} berhasil${failCount ? `, ${failCount} gagal` : ''}.`,
        failCount ? 'warning' : 'success'
      );
      await loadDateAttendance();
    } finally {
      setSending(false);
      setSendProgress('');
    }
  };

  const handleSaveTemplates = async () => {
    setSavingTpl(true);
    try {
      await saveWaTemplates(tplDraft);
      onTemplatesChange(tplDraft);
      onNotify('Template pesan WhatsApp tersimpan.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan template.', 'error');
    } finally {
      setSavingTpl(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Gateway Mode info (no API key input UI!) */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#142422]">Dashboard Notifikasi WhatsApp</h1>
          <p className="text-sm text-[#566B68] mt-1">
            Mode aktif: <span className="font-medium text-[#142422]">{gatewayStatus.modeLabel}</span>
            <span aria-hidden="true" className="mx-2">·</span>
            {gatewayStatus.configured
              ? 'Kirim otomatis & massal tersedia melalui server proxy.'
              : 'Kirim langsung via tautan WhatsApp Web (wa.me).'}
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-[#EAEFEE] rounded-lg self-start">
          {(
            [
              ['kirim', 'Kirim Notifikasi', MessageSquare],
              ['template', 'Template Pesan', Settings2],
              ['riwayat', 'Riwayat Pengiriman', History],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === key
                  ? 'bg-white text-[#142422] shadow-sm'
                  : 'text-[#566B68] hover:text-[#142422]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {subTab === 'kirim' && (
        <div className="space-y-4">
          {/* Controls toolbar */}
          <div className="bg-white border border-[#DDE4E2] rounded-xl p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="text-xs text-[#566B68] space-y-1">
                <span>Tanggal Kehadiran</span>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-[#142422] bg-white border border-[#C6D3D0] rounded-lg"
                />
              </label>
              <label className="text-xs text-[#566B68] space-y-1">
                <span>Filter Status</span>
                <select
                  value={filter}
                  onChange={(e) => setFilter(e.target.value as FilterKey)}
                  className="w-full px-3 py-2 text-sm text-[#142422] bg-white border border-[#C6D3D0] rounded-lg"
                >
                  <option value="semua">Semua Pegawai Aktif</option>
                  <option value="tepat">Hadir Tepat Waktu</option>
                  <option value="terlambat">Terlambat</option>
                  <option value="belum_masuk">Belum Absen Masuk</option>
                  <option value="belum_pulang">Belum Absen Pulang</option>
                  <option value="absen">Izin / Sakit / Alpa</option>
                </select>
              </label>
              <label className="text-xs text-[#566B68] space-y-1">
                <span>Jenis Pesan</span>
                <select
                  value={eventOverride}
                  onChange={(e) => setEventOverride(e.target.value as 'otomatis' | WaEventType)}
                  className="w-full px-3 py-2 text-sm text-[#142422] bg-white border border-[#C6D3D0] rounded-lg"
                >
                  <option value="otomatis">Otomatis sesuai status</option>
                  {Object.entries(WA_EVENT_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-[#566B68] space-y-1">
                <span>Cari Pegawai</span>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Nama atau NIP..."
                  className="w-full px-3 py-2 text-sm text-[#142422] bg-white border border-[#C6D3D0] rounded-lg"
                />
              </label>
            </div>

            {eventOverride === 'kustom' && (
              <label className="block text-xs text-[#566B68] space-y-1">
                <span>Isi Pesan Kustom (gunakan {'{nama}'}, {'{tanggal}'}, {'{status}'}, {'{instansi}'})</span>
                <textarea
                  rows={3}
                  value={customMessage}
                  onChange={(e) => setCustomMessage(e.target.value)}
                  placeholder="Tulis pesan WhatsApp untuk pegawai terpilih..."
                  className="w-full px-3 py-2 text-sm text-[#142422] bg-white border border-[#C6D3D0] rounded-lg"
                />
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EAEFEE]">
              <div className="text-xs text-[#566B68] tabular-nums">
                {sendProgress || `${selectedNips.size} pegawai dipilih dari ${rows.length} baris`}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={loadDateAttendance}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Muat Ulang</span>
                </button>
                {canSend && (
                  <button
                    type="button"
                    disabled={sending || selectedNips.size === 0}
                    onClick={handleBatchSend}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Kirim Massal via Gateway ({selectedNips.size})</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Dispatch table */}
          <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#F8FAF9] text-xs font-medium text-[#566B68] border-b border-[#EAEFEE]">
                  <tr>
                    <th className="px-4 py-3 text-left w-10">
                      <button
                        type="button"
                        onClick={toggleSelectAll}
                        aria-label="Pilih semua pegawai"
                        className="text-[#566B68] hover:text-[#142422]"
                      >
                        {rows.some((r) => r.emp.phone) &&
                        rows.filter((r) => r.emp.phone).every((r) => selectedNips.has(r.emp.nip)) ? (
                          <CheckSquare className="w-4 h-4 text-[#0F5E56]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-left">Pegawai</th>
                    <th className="px-4 py-3 text-left">No. WhatsApp</th>
                    <th className="px-4 py-3 text-left">Status Kehadiran</th>
                    <th className="px-4 py-3 text-left">Masuk / Pulang</th>
                    <th className="px-4 py-3 text-left">Status WA</th>
                    <th className="px-4 py-3 text-right">Aksi Kirim</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEFEE]">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#566B68]">
                        Memuat data kehadiran...
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#566B68]">
                        Tidak ada pegawai pada filter ini.
                      </td>
                    </tr>
                  ) : (
                    rows.map(({ emp, rec }) => {
                      const { eventType, message } = resolveEventAndMessage(emp, rec);
                      const checked = selectedNips.has(emp.nip);
                      const waUrl = emp.phone ? buildWaMeUrl(emp.phone, message) : '';
                      return (
                        <tr key={emp.nip} className="hover:bg-[#FAFCFB]">
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              disabled={!emp.phone}
                              onClick={() => toggleSelect(emp.nip)}
                              className="disabled:opacity-30"
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-[#0F5E56]" />
                              ) : (
                                <Square className="w-4 h-4 text-[#8DA09C]" />
                              )}
                            </button>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#142422]">{emp.name}</p>
                            <p className="text-xs text-[#566B68] font-mono tabular-nums">{emp.nip}</p>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums">
                            {emp.phone ? (
                              <span className="text-[#142422]">{formatPhoneDisplay(emp.phone)}</span>
                            ) : (
                              <span className="text-[#B91C1C]">Belum diisi</span>
                            )}
                          </td>
                          <td
                            className={`px-4 py-3 text-xs font-medium ${
                              !rec
                                ? 'text-[#B45309]'
                                : rec.status === 'Tepat waktu'
                                  ? 'text-[#15803D]'
                                  : rec.status === 'Terlambat'
                                    ? 'text-[#B45309]'
                                    : rec.status === 'Alpa'
                                      ? 'text-[#B91C1C]'
                                      : 'text-[#475569]'
                            }`}
                          >
                            {rec ? rec.status : 'Belum absen'}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-[#142422] tabular-nums">
                            {rec ? `${rec.masukTime} / ${rec.pulangTime}` : '- / -'}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#566B68]">
                            {rec?.waNotifiedMasuk || rec?.waNotifiedPulang
                              ? [rec.waNotifiedMasuk ? 'Masuk' : '', rec.waNotifiedPulang ? 'Pulang' : '']
                                  .filter(Boolean)
                                  .join(' · ')
                              : 'Belum'}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-2">
                              {emp.phone && canSend && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setPreviewTarget({ emp, eventType, message, rec })}
                                    className="px-2.5 py-1.5 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-md hover:bg-[#DFE8E6] whitespace-nowrap"
                                  >
                                    Pratinjau
                                  </button>
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => handleLogManualWaMe(emp, eventType, message, rec)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#0F5E56] text-white rounded-md hover:bg-[#0B4A44] whitespace-nowrap"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    <span>WA Web</span>
                                  </a>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {!gatewayStatus.configured && (
            <p className="text-xs text-[#566B68]">
              Untuk mengaktifkan pengiriman otomatis dari server (Fonnte, Wablas, atau webhook kustom), tambahkan environment variable <span className="font-mono">WA_GATEWAY_PROVIDER</span>, <span className="font-mono">WA_GATEWAY_URL</span>, dan <span className="font-mono">WA_GATEWAY_TOKEN</span> pada pengaturan server aplikasi.
            </p>
          )}
        </div>
      )}

      {subTab === 'template' && (
        <div className="bg-white border border-[#DDE4E2] rounded-xl p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#142422]">Template Pesan Notifikasi</h2>
            <p className="text-xs text-[#566B68]">
              Variabel yang tersedia: <span className="font-mono">{'{nama}'}</span>, <span className="font-mono">{'{nip}'}</span>, <span className="font-mono">{'{tanggal}'}</span>, <span className="font-mono">{'{jam}'}</span>, <span className="font-mono">{'{jenis}'}</span>, <span className="font-mono">{'{status}'}</span>, <span className="font-mono">{'{instansi}'}</span>, <span className="font-mono">{'{keterangan}'}</span>
            </p>
          </div>

          <label className="flex items-center gap-3 p-3.5 rounded-lg border border-[#DDE4E2] bg-[#F8FAF9] cursor-pointer">
            <input
              type="checkbox"
              disabled={!canEditTemplates}
              checked={tplDraft.autoSend}
              onChange={(e) => setTplDraft((p) => ({ ...p, autoSend: e.target.checked }))}
              className="w-4 h-4 accent-[#0F5E56]"
            />
            <div className="text-sm">
              <span className="font-medium text-[#142422] block">Kirim Otomatis saat Pegawai Presensi</span>
              <span className="text-xs text-[#566B68]">
                Berjalan otomatis ketika gateway server WhatsApp aktif dan nomor WA pegawai sudah terisi.
              </span>
            </div>
          </label>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {(
              [
                ['masuk', 'Absen Masuk Tepat Waktu'],
                ['terlambat', 'Absen Masuk Terlambat'],
                ['pulang', 'Absen Pulang'],
                ['belumAbsen', 'Pengingat Belum Absen'],
                ['izinSakitAlpa', 'Pemberitahuan Izin / Sakit / Alpa'],
                ['rekapBulanan', 'Ringkasan Rekap Bulanan'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block space-y-1.5 text-xs">
                <span className="font-semibold text-[#142422]">{label}</span>
                <textarea
                  rows={5}
                  disabled={!canEditTemplates}
                  value={tplDraft[key]}
                  onChange={(e) => setTplDraft((p) => ({ ...p, [key]: e.target.value }))}
                  className="w-full px-3 py-2 text-sm text-[#142422] bg-white border border-[#C6D3D0] rounded-lg disabled:bg-[#F5F7F6]"
                />
              </label>
            ))}
          </div>

          {canEditTemplates && (
            <button
              type="button"
              disabled={savingTpl}
              onClick={handleSaveTemplates}
              className="px-5 py-2.5 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
            >
              {savingTpl ? 'Menyimpan...' : 'Simpan Template Pesan'}
            </button>
          )}
        </div>
      )}

      {subTab === 'riwayat' && (
        <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EAEFEE] flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#142422]">Riwayat Pengiriman WhatsApp (200 Terakhir)</h2>
            <button
              type="button"
              onClick={loadLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Segarkan</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F8FAF9] text-xs font-medium text-[#566B68] border-b border-[#EAEFEE]">
                <tr>
                  <th className="px-4 py-3 text-left">Tanggal</th>
                  <th className="px-4 py-3 text-left">Penerima</th>
                  <th className="px-4 py-3 text-left">Jenis</th>
                  <th className="px-4 py-3 text-left">Kanal</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-left">Pengirim</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAEFEE]">
                {loadingLogs ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-[#566B68]">
                      Memuat riwayat...
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-[#566B68]">
                      Belum ada riwayat notifikasi WhatsApp yang dikirim.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#FAFCFB]">
                      <td className="px-4 py-3 font-mono text-xs text-[#566B68] tabular-nums">{log.date}</td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#142422]">{log.employeeName}</p>
                        <p className="text-xs font-mono text-[#566B68] tabular-nums">{formatPhoneDisplay(log.phone)}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#142422]">
                        {WA_EVENT_LABELS[log.eventType] || log.eventType}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#566B68]">
                        {log.channel === 'gateway_api' ? 'Gateway Server' : 'WhatsApp Web'}
                      </td>
                      <td
                        className={`px-4 py-3 text-xs font-medium ${
                          log.status === 'terkirim'
                            ? 'text-[#15803D]'
                            : log.status === 'gagal'
                              ? 'text-[#B91C1C]'
                              : 'text-[#0F5E56]'
                        }`}
                      >
                        {log.status === 'terkirim'
                          ? 'Terkirim'
                          : log.status === 'gagal'
                            ? `Gagal${log.errorDetail ? ` (${log.errorDetail})` : ''}`
                            : 'Dibuka di WA Web'}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#566B68]">{log.sentByName}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Preview & Send Modal */}
      {previewTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0D211F]/50 p-4">
          <div className="w-full max-w-lg bg-white border border-[#DDE4E2] rounded-xl p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#142422]">
                Pratinjau Pesan ke {previewTarget.emp.name}
              </h3>
              <p className="text-xs text-[#566B68] font-mono tabular-nums">
                {formatPhoneDisplay(previewTarget.emp.phone)} · {WA_EVENT_LABELS[previewTarget.eventType]}
              </p>
            </div>
            <textarea
              rows={7}
              value={previewTarget.message}
              onChange={(e) => setPreviewTarget({ ...previewTarget, message: e.target.value })}
              className="w-full px-3.5 py-2.5 text-sm text-[#142422] bg-[#F8FAF9] border border-[#C6D3D0] rounded-lg"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewTarget(null)}
                className="px-4 py-2 text-sm font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
              >
                Tutup
              </button>
              <a
                href={buildWaMeUrl(previewTarget.emp.phone, previewTarget.message)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  handleLogManualWaMe(
                    previewTarget.emp,
                    previewTarget.eventType,
                    previewTarget.message,
                    previewTarget.rec
                  );
                  setPreviewTarget(null);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#EEF3F2] text-[#0F5E56] rounded-lg hover:bg-[#DFE8E6]"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Buka WA Web</span>
              </a>
              {gatewayStatus.configured && (
                <button
                  type="button"
                  disabled={sending}
                  onClick={() =>
                    handleSendSingleApi(
                      previewTarget.emp,
                      previewTarget.eventType,
                      previewTarget.message,
                      previewTarget.rec
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{sending ? 'Mengirim...' : 'Kirim Sekarang'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
