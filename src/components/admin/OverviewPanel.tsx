import { ArrowRight, MessageSquare, Users } from 'lucide-react';
import { AttendanceRecord, Employee } from '../../lib/types';
import { formatIndoDate, todayIso } from '../../lib/attendanceUtils';

interface OverviewPanelProps {
  employees: Employee[];
  todayAttendance: AttendanceRecord[];
  onNavigate: (tab: string) => void;
}

export function OverviewPanel({ employees, todayAttendance, onNavigate }: OverviewPanelProps) {
  const today = todayIso();
  const total = employees.filter((e) => e.active).length;

  const byNip = new Map(todayAttendance.map((a) => [a.nip, a]));
  let tepatWaktu = 0;
  let terlambat = 0;
  let izin = 0;
  let sakit = 0;
  let alpa = 0;

  employees.forEach((emp) => {
    if (!emp.active) return;
    const rec = byNip.get(emp.nip);
    if (!rec) return;
    if (rec.status === 'Tepat waktu') tepatWaktu++;
    else if (rec.status === 'Terlambat') terlambat++;
    else if (rec.status === 'Izin') izin++;
    else if (rec.status === 'Sakit') sakit++;
    else if (rec.status === 'Alpa') alpa++;
  });

  const hadirTotal = tepatWaktu + terlambat;
  const belumAbsen = Math.max(0, total - (hadirTotal + izin + sakit + alpa));
  const withPhone = employees.filter((e) => e.active && e.phone).length;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#142422]">Ringkasan Kehadiran</h1>
          <p className="text-sm text-[#566B68] mt-1">
            {formatIndoDate(today)} · {withPhone} dari {total} pegawai memiliki nomor WhatsApp
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('whatsapp')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] transition-colors whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Kirim Notifikasi WA</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-[#566B68]">Pegawai Aktif</p>
          <p className="text-3xl font-bold font-mono tabular-nums text-[#142422]">{total}</p>
          <p className="text-xs text-[#566B68]">{withPhone} terhubung WA</p>
        </div>
        <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-[#566B68]">Hadir Hari Ini</p>
          <p className="text-3xl font-bold font-mono tabular-nums text-[#15803D]">{hadirTotal}</p>
          <p className="text-xs text-[#566B68] tabular-nums">
            {tepatWaktu} tepat waktu · {terlambat} terlambat
          </p>
        </div>
        <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-[#566B68]">Belum Absen</p>
          <p className="text-3xl font-bold font-mono tabular-nums text-[#B45309]">{belumAbsen}</p>
          <p className="text-xs text-[#566B68] tabular-nums">{pct(belumAbsen)}% dari total aktif</p>
        </div>
        <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-[#566B68]">Izin / Sakit / Alpa</p>
          <p className="text-3xl font-bold font-mono tabular-nums text-[#142422]">{izin + sakit + alpa}</p>
          <p className="text-xs text-[#566B68] tabular-nums">
            {izin} izin · {sakit} sakit · {alpa} alpa
          </p>
        </div>
      </div>

      {/* Distribution bar */}
      <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#142422]">Proporsi Status Hari Ini</h2>
          <span className="text-xs text-[#566B68] font-mono tabular-nums">{pct(hadirTotal)}% hadir</span>
        </div>
        <div className="w-full h-3 bg-[#EEF3F2] rounded-full overflow-hidden flex">
          {tepatWaktu > 0 && (
            <div style={{ width: `${(tepatWaktu / Math.max(1, total)) * 100}%` }} className="bg-[#15803D]" />
          )}
          {terlambat > 0 && (
            <div style={{ width: `${(terlambat / Math.max(1, total)) * 100}%` }} className="bg-[#D97706]" />
          )}
          {izin + sakit > 0 && (
            <div style={{ width: `${((izin + sakit) / Math.max(1, total)) * 100}%` }} className="bg-[#64748B]" />
          )}
          {alpa > 0 && (
            <div style={{ width: `${(alpa / Math.max(1, total)) * 100}%` }} className="bg-[#B91C1C]" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#566B68]">
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#15803D]" /> Tepat waktu ({tepatWaktu})
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#D97706]" /> Terlambat ({terlambat})
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#64748B]" /> Izin & Sakit ({izin + sakit})
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#B91C1C]" /> Alpa ({alpa})
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#DDE4E2]" /> Belum absen ({belumAbsen})
          </span>
        </div>
      </div>

      {/* Live attendance feed */}
      <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAEFEE] flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#142422]">Presensi Tercatat Hari Ini</h2>
          <button
            type="button"
            onClick={() => onNavigate('harian')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5E56] hover:underline whitespace-nowrap"
          >
            <span>Lihat Rekap Lengkap</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {todayAttendance.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-3">
            <Users className="w-7 h-7 text-[#94A8A4] mx-auto" />
            <p className="text-sm text-[#566B68]">Belum ada presensi yang tercatat pada tanggal {today}.</p>
            {employees.length === 0 && (
              <button
                type="button"
                onClick={() => onNavigate('pegawai')}
                className="px-4 py-2 text-xs font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44]"
              >
                Tambah Data Pegawai Pertama
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F8FAF9] text-[#566B68] text-xs font-medium border-b border-[#EAEFEE]">
                <tr>
                  <th className="px-5 py-3 text-left">Nama</th>
                  <th className="px-4 py-3 text-left">NIP</th>
                  <th className="px-4 py-3 text-left">Masuk</th>
                  <th className="px-4 py-3 text-left">Pulang</th>
                  <th className="px-4 py-3 text-left">Keterangan</th>
                  <th className="px-5 py-3 text-right">Notifikasi WA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAEFEE]">
                {todayAttendance.slice(0, 12).map((row) => (
                  <tr key={row.id} className="hover:bg-[#FAFCFB]">
                    <td className="px-5 py-3 font-medium text-[#142422]">{row.name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#566B68] tabular-nums">{row.nip}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#142422] tabular-nums">{row.masukTime}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#142422] tabular-nums">{row.pulangTime}</td>
                    <td
                      className={`px-4 py-3 text-xs font-medium ${
                        row.status === 'Tepat waktu'
                          ? 'text-[#15803D]'
                          : row.status === 'Terlambat'
                            ? 'text-[#B45309]'
                            : row.status === 'Alpa'
                              ? 'text-[#B91C1C]'
                              : 'text-[#475569]'
                      }`}
                    >
                      {row.status}
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-[#566B68]">
                      {row.waNotifiedMasuk || row.waNotifiedPulang ? 'Sudah dikirim' : 'Belum'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
