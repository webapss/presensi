import { useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Trash2 } from 'lucide-react';
import {
  AttendanceRecord,
  Employee,
  SchoolSettings,
  SignatorySettings,
  TukinRecord,
} from '../../lib/types';
import { currentMonthIso, formatRupiah } from '../../lib/attendanceUtils';
import {
  deleteTukinRecord,
  listAttendanceByRange,
  listTukinByMonth,
  saveTukinRecord,
} from '../../lib/dataService';
import { ComputedTukinRow, exportTukinReport } from '../../lib/exportUtils';

interface TukinPanelProps {
  employees: Employee[];
  canEdit: boolean;
  school: SchoolSettings;
  signatory: SignatorySettings;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

export function TukinPanel({
  employees,
  canEdit,
  school,
  signatory,
  onNotify,
}: TukinPanelProps) {
  const [month, setMonth] = useState(() => currentMonthIso());
  const [tukinRows, setTukinRows] = useState<TukinRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const [nip, setNip] = useState('');
  const [total, setTotal] = useState('');
  const [pctLate, setPctLate] = useState('1');
  const [pctAlpha, setPctAlpha] = useState('5');
  const [pctSick, setPctSick] = useState('0');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    const [y, m] = month.split('-').map(Number);
    const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, '0');
    setLoading(true);
    try {
      const [tk, att] = await Promise.all([
        listTukinByMonth(month),
        listAttendanceByRange(`${month}-01`, `${month}-${lastDay}`),
      ]);
      setTukinRows(tk);
      setAttendance(att);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat data tukin.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  useEffect(() => {
    if (!nip && employees.length) setNip(employees[0].nip);
  }, [employees, nip]);

  const computed = useMemo<ComputedTukinRow[]>(() => {
    const empByNip = new Map(employees.map((e) => [e.nip, e]));
    return tukinRows
      .filter((t) => empByNip.has(t.nip))
      .map((t) => {
        const emp = empByNip.get(t.nip)!;
        const recs = attendance.filter((a) => a.nip === t.nip);
        const nLate = recs.filter((r) => r.status === 'Terlambat').length;
        const nAlpha = recs.filter((r) => r.status === 'Alpa').length;
        const nSick = recs.filter((r) => r.status === 'Sakit').length;
        const nIzin = recs.filter((r) => r.status === 'Izin').length;
        const pot = (n: number, p: number) => Math.round((t.total * p) / 100 * n);
        const potLate = pot(nLate, t.pctLate);
        const potAlpha = pot(nAlpha, t.pctAlpha);
        const potSick = pot(nSick, t.pctSick);
        const totalPot = Math.min(t.total, potLate + potAlpha + potSick);
        return {
          nip: t.nip,
          name: emp.name,
          total: t.total,
          pctLate: t.pctLate,
          pctAlpha: t.pctAlpha,
          pctSick: t.pctSick,
          nLate,
          potLate,
          nAlpha,
          potAlpha,
          nSick,
          potSick,
          nIzin,
          totalPot,
          netPay: t.total - totalPot,
        };
      });
  }, [tukinRows, employees, attendance]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nip) return;
    setSaving(true);
    try {
      await saveTukinRecord({
        month,
        nip,
        total: Number(total || 0),
        pctLate: Number(pctLate || 0),
        pctAlpha: Number(pctAlpha || 0),
        pctSick: Number(pctSick || 0),
      });
      await loadData();
      onNotify('Perhitungan tukin tersimpan.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan tukin.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (targetNip: string) => {
    try {
      await deleteTukinRecord(month, targetNip);
      await loadData();
      onNotify('Data tukin dihapus.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus tukin.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#142422]">Tunjangan Kinerja (Tukin)</h1>
          <p className="text-sm text-[#566B68] mt-1">
            Potongan = persentase × total Tukin × jumlah kejadian. Izin tidak dipotong.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-2 text-xs border border-[#C6D3D0] rounded-lg bg-white"
          />
          <button
            type="button"
            onClick={() => exportTukinReport(month, computed, 'xlsx', school.schoolName, signatory)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => exportTukinReport(month, computed, 'pdf', school.schoolName, signatory)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {canEdit && (
        <form onSubmit={handleSave} className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <label className="text-xs text-[#566B68] space-y-1 sm:col-span-2 lg:col-span-1">
              <span>Pegawai</span>
              <select
                value={nip}
                onChange={(e) => setNip(e.target.value)}
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg bg-white"
              >
                {employees.map((e) => (
                  <option key={e.nip} value={e.nip}>{e.name}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-[#566B68] space-y-1">
              <span>Total Tukin (Rp)</span>
              <input
                type="number"
                required
                min={0}
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                placeholder="1500000"
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg font-mono tabular-nums"
              />
            </label>
            <label className="text-xs text-[#566B68] space-y-1">
              <span>% per Terlambat</span>
              <input
                type="number"
                required
                min={0}
                max={100}
                step="any"
                value={pctLate}
                onChange={(e) => setPctLate(e.target.value)}
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg font-mono tabular-nums"
              />
            </label>
            <label className="text-xs text-[#566B68] space-y-1">
              <span>% per Alpa</span>
              <input
                type="number"
                required
                min={0}
                max={100}
                step="any"
                value={pctAlpha}
                onChange={(e) => setPctAlpha(e.target.value)}
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg font-mono tabular-nums"
              />
            </label>
            <label className="text-xs text-[#566B68] space-y-1">
              <span>% per Sakit</span>
              <input
                type="number"
                required
                min={0}
                max={100}
                step="any"
                value={pctSick}
                onChange={(e) => setPctSick(e.target.value)}
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg font-mono tabular-nums"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
          >
            {saving ? 'Menyimpan...' : 'Simpan Perhitungan'}
          </button>
        </form>
      )}

      <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#F8FAF9] font-medium text-[#566B68] border-b border-[#EAEFEE]">
              <tr>
                <th className="px-4 py-3 text-left">Pegawai</th>
                <th className="px-4 py-3 text-right">Total Tukin</th>
                <th className="px-4 py-3 text-left">Terlambat</th>
                <th className="px-4 py-3 text-left">Alpa</th>
                <th className="px-4 py-3 text-left">Sakit</th>
                <th className="px-4 py-3 text-center">Izin</th>
                <th className="px-4 py-3 text-right">Potongan</th>
                <th className="px-4 py-3 text-right">Bersih Diterima</th>
                {canEdit && <th className="px-4 py-3 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFEE]">
              {loading ? (
                <tr>
                  <td colSpan={canEdit ? 9 : 8} className="px-4 py-8 text-center text-[#566B68]">
                    Memuat perhitungan...
                  </td>
                </tr>
              ) : computed.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 9 : 8} className="px-4 py-8 text-center text-[#566B68]">
                    Belum ada pengaturan tukin untuk bulan {month}.
                  </td>
                </tr>
              ) : (
                computed.map((r) => (
                  <tr key={r.nip} className="hover:bg-[#FAFCFB]">
                    <td className="px-4 py-3 font-medium text-[#142422]">{r.name}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatRupiah(r.total)}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {r.nLate} × {r.pctLate}% = {formatRupiah(r.potLate)}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {r.nAlpha} × {r.pctAlpha}% = {formatRupiah(r.potAlpha)}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {r.nSick} × {r.pctSick}% = {formatRupiah(r.potSick)}
                    </td>
                    <td className="px-4 py-3 text-center font-mono tabular-nums">{r.nIzin}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#B91C1C]">
                      {formatRupiah(r.totalPot)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#15803D]">
                      {formatRupiah(r.netPay)}
                    </td>
                    {canEdit && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setNip(r.nip);
                              setTotal(String(r.total));
                              setPctLate(String(r.pctLate));
                              setPctAlpha(String(r.pctAlpha));
                              setPctSick(String(r.pctSick));
                            }}
                            className="p-1.5 text-[#0F5E56] hover:bg-[#EFF7F6] rounded-md"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(r.nip)}
                            className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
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
