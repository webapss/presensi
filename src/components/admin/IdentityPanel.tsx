import { useEffect, useState } from 'react';
import { SchoolSettings, SignatorySettings } from '../../lib/types';
import { resizeImageToDataUrl } from '../../lib/attendanceUtils';
import {
  saveKioskLockPassword,
  saveSchoolSettings,
  saveSignatorySettings,
} from '../../lib/dataService';

interface IdentityPanelProps {
  school: SchoolSettings;
  signatory: SignatorySettings;
  canEdit: boolean;
  onSchoolChange: (next: SchoolSettings) => void;
  onSignatoryChange: (next: SignatorySettings) => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

export function IdentityPanel({
  school,
  signatory,
  canEdit,
  onSchoolChange,
  onSignatoryChange,
  onNotify,
}: IdentityPanelProps) {
  const [schoolName, setSchoolName] = useState(school.schoolName);
  const [logoPreview, setLogoPreview] = useState(school.logoDataUrl);
  const [savingSchool, setSavingSchool] = useState(false);

  const [place, setPlace] = useState(signatory.place);
  const [date, setDate] = useState(signatory.date);
  const [sigName, setSigName] = useState(signatory.name);
  const [sigNip, setSigNip] = useState(signatory.nip);
  const [savingSig, setSavingSig] = useState(false);

  const [lockPass, setLockPass] = useState('');
  const [savingLock, setSavingLock] = useState(false);

  useEffect(() => {
    setSchoolName(school.schoolName);
    setLogoPreview(school.logoDataUrl);
  }, [school]);

  useEffect(() => {
    setPlace(signatory.place);
    setDate(signatory.date);
    setSigName(signatory.name);
    setSigNip(signatory.nip);
  }, [signatory]);

  const handleLogoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 220, 'image/png');
      setLogoPreview(dataUrl);
    } catch {
      onNotify('Gagal memproses gambar logo.', 'error');
    }
  };

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSchool(true);
    try {
      const next = await saveSchoolSettings(schoolName, logoPreview);
      onSchoolChange({ schoolName: next.schoolName, logoDataUrl: next.logoDataUrl });
      onNotify('Identitas instansi berhasil disimpan.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan identitas.', 'error');
    } finally {
      setSavingSchool(false);
    }
  };

  const handleSaveSignatory = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSig(true);
    try {
      const payload = { place, date, name: sigName, nip: sigNip };
      await saveSignatorySettings(payload);
      onSignatoryChange(payload);
      onNotify('Data atasan penanda tangan tersimpan.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan data atasan.', 'error');
    } finally {
      setSavingSig(false);
    }
  };

  const handleSaveLock = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLock(true);
    try {
      await saveKioskLockPassword(lockPass);
      setLockPass('');
      onNotify('Password kunci layar penuh kiosk berhasil diperbarui.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan password.', 'error');
    } finally {
      setSavingLock(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#142422]">Identitas Instansi & Kiosk</h1>
        <p className="text-sm text-[#566B68] mt-1">
          Atur nama & logo instansi, penanda tangan laporan PDF, serta password kunci layar penuh.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleSaveSchool} className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
          <h2 className="text-base font-bold text-[#142422]">Identitas Instansi</h2>
          <label className="block text-xs text-[#566B68] space-y-1">
            <span>Nama Instansi / Sekolah</span>
            <input
              type="text"
              disabled={!canEdit}
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder="Contoh: SMP Negeri 2 Krui"
              className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg disabled:bg-[#F5F7F6]"
            />
          </label>
          <div className="flex items-center gap-4">
            {logoPreview ? (
              <img
                src={logoPreview}
                alt="Preview logo"
                referrerPolicy="no-referrer"
                className="w-16 h-16 object-contain border border-[#EAEFEE] rounded-lg p-1 bg-white"
              />
            ) : (
              <div className="w-16 h-16 rounded-lg bg-[#EEF3F2] flex items-center justify-center text-xs text-[#566B68]">
                No Logo
              </div>
            )}
            {canEdit && (
              <label className="px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6] cursor-pointer">
                Pilih Logo (PNG/JPG)
                <input type="file" accept="image/*" onChange={handleLogoPick} className="hidden" />
              </label>
            )}
          </div>
          {canEdit && (
            <button
              type="submit"
              disabled={savingSchool}
              className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
            >
              {savingSchool ? 'Menyimpan...' : 'Simpan Identitas'}
            </button>
          )}
        </form>

        <form onSubmit={handleSaveSignatory} className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
          <h2 className="text-base font-bold text-[#142422]">Atasan Penanda Tangan</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs text-[#566B68] space-y-1">
              <span>Tempat Tanda Tangan</span>
              <input
                type="text"
                disabled={!canEdit}
                value={place}
                onChange={(e) => setPlace(e.target.value)}
                placeholder="Contoh: Krui"
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg disabled:bg-[#F5F7F6]"
              />
            </label>
            <label className="block text-xs text-[#566B68] space-y-1">
              <span>Tanggal (kosong = tgl unduh)</span>
              <input
                type="date"
                disabled={!canEdit}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg disabled:bg-[#F5F7F6]"
              />
            </label>
          </div>
          <label className="block text-xs text-[#566B68] space-y-1">
            <span>Nama Kepala Instansi</span>
            <input
              type="text"
              disabled={!canEdit}
              value={sigName}
              onChange={(e) => setSigName(e.target.value)}
              placeholder="Nama lengkap beserta gelar"
              className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg disabled:bg-[#F5F7F6]"
            />
          </label>
          <label className="block text-xs text-[#566B68] space-y-1">
            <span>NIP Kepala (opsional)</span>
            <input
              type="text"
              inputMode="numeric"
              disabled={!canEdit}
              value={sigNip}
              onChange={(e) => setSigNip(e.target.value)}
              placeholder="19700101..."
              className="w-full px-3 py-2 text-sm font-mono text-[#142422] border border-[#C6D3D0] rounded-lg tabular-nums disabled:bg-[#F5F7F6]"
            />
          </label>
          {canEdit && (
            <button
              type="submit"
              disabled={savingSig}
              className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
            >
              {savingSig ? 'Menyimpan...' : 'Simpan Data Atasan'}
            </button>
          )}
        </form>
      </div>

      {canEdit && (
        <form onSubmit={handleSaveLock} className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4 max-w-lg">
          <h2 className="text-base font-bold text-[#142422]">Password Layar Penuh Kiosk</h2>
          <p className="text-xs text-[#566B68]">
            Digunakan untuk membuka kunci mode layar penuh pada perangkat kiosk presensi. Disimpan dalam bentuk hash SHA-256 teracak.
          </p>
          <div className="flex gap-3">
            <input
              type="password"
              required
              minLength={4}
              value={lockPass}
              onChange={(e) => setLockPass(e.target.value)}
              placeholder="Password baru (min. 4 karakter)"
              className="flex-1 px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
            />
            <button
              type="submit"
              disabled={savingLock}
              className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50 whitespace-nowrap"
            >
              {savingLock ? 'Menyimpan...' : 'Simpan Password'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
