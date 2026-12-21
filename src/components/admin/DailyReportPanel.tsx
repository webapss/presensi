import { useEffect, useState } from 'react';
import { Download, Image, Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import {
  AttendanceMedia,
  AttendanceRecord,
  AttendanceStatus,
  Employee,
  SchoolSettings,
  SignatorySettings,
} from '../../lib/types';
import { readFileAsDataUrl, resizeImageToDataUrl, todayIso } from '../../lib/attendanceUtils';
import {
  deleteAttendanceRecord,
  getAttendanceMedia,
  listAttendanceByRange,
  resetAttendancePulang,
  upsertManualAttendance,
} from '../../lib/dataService';
import { exportDailyReport, exportDailyWithPhotosPdf } from '../../lib/exportUtils';
import { PrintSettingsPanel, usePrintConfig } from '../PrintSettingsPanel';
import { ConfirmDialog } from '../ConfirmDialog';

interface DailyReportPanelProps {
  employees: Employee[];
  canEdit: boolean;
  canDelete: boolean;
  school: SchoolSettings;
  signatory: SignatorySettings;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

export function DailyReportPanel({
  employees,
  canEdit,
  canDelete,
  school,
  signatory,
  onNotify,
}: DailyReportPanelProps) {
  const [printCfg, updatePrintCfg] = usePrintConfig('harian', 'Potret');
  const today = todayIso();
  const [fromDate, setFromDate] = useState(`${today.slice(0, 8)}01`);
  const [toDate, setToDate] = useState(today);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);

  // Manual attendance form
  const [mNip, setMNip] = useState('');
  const [mDate, setMDate] = useState(today);
  const [mStatus, setMStatus] = useState<AttendanceStatus>('Tepat waktu');
  const [mMasuk, setMMasuk] = useState('07:00');
  const [mPulang, setMPulang] = useState('');
  const [mNotes, setMNotes] = useState('');
  const [mSurat, setMSurat] = useState<{ dataUrl: string; mime: 'image/jpeg' | 'image/png' | 'application/pdf'; name: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // Media preview modal
  const [mediaView, setMediaView] = useState<{ title: string; media: AttendanceMedia } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'reset' | 'delete';
    rec: AttendanceRecord;
  } | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const list = await listAttendanceByRange(fromDate, toDate);
      setRecords(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat rekap harian.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!mNip && employees.length) {
      setMNip(employees[0].nip);
    }
  }, [employees, mNip]);

  const handleOpenMedia = async (rec: AttendanceRecord, kind: 'masuk' | 'pulang' | 'surat') => {
    try {
      const media = await getAttendanceMedia(rec.id, kind);
      if (!media) {
        onNotify('Berkas foto/surat tidak ditemukan.', 'warning');
        return;
      }
      setMediaView({
        title: `${kind === 'surat' ? 'Surat' : kind === 'masuk' ? 'Foto Masuk' : 'Foto Pulang'} · ${rec.name} (${rec.date})`,
        media,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat media.', 'error');
    }
  };

  const handleSuratSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1048576) {
      onNotify('Ukuran surat melebihi 1 MB.', 'error');
      return;
    }
    try {
      if (file.type === 'application/pdf') {
        const dataUrl = await readFileAsDataUrl(file);
        if (dataUrl.length > 650000) {
          onNotify('Ukuran PDF terlalu besar untuk disimpan langsung di Firestore.', 'error');
          return;
        }
        setMSurat({ dataUrl, mime: 'application/pdf', name: file.name });
      } else {
        const dataUrl = await resizeImageToDataUrl(file, 720, 'image/jpeg', 0.72);
        setMSurat({ dataUrl, mime: 'image/jpeg', name: file.name });
      }
    } catch {
      onNotify('Gagal memproses berkas surat.', 'error');
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((x) => x.nip === mNip);
    if (!emp) {
      onNotify('Pilih pegawai terlebih dahulu.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await upsertManualAttendance({
        date: mDate,
        nip: emp.nip,
        name: emp.name,
        shift: emp.shift,
        status: mStatus,
        masukTime: mMasuk,
        pulangTime: mPulang,
        notes: mNotes,
        suratDataUrl: mSurat?.dataUrl,
        suratMimeType: mSurat?.mime,
      });
      setMSurat(null);
      setMNotes('');
      await loadData();
      onNotify(`Kehadiran ${emp.name} (${mDate}) tersimpan.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan kehadiran.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportWithPhotos = async () => {
    if (!records.length) {
      onNotify('Tidak ada data untuk diunduh.', 'warning');
      return;
    }
    if (records.length > 100) {
      onNotify(`Ada ${records.length} baris. Persempit rentang tanggal (maks. 100 baris).`, 'warning');
      return;
    }
    onNotify('Menyiapkan foto untuk PDF...', 'info');
    const photoMap: Record<string, { masuk?: string; pulang?: string }> = {};
    for (const rec of records) {
      const entry: { masuk?: string; pulang?: string } = {};
      if (rec.hasMasukPhoto) {
        const m = await getAttendanceMedia(rec.id, 'masuk').catch(() => null);
        if (m) entry.masuk = m.dataUrl;
      }
      if (rec.hasPulangPhoto) {
        const p = await getAttendanceMedia(rec.id, 'pulang').catch(() => null);
        if (p) entry.pulang = p.dataUrl;
      }
      photoMap[rec.id] = entry;
    }
    exportDailyWithPhotosPdf(records, photoMap, fromDate, toDate, school.schoolName, signatory);
    onNotify('PDF lengkap dengan foto berhasil diunduh.', 'success');
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    const { type, rec } = confirmAction;
    try {
      if (type === 'reset') {
        await resetAttendancePulang(rec.date, rec.nip);
        onNotify('Absen pulang berhasil direset.', 'success');
      } else {
        await deleteAttendanceRecord(rec.date, rec.nip);
        onNotify('Data presensi berhasil dihapus.', 'success');
      }
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Operasi gagal.', 'error');
    } finally {
      setConfirmAction(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#142422]">Rekap Harian</h1>
        <p className="text-sm text-[#566B68] mt-1">
          Tinjau kehadiran harian, foto presensi, surat izin/sakit, dan ubah status manual bila diperlukan.
        </p>
      </div>

      {/* Filters & Export */}
      <div className="bg-white border border-[#DDE4E2] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-[#566B68] space-y-1">
            <span>Dari Tanggal</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="block px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg"
            />
          </label>
          <label className="text-xs text-[#566B68] space-y-1">
            <span>Sampai Tanggal</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="block px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg"
            />
          </label>
          <button
            type="button"
            disabled={loading}
            onClick={loadData}
            className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
          >
            {loading ? 'Memuat...' : 'Tampilkan'}
          </button>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <button
              type="button"
              onClick={() => exportDailyReport(records, fromDate, toDate, 'xlsx', printCfg, school.schoolName, signatory)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() => exportDailyReport(records, fromDate, toDate, 'pdf', printCfg, school.schoolName, signatory)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={handleExportWithPhotos}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
            >
              <Image className="w-3.5 h-3.5" />
              <span>PDF + Foto (F4)</span>
            </button>
          </div>
        </div>
        <PrintSettingsPanel config={printCfg} onChange={updatePrintCfg} />
      </div>

      {/* Table */}
      <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F8FAF9] text-xs font-medium text-[#566B68] border-b border-[#EAEFEE]">
              <tr>
                <th className="px-4 py-3 text-left">Tanggal</th>
                <th className="px-4 py-3 text-left">Nama / NIP</th>
                <th className="px-4 py-3 text-left">Masuk</th>
                <th className="px-4 py-3 text-left">Pulang</th>
                <th className="px-4 py-3 text-left">Keterangan</th>
                <th className="px-4 py-3 text-left">Bukti</th>
                {canEdit && <th className="px-4 py-3 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFEE]">
              {records.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 7 : 6} className="px-4 py-10 text-center text-sm text-[#566B68]">
                    Belum ada presensi pada rentang tanggal ini.
                  </td>
                </tr>
              ) : (
                records.map((r) => (
                  <tr key={r.id} className="hover:bg-[#FAFCFB]">
                    <td className="px-4 py-3 font-mono text-xs text-[#566B68] tabular-nums">{r.date}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#142422]">{r.name}</p>
                      <p className="text-xs font-mono text-[#566B68] tabular-nums">{r.nip}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.masukTime}</td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums">{r.pulangTime}</td>
                    <td
                      className={`px-4 py-3 text-xs font-medium ${
                        r.status === 'Tepat waktu'
                          ? 'text-[#15803D]'
                          : r.status === 'Terlambat'
                            ? 'text-[#B45309]'
                            : r.status === 'Alpa'
                              ? 'text-[#B91C1C]'
                              : 'text-[#475569]'
                      }`}
                    >
                      {r.status}
                    </td>
                    <td className="px-4 py-3 text-xs space-x-2 whitespace-nowrap">
                      {r.hasMasukPhoto && (
                        <button
                          type="button"
                          onClick={() => handleOpenMedia(r, 'masuk')}
                          className="text-[#0F5E56] hover:underline"
                        >
                          Masuk
                        </button>
                      )}
                      {r.hasPulangPhoto && (
                        <button
                          type="button"
                          onClick={() => handleOpenMedia(r, 'pulang')}
                          className="text-[#0F5E56] hover:underline"
                        >
                          Pulang
                        </button>
                      )}
                      {r.hasSurat && (
                        <button
                          type="button"
                          onClick={() => handleOpenMedia(r, 'surat')}
                          className="text-[#0F5E56] hover:underline"
                        >
                          Surat
                        </button>
                      )}
                      {!r.hasMasukPhoto && !r.hasPulangPhoto && !r.hasSurat && (
                        <span className="text-[#94A8A4]">-</span>
                      )}
                    </td>
                    {canEdit && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setMNip(r.nip);
                              setMDate(r.date);
                              setMStatus(r.status);
                              setMMasuk(r.masukTime && r.masukTime !== '-' ? r.masukTime.slice(0, 5) : '');
                              setMPulang(r.pulangTime && r.pulangTime !== '-' ? r.pulangTime.slice(0, 5) : '');
                              setMNotes(r.notes || '');
                            }}
                            className="p-1.5 text-[#0F5E56] hover:bg-[#EFF7F6] rounded-md"
                            aria-label="Edit kehadiran"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {r.pulangTime !== '-' && (
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ type: 'reset', rec: r })}
                              className="p-1.5 text-[#B45309] hover:bg-[#FFFBEB] rounded-md"
                              aria-label="Reset absen pulang"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ type: 'delete', rec: r })}
                              className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md"
                              aria-label="Hapus presensi"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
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

      {/* Manual attendance form */}
      {canEdit && (
        <form onSubmit={handleSaveManual} className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4">
          <h2 className="text-base font-bold text-[#142422]">Atur Kehadiran Manual / Izin / Sakit / Alpa</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="text-xs text-[#566B68] space-y-1">
              <span>Pegawai</span>
              <select
                value={mNip}
                onChange={(e) => setMNip(e.target.value)}
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg bg-white"
              >
                {employees.map((e) => (
                  <option key={e.nip} value={e.nip}>
                    {e.name} — {e.nip}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-[#566B68] space-y-1">
              <span>Tanggal</span>
              <input
                type="date"
                required
                value={mDate}
                onChange={(e) => setMDate(e.target.value)}
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg"
              />
            </label>
            <label className="text-xs text-[#566B68] space-y-1">
              <span>Status Kehadiran</span>
              <select
                value={mStatus}
                onChange={(e) => setMStatus(e.target.value as AttendanceStatus)}
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg bg-white"
              >
                <option value="Tepat waktu">Tepat waktu</option>
                <option value="Terlambat">Terlambat</option>
                <option value="Izin">Izin</option>
                <option value="Sakit">Sakit</option>
                <option value="Alpa">Alpa</option>
              </select>
            </label>
            {!['Izin', 'Sakit', 'Alpa'].includes(mStatus) ? (
              <>
                <label className="text-xs text-[#566B68] space-y-1">
                  <span>Jam Masuk</span>
                  <input
                    type="time"
                    required
                    value={mMasuk}
                    onChange={(e) => setMMasuk(e.target.value)}
                    className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg font-mono"
                  />
                </label>
                <label className="text-xs text-[#566B68] space-y-1">
                  <span>Jam Pulang (opsional)</span>
                  <input
                    type="time"
                    value={mPulang}
                    onChange={(e) => setMPulang(e.target.value)}
                    className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg font-mono"
                  />
                </label>
              </>
            ) : (
              mStatus !== 'Alpa' && (
                <label className="text-xs text-[#566B68] space-y-1 sm:col-span-2">
                  <span>Surat Izin/Sakit (JPG/PNG/PDF, maks. 1 MB)</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    onChange={handleSuratSelect}
                    className="w-full px-3 py-1.5 text-xs text-[#142422] border border-[#C6D3D0] rounded-lg bg-white"
                  />
                  {mSurat && <span className="text-[#0F5E56] block">{mSurat.name} siap diunggah</span>}
                </label>
              )
            )}
            <label className="text-xs text-[#566B68] space-y-1">
              <span>Catatan</span>
              <input
                type="text"
                value={mNotes}
                onChange={(e) => setMNotes(e.target.value)}
                placeholder="Opsional"
                className="w-full px-3 py-2 text-sm text-[#142422] border border-[#C6D3D0] rounded-lg"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
          >
            {saving ? 'Menyimpan...' : 'Simpan Kehadiran'}
          </button>
        </form>
      )}

      {/* Media Viewer Modal */}
      {mediaView && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-xl bg-white rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EAEFEE] flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[#142422] truncate">{mediaView.title}</p>
              <button
                type="button"
                onClick={() => setMediaView(null)}
                className="p-1 text-[#566B68] hover:text-[#142422]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 flex items-center justify-center bg-[#F5F7F6]">
              {mediaView.media.mimeType === 'application/pdf' ? (
                <a
                  href={mediaView.media.dataUrl}
                  download="surat_presensi.pdf"
                  className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg"
                >
                  Unduh Surat PDF
                </a>
              ) : (
                <img
                  src={mediaView.media.dataUrl}
                  alt={mediaView.title}
                  className="max-h-[70vh] rounded-lg object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.type === 'reset' ? 'Reset Absen Pulang' : 'Hapus Data Presensi'}
        message={
          confirmAction?.type === 'reset'
            ? `Reset jam pulang ${confirmAction.rec.name} pada tanggal ${confirmAction.rec.date}?`
            : `Hapus seluruh catatan presensi ${confirmAction?.rec.name} pada tanggal ${confirmAction?.rec.date}?`
        }
        confirmLabel={confirmAction?.type === 'reset' ? 'Reset Pulang' : 'Hapus'}
        danger
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
