import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { LicenseRecord, LicenseSettings } from '../../lib/types';
import { generateLicenseCode, todayIso } from '../../lib/attendanceUtils';
import {
  createLicense,
  deleteLicense,
  listLicenses,
  saveLicenseSettings,
} from '../../lib/dataService';

interface LicensesPanelProps {
  licenseSettings: LicenseSettings;
  onSettingsChange: (next: LicenseSettings) => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

export function LicensesPanel({
  licenseSettings,
  onSettingsChange,
  onNotify,
}: LicensesPanelProps) {
  const [licenses, setLicenses] = useState<LicenseRecord[]>([]);
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState(() => todayIso());
  const [endDate, setEndDate] = useState(() => todayIso());
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      setLicenses(await listLicenses());
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat lisensi.', 'error');
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleEnforce = async () => {
    const next = { ...licenseSettings, enforceLicense: !licenseSettings.enforceLicense };
    try {
      await saveLicenseSettings(next);
      onSettingsChange(next);
      onNotify(
        next.enforceLicense ? 'Pembatasan lisensi diaktifkan.' : 'Pembatasan lisensi dinonaktifkan.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengubah status lisensi.', 'error');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !startDate || !endDate || startDate > endDate) {
      onNotify('Lengkapi nama pengguna dan rentang tanggal yang valid.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const code = generateLicenseCode();
      const updated = await createLicense({ code, name, startDate, endDate });
      setLicenses(updated);
      setName('');
      onNotify(`Kode lisensi ${code} berhasil dibuat.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membuat lisensi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async (lic: LicenseRecord) => {
    const next: LicenseSettings = {
      enforceLicense: licenseSettings.enforceLicense,
      activeCode: lic.code,
      activeName: lic.name,
      activeStart: lic.startDate,
      activeEnd: lic.endDate,
    };
    try {
      await saveLicenseSettings(next);
      onSettingsChange(next);
      onNotify(`Lisensi ${lic.code} diaktifkan untuk ${lic.name}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengaktifkan lisensi.', 'error');
    }
  };

  const handleDelete = async (code: string) => {
    try {
      setLicenses(await deleteLicense(code));
      onNotify('Kode lisensi dihapus.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus lisensi.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#142422]">Manajemen Lisensi</h1>
        <p className="text-sm text-[#566B68] mt-1">
          Kelola kode lisensi aplikasi khusus Super Admin. Aktifkan pembatasan bila diperlukan untuk distribusi instansi.
        </p>
      </div>

      <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-[#142422]">
            Status Pembatasan Lisensi: {licenseSettings.enforceLicense ? 'Aktif' : 'Nonaktif'}
          </p>
          <p className="text-xs text-[#566B68]">
            {licenseSettings.activeCode
              ? `Lisensi aktif: ${licenseSettings.activeName} (${licenseSettings.activeCode}) · berlaku ${licenseSettings.activeStart} s.d. ${licenseSettings.activeEnd}`
              : 'Belum ada lisensi aktif yang dipilih.'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleToggleEnforce}
          className={`px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
            licenseSettings.enforceLicense
              ? 'bg-[#EEF3F2] text-[#142422] hover:bg-[#DFE8E6]'
              : 'bg-[#0F5E56] text-white hover:bg-[#0B4A44]'
          }`}
        >
          {licenseSettings.enforceLicense ? 'Nonaktifkan Pembatasan' : 'Aktifkan Pembatasan'}
        </button>
      </div>

      <form onSubmit={handleCreate} className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[#142422]">Buat Kode Lisensi Baru</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nama instansi / pengguna"
            className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
          />
          <input
            type="date"
            required
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
          />
          <input
            type="date"
            required
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
        >
          {saving ? 'Membuat...' : 'Buat Kode Lisensi'}
        </button>
      </form>

      <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F8FAF9] text-xs font-medium text-[#566B68] border-b border-[#EAEFEE]">
              <tr>
                <th className="px-4 py-3 text-left">Nama</th>
                <th className="px-4 py-3 text-left">Kode Lisensi</th>
                <th className="px-4 py-3 text-left">Masa Berlaku</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFEE]">
              {licenses.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-xs text-[#566B68]">
                    Belum ada kode lisensi yang dibuat.
                  </td>
                </tr>
              ) : (
                licenses.map((lic) => {
                  const isActive = licenseSettings.activeCode === lic.code;
                  return (
                    <tr key={lic.code}>
                      <td className="px-4 py-3 font-medium text-[#142422]">{lic.name}</td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#142422]">{lic.code}</td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#566B68]">
                        {lic.startDate} s.d. {lic.endDate}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isActive}
                            onClick={() => handleActivate(lic)}
                            className="px-2.5 py-1 text-xs font-medium bg-[#EEF3F2] text-[#0F5E56] rounded-md disabled:opacity-50"
                          >
                            {isActive ? 'Sedang Aktif' : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(lic.code)}
                            className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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
    </div>
  );
}
