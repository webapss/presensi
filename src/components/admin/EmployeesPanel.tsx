import { useMemo, useState } from 'react';
import { Download, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import {
  Employee,
  EmployeeStatus,
  GOLONGAN_LIST,
  STATUS_KEPEGAWAIAN_LIST,
  SchoolSettings,
  ShiftCode,
  SignatorySettings,
} from '../../lib/types';
import { formatPhoneDisplay } from '../../lib/attendanceUtils';
import {
  deleteEmployee,
  importEmployeesBatch,
  saveEmployee,
} from '../../lib/dataService';
import {
  downloadEmployeeTemplate,
  exportEmployeesReport,
  parseEmployeeExcel,
} from '../../lib/exportUtils';
import { PrintSettingsPanel, usePrintConfig } from '../PrintSettingsPanel';
import { ConfirmDialog } from '../ConfirmDialog';

interface EmployeesPanelProps {
  employees: Employee[];
  canEdit: boolean;
  school: SchoolSettings;
  signatory: SignatorySettings;
  onEmployeesChange: (next: Employee[]) => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

export function EmployeesPanel({
  employees,
  canEdit,
  school,
  signatory,
  onEmployeesChange,
  onNotify,
}: EmployeesPanelProps) {
  const [printCfg, updatePrintCfg] = usePrintConfig('pegawai', 'Potret');
  const [editingOldNip, setEditingOldNip] = useState('');
  const [nip, setNip] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [jabatan, setJabatan] = useState('');
  const [status, setStatus] = useState<EmployeeStatus>('');
  const [jenisPtk, setJenisPtk] = useState('');
  const [golongan, setGolongan] = useState('');
  const [shift, setShift] = useState<ShiftCode>('1');
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [confirmDel, setConfirmDel] = useState<Employee | null>(null);

  const resetForm = () => {
    setEditingOldNip('');
    setNip('');
    setName('');
    setPhone('');
    setJabatan('');
    setStatus('');
    setJenisPtk('');
    setGolongan('');
    setShift('1');
  };

  const startEdit = (e: Employee) => {
    setEditingOldNip(e.nip);
    setNip(e.nip);
    setName(e.name);
    setPhone(e.phone || '');
    setJabatan(e.jabatan || '');
    setStatus(e.status || '');
    setJenisPtk(e.jenisPtk || '');
    setGolongan(e.golongan || '');
    setShift(e.shift || '1');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    try {
      const next = await saveEmployee(editingOldNip, {
        nip,
        name,
        phone,
        jabatan,
        status,
        jenisPtk,
        golongan,
        shift,
        active: true,
      });
      onEmployeesChange(next);
      resetForm();
      onNotify('Data pegawai berhasil disimpan & indeks kiosk diperbarui.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan pegawai.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onNotify('Memproses berkas Excel...', 'info');
      const rows = await parseEmployeeExcel(file);
      if (!rows.length) {
        onNotify('Tidak ada baris data valid di dalam berkas Excel.', 'warning');
        return;
      }
      const res = await importEmployeesBatch(rows);
      onEmployeesChange(res.list);
      onNotify(
        `Impor selesai: ${res.added} ditambah, ${res.updated} diperbarui, ${res.skipped} dilewati.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengimpor berkas Excel.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!confirmDel) return;
    try {
      const next = await deleteEmployee(confirmDel.nip);
      onEmployeesChange(next);
      if (editingOldNip === confirmDel.nip) resetForm();
      onNotify(`Pegawai ${confirmDel.name} dihapus.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus pegawai.', 'error');
    } finally {
      setConfirmDel(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.nip.includes(q) ||
        e.phone.includes(q) ||
        e.jabatan.toLowerCase().includes(q)
    );
  }, [employees, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#142422]">Data Pegawai</h1>
          <p className="text-sm text-[#566B68] mt-1">
            Kelola NIP, nomor WhatsApp untuk notifikasi kehadiran, golongan, dan pembagian shift ({employees.length} pegawai).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportEmployeesReport(employees, 'xlsx', printCfg, school.schoolName, signatory)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => exportEmployeesReport(employees, 'pdf', printCfg, school.schoolName, signatory)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      <PrintSettingsPanel config={printCfg} onChange={updatePrintCfg} />

      {canEdit && (
        <form onSubmit={handleSave} className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#142422]">
              {editingOldNip ? `Edit Pegawai (${editingOldNip})` : 'Tambah Pegawai Baru'}
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={downloadEmployeeTemplate}
                className="text-xs font-medium text-[#0F5E56] hover:underline whitespace-nowrap"
              >
                Format Excel
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6] cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                <span>Impor .xlsx</span>
                <input type="file" accept=".xlsx,.xls" onChange={handleImport} className="hidden" />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              inputMode="numeric"
              required
              value={nip}
              onChange={(e) => setNip(e.target.value)}
              placeholder="NIP (5–20 digit angka)"
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg font-mono tabular-nums"
            />
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nama lengkap pegawai"
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="No. WA (contoh: 081234567890)"
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg font-mono tabular-nums"
            />
            <input
              type="text"
              value={jabatan}
              onChange={(e) => setJabatan(e.target.value)}
              placeholder="Jabatan"
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
            />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as EmployeeStatus)}
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg bg-white"
            >
              <option value="">Status Kepegawaian</option>
              {STATUS_KEPEGAWAIAN_LIST.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <input
              type="text"
              value={jenisPtk}
              onChange={(e) => setJenisPtk(e.target.value)}
              placeholder="Jenis PTK"
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
            />
            <select
              value={golongan}
              onChange={(e) => setGolongan(e.target.value)}
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg bg-white"
            >
              <option value="">Golongan (opsional)</option>
              {GOLONGAN_LIST.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
            <select
              value={shift}
              onChange={(e) => setShift(e.target.value as ShiftCode)}
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg bg-white"
            >
              <option value="1">Shift 1</option>
              <option value="2">Shift 2</option>
              <option value="3">Shift 3</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : editingOldNip ? 'Simpan Perubahan' : 'Simpan Pegawai'}</span>
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 text-sm font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
            >
              Kosongkan
            </button>
          </div>
        </form>
      )}

      {/* Table */}
      <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#EAEFEE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari nama, NIP, no. WA, atau jabatan..."
            className="w-full sm:w-80 px-3 py-1.5 text-sm border border-[#C6D3D0] rounded-lg"
          />
          <div className="flex items-center gap-2 text-xs text-[#566B68]">
            <span>Tampilkan</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 border border-[#C6D3D0] rounded-md bg-white text-[#142422]"
            >
              {[10, 20, 50, 100].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
            <span className="tabular-nums">dari {filtered.length}</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F8FAF9] text-xs font-medium text-[#566B68] border-b border-[#EAEFEE]">
              <tr>
                <th className="px-4 py-3 text-left">No</th>
                <th className="px-4 py-3 text-left">NIP</th>
                <th className="px-4 py-3 text-left">Nama</th>
                <th className="px-4 py-3 text-left">No. WA</th>
                <th className="px-4 py-3 text-left">Jabatan</th>
                <th className="px-4 py-3 text-left">Status / Gol</th>
                <th className="px-4 py-3 text-left">Shift</th>
                {canEdit && <th className="px-4 py-3 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFEE]">
              {paged.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 8 : 7} className="px-4 py-10 text-center text-sm text-[#566B68]">
                    {employees.length === 0
                      ? 'Belum ada data pegawai. Tambahkan secara manual atau impor berkas Excel.'
                      : 'Tidak ada pegawai yang cocok dengan pencarian.'}
                  </td>
                </tr>
              ) : (
                paged.map((e, idx) => (
                  <tr key={e.nip} className="hover:bg-[#FAFCFB]">
                    <td className="px-4 py-3 font-mono text-xs text-[#566B68] tabular-nums">
                      {(safePage - 1) * pageSize + idx + 1}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#142422] tabular-nums">{e.nip}</td>
                    <td className="px-4 py-3 font-medium text-[#142422]">{e.name}</td>
                    <td className={`px-4 py-3 font-mono text-xs tabular-nums ${e.phone ? 'text-[#142422]' : 'text-[#94A8A4]'}`}>
                      {formatPhoneDisplay(e.phone)}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#566B68]">{e.jabatan || '-'}</td>
                    <td className="px-4 py-3 text-xs text-[#566B68]">
                      {[e.status, e.golongan].filter(Boolean).join(' · ') || '-'}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#142422] tabular-nums">Shift {e.shift}</td>
                    {canEdit && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEdit(e)}
                            className="p-1.5 text-[#0F5E56] hover:bg-[#EFF7F6] rounded-md"
                            aria-label="Edit pegawai"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDel(e)}
                            className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md"
                            aria-label="Hapus pegawai"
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

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-[#EAEFEE] flex items-center justify-between text-xs text-[#566B68]">
            <button
              type="button"
              disabled={safePage === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 bg-[#EEF3F2] text-[#142422] rounded-md disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <span className="tabular-nums">Halaman {safePage} dari {totalPages}</span>
            <button
              type="button"
              disabled={safePage === totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 bg-[#EEF3F2] text-[#142422] rounded-md disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmDel)}
        title="Hapus Data Pegawai"
        message={`Anda yakin ingin menghapus ${confirmDel?.name || ''} (NIP: ${confirmDel?.nip || ''})?`}
        confirmLabel="Hapus Pegawai"
        danger
        onConfirm={handleDelete}
        onCancel={() => setConfirmDel(null)}
      />
    </div>
  );
}
