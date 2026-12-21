import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  AttendanceRecord,
  Employee,
  Holiday,
  SchedulesSettings,
  SchoolSettings,
  SignatorySettings,
} from '../../lib/types';
import { currentMonthIso } from '../../lib/attendanceUtils';
import { listAttendanceByRange } from '../../lib/dataService';
import { buildMonthlyMatrix, exportMonthlyReport } from '../../lib/exportUtils';
import { PrintSettingsPanel, usePrintConfig } from '../PrintSettingsPanel';

interface MonthlyReportPanelProps {
  employees: Employee[];
  holidays: Holiday[];
  schedules: SchedulesSettings;
  school: SchoolSettings;
  signatory: SignatorySettings;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

export function MonthlyReportPanel({
  employees,
  holidays,
  schedules,
  school,
  signatory,
  onNotify,
}: MonthlyReportPanelProps) {
  const [printCfg, updatePrintCfg] = usePrintConfig('bulanan', 'Lanskap');
  const [month, setMonth] = useState(() => currentMonthIso());
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const loadMonth = async () => {
    const [y, m] = month.split('-').map(Number);
    const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, '0');
    setLoading(true);
    try {
      const list = await listAttendanceByRange(`${month}-01`, `${month}-${lastDay}`);
      setRecords(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat rekap bulanan.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMonth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const matrix = useMemo(
    () => buildMonthlyMatrix(month, employees, records, holidays, schedules),
    [month, employees, records, holidays, schedules]
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#142422]">Rekap Bulanan</h1>
        <p className="text-sm text-[#566B68] mt-1">
          Jam masuk (atas) & jam pulang (bawah). (T) = terlambat · I = izin · S = sakit · A = alpa · L = libur.
        </p>
      </div>

      <div className="bg-white border border-[#DDE4E2] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
          />
          <button
            type="button"
            disabled={loading}
            onClick={loadMonth}
            className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
          >
            {loading ? 'Memuat...' : 'Tampilkan'}
          </button>
          <div className="flex items-center gap-2 sm:ml-auto">
            <button
              type="button"
              onClick={() =>
                exportMonthlyReport(month, matrix.head, matrix.rows, matrix.holidayNotes, 'xlsx', printCfg, school.schoolName, signatory)
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() =>
                exportMonthlyReport(month, matrix.head, matrix.rows, matrix.holidayNotes, 'pdf', printCfg, school.schoolName, signatory)
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
          </div>
        </div>
        <PrintSettingsPanel config={printCfg} onChange={updatePrintCfg} />
      </div>

      <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] border-collapse">
            <thead className="bg-[#0F5E56] text-white">
              <tr>
                {matrix.head.map((h, i) => (
                  <th
                    key={`${h}-${i}`}
                    className={`px-2 py-2 border border-[#0B4A44] font-semibold whitespace-nowrap ${
                      i === 1 ? 'text-left min-w-[160px] sticky left-0 bg-[#0F5E56] z-10' : 'text-center'
                    }`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.rows.length === 0 ? (
                <tr>
                  <td colSpan={matrix.head.length} className="px-4 py-8 text-center text-sm text-[#566B68]">
                    Belum ada data pegawai untuk ditampilkan.
                  </td>
                </tr>
              ) : (
                matrix.rows.map((row, rIdx) => (
                  <tr key={`${row[0]}-${rIdx}`} className="hover:bg-[#F5F9F8]">
                    {row.map((cell, cIdx) => {
                      const val = String(cell);
                      const isHoliday = cIdx >= 3 && cIdx < 3 + matrix.days.length && val === 'L';
                      const isAbsen = cIdx >= 3 && cIdx < 3 + matrix.days.length && ['I', 'S', 'A'].includes(val);
                      return (
                        <td
                          key={cIdx}
                          className={`px-1.5 py-1.5 border border-[#EAEFEE] whitespace-pre-line tabular-nums ${
                            cIdx === 1
                              ? 'text-left font-medium text-[#142422] sticky left-0 bg-white z-10'
                              : cIdx === 0
                                ? 'font-mono text-[#566B68]'
                                : 'text-center'
                          } ${isHoliday ? 'bg-[#F1F5F4] text-[#869995]' : ''} ${
                            isAbsen ? 'font-bold text-[#B91C1C]' : ''
                          }`}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {matrix.holidayNotes.length > 0 && (
        <div className="text-xs text-[#566B68] space-y-1">
          <p className="font-semibold text-[#142422]">Catatan Hari Libur:</p>
          {matrix.holidayNotes.map((n) => (
            <p key={n}>· {n}</p>
          ))}
        </div>
      )}
    </div>
  );
}
