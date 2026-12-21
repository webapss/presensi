import { useState } from 'react';
import { Download, Upload } from 'lucide-react';
import {
  BackupPayload,
  exportFullBackup,
  restoreFullBackup,
} from '../../lib/dataService';
import { ConfirmDialog } from '../ConfirmDialog';

interface BackupPanelProps {
  onRestored: () => Promise<void>;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

export function BackupPanel({ onRestored, onNotify }: BackupPanelProps) {
  const [busy, setBusy] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<BackupPayload | null>(null);
  const [pendingFileName, setPendingFileName] = useState('');

  const handleBackup = async () => {
    setBusy(true);
    try {
      const data = await exportFullBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Backup_Presensi_Firebase_${data.waktu}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('Berkas backup JSON berhasil diunduh.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membuat backup.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as BackupPayload;
      if (!parsed || !['presensi-firebase', 'presensi'].includes(parsed.app)) {
        onNotify('Format berkas backup tidak valid.', 'error');
        return;
      }
      setPendingFileName(file.name);
      setPendingRestore(parsed);
    } catch {
      onNotify('Berkas JSON tidak dapat dibaca.', 'error');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setBusy(true);
    try {
      const msg = await restoreFullBackup(pendingRestore);
      setPendingRestore(null);
      await onRestored();
      onNotify(msg, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memulihkan data.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#142422]">Backup, Restore & Integrasi GitHub</h1>
        <p className="text-sm text-[#566B68] mt-1">
          Unduh cadangan seluruh koleksi Firebase Firestore atau pulihkan kembali dari berkas JSON.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
          <h2 className="text-base font-bold text-[#142422]">Unduh Backup Lengkap</h2>
          <p className="text-sm text-[#566B68] leading-relaxed">
            Mencakup data pegawai (termasuk nomor WhatsApp), catatan kehadiran, hari libur, tukin, identitas instansi, lokasi GPS, jadwal shift, dan template WhatsApp.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={handleBackup}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>{busy ? 'Menyiapkan...' : 'Unduh Backup (.json)'}</span>
          </button>
        </div>

        <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
          <h2 className="text-base font-bold text-[#142422]">Restore Data</h2>
          <p className="text-sm text-[#566B68] leading-relaxed">
            Memulihkan data dari berkas backup JSON hasil ekspor aplikasi ini. Data yang memiliki NIP atau tanggal sama akan diperbarui.
          </p>
          <label className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6] cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Pilih Berkas Backup (.json)</span>
            <input type="file" accept=".json" onChange={handleFilePick} className="hidden" />
          </label>
        </div>
      </div>

      <div className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-3">
        <h2 className="text-base font-bold text-[#142422]">Status Migrasi Firebase & GitHub</h2>
        <ul className="text-sm text-[#566B68] space-y-1.5 list-disc list-inside">
          <li>Seluruh data Google Sheets sebelumnya telah diganti dengan koleksi Cloud Firestore terstruktur dengan aturan keamanan RBAC.</li>
          <li>Autentikasi username/password lokal Apps Script telah dimigrasikan ke Firebase Authentication (Google Sign-In) dengan manajemen peran.</li>
          <li>Penyimpanan foto & surat diisolasi pada koleksi terpisah agar kueri rekap tetap cepat dan hemat kuota baca Firestore.</li>
          <li>Siap disinkronkan ke repositori GitHub Anda langsung melalui panel GitHub di AI Studio.</li>
        </ul>
      </div>

      <ConfirmDialog
        open={Boolean(pendingRestore)}
        title="Konfirmasi Restore Data"
        message={`Pulihkan data dari "${pendingFileName}"? Data pegawai, kehadiran, jadwal, dan pengaturan yang cocok akan diperbarui di Firestore.`}
        confirmLabel="Pulihkan Sekarang"
        danger
        onConfirm={handleConfirmRestore}
        onCancel={() => setPendingRestore(null)}
      />
    </div>
  );
}
