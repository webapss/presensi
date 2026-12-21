import { useEffect, useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import {
  DaySchedule,
  HARI_LIST,
  Holiday,
  SchedulesSettings,
  SchoolSettings,
  SignatorySettings,
} from '../../lib/types';
import { currentMonthIso, isValidScheduleWeek } from '../../lib/attendanceUtils';
import { deleteHoliday, saveHoliday, saveSchedulesSettings } from '../../lib/dataService';
import { exportSchedulePdf } from '../../lib/exportUtils';
import { PrintSettingsPanel, usePrintConfig } from '../PrintSettingsPanel';

interface SchedulesPanelProps {
  schedules: SchedulesSettings;
  holidays: Holiday[];
  canEdit: boolean;
  school: SchoolSettings;
  signatory: SignatorySettings;
  onSchedulesChange: (next: SchedulesSettings) => void;
  onHolidaysChange: (next: Holiday[]) => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

export function SchedulesPanel({
  schedules,
  holidays,
  canEdit,
  school,
  signatory,
  onSchedulesChange,
  onHolidaysChange,
  onNotify,
}: SchedulesPanelProps) {
  const [printCfg, updatePrintCfg] = usePrintConfig('jadwal', 'Potret');
  const [activeShift, setActiveShift] = useState<'shift1' | 'shift2' | 'shift3'>('shift1');
  const [draft, setDraft] = useState<SchedulesSettings>(schedules);
  const [saving, setSaving] = useState(false);

  const [pdfMonth, setPdfMonth] = useState(() => currentMonthIso());
  const [hDate, setHDate] = useState('');
  const [hDesc, setHDesc] = useState('');

  useEffect(() => {
    setDraft(schedules);
  }, [schedules]);

  const updateCell = (dayIdx: number, field: keyof DaySchedule, value: string) => {
    setDraft((prev) => ({
      ...prev,
      [activeShift]: prev[activeShift].map((d, idx) =>
        idx === dayIdx ? { ...d, [field]: value } : d
      ),
    }));
  };

  const handleSaveSchedule = async () => {
    const week = draft[activeShift];
    if (!isValidScheduleWeek(week)) {
      onNotify(
        'Isi jam masuk, batas terlambat, dan jam pulang secara berurutan, atau kosongkan semua untuk hari libur mingguan.',
        'error'
      );
      return;
    }
    setSaving(true);
    try {
      await saveSchedulesSettings({
        shift1: draft.shift1,
        shift2: draft.shift2,
        shift3: draft.shift3,
      });
      onSchedulesChange(draft);
      onNotify(`Jadwal ${activeShift === 'shift1' ? 'Shift 1' : activeShift === 'shift2' ? 'Shift 2' : 'Shift 3'} tersimpan.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan jadwal.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hDate || !hDesc.trim()) return;
    try {
      const next = await saveHoliday(hDate, hDesc.trim());
      onHolidaysChange(next);
      setHDate('');
      setHDesc('');
      onNotify('Hari libur berhasil disimpan.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan hari libur.', 'error');
    }
  };

  const handleDeleteHoliday = async (date: string) => {
    try {
      const next = await deleteHoliday(date);
      onHolidaysChange(next);
      onNotify('Hari libur dihapus.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus hari libur.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#142422]">Jadwal Kerja & Hari Libur</h1>
        <p className="text-sm text-[#566B68] mt-1">
          Kosongkan seluruh kolom jam untuk libur mingguan. Mendukung shift malam (jam pulang lebih kecil dari jam masuk, contoh 22:00 → 06:00).
        </p>
      </div>

      {/* Shift Schedule Editor */}
      <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 bg-[#EAEFEE] rounded-lg">
            {(
              [
                ['shift1', 'Shift 1'],
                ['shift2', 'Shift 2'],
                ['shift3', 'Shift 3'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActiveShift(k)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  activeShift === k ? 'bg-white text-[#142422] shadow-sm' : 'text-[#566B68]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {canEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveSchedule}
              className="px-4 py-2 text-xs font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F8FAF9] text-xs font-medium text-[#566B68] border-y border-[#EAEFEE]">
              <tr>
                <th className="px-3 py-2.5 text-left">Hari</th>
                <th className="px-3 py-2.5 text-left">Jam Masuk</th>
                <th className="px-3 py-2.5 text-left">Batas Terlambat</th>
                <th className="px-3 py-2.5 text-left">Jam Pulang</th>
                <th className="px-3 py-2.5 text-left">Batas Pulang (opsional)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFEE]">
              {draft[activeShift].map((day, idx) => (
                <tr key={HARI_LIST[idx]}>
                  <td className="px-3 py-2.5 font-medium text-[#142422]">{HARI_LIST[idx]}</td>
                  {(['masuk', 'batas', 'pulang', 'akhir'] as const).map((field) => (
                    <td key={field} className="px-3 py-2">
                      <input
                        type="time"
                        disabled={!canEdit}
                        value={day[field] || ''}
                        onChange={(e) => updateCell(idx, field, e.target.value)}
                        className="w-full min-w-[115px] px-2.5 py-1.5 text-xs font-mono border border-[#C6D3D0] rounded-md bg-white disabled:bg-[#F5F7F6]"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pt-4 border-t border-[#EAEFEE] space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="month"
              value={pdfMonth}
              onChange={(e) => setPdfMonth(e.target.value)}
              className="px-3 py-2 text-xs border border-[#C6D3D0] rounded-lg"
            />
            <button
              type="button"
              onClick={() => exportSchedulePdf(pdfMonth, draft, holidays, printCfg, school.schoolName, signatory)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Jadwal Bulanan PDF</span>
            </button>
          </div>
          <PrintSettingsPanel config={printCfg} onChange={updatePrintCfg} />
        </div>
      </div>

      {/* Holidays */}
      <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
        <h2 className="text-base font-bold text-[#142422]">Hari Libur Instansi / Nasional</h2>
        {canEdit && (
          <form onSubmit={handleAddHoliday} className="flex flex-col sm:flex-row gap-3">
            <input
              type="date"
              required
              value={hDate}
              onChange={(e) => setHDate(e.target.value)}
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
            />
            <input
              type="text"
              required
              maxLength={80}
              value={hDesc}
              onChange={(e) => setHDesc(e.target.value)}
              placeholder="Keterangan, contoh: Libur semester"
              className="flex-1 px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
            />
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] whitespace-nowrap"
            >
              Simpan Hari Libur
            </button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F8FAF9] text-xs font-medium text-[#566B68] border-y border-[#EAEFEE]">
              <tr>
                <th className="px-4 py-2.5 text-left">Tanggal</th>
                <th className="px-4 py-2.5 text-left">Keterangan</th>
                {canEdit && <th className="px-4 py-2.5 text-right">Hapus</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFEE]">
              {holidays.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 3 : 2} className="px-4 py-6 text-center text-xs text-[#566B68]">
                    Belum ada hari libur khusus yang ditambahkan.
                  </td>
                </tr>
              ) : (
                holidays.map((h) => (
                  <tr key={h.date}>
                    <td className="px-4 py-2.5 font-mono text-xs text-[#142422] tabular-nums">{h.date}</td>
                    <td className="px-4 py-2.5 text-sm text-[#142422]">{h.description}</td>
                    {canEdit && (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteHoliday(h.date)}
                          className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md"
                          aria-label="Hapus libur"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
