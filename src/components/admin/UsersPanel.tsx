import { useEffect, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import {
  BOOTSTRAPPED_SUPERADMIN_EMAIL,
  InviteRole,
  ROLE_LABELS,
  UserInvite,
  UserProfile,
  UserRole,
} from '../../lib/types';
import {
  deleteInvite,
  deleteUserProfile,
  listInvites,
  listUsers,
  updateUserRoleOrStatus,
  upsertInvite,
} from '../../lib/dataService';
import { ConfirmDialog } from '../ConfirmDialog';

interface UsersPanelProps {
  currentUser: UserProfile;
  onNotify: (text: string, tone?: 'info' | 'success' | 'error' | 'warning') => void;
}

export function UsersPanel({ currentUser, onNotify }: UsersPanelProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [invites, setInvites] = useState<UserInvite[]>([]);
  const [loading, setLoading] = useState(true);

  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRole, setInvRole] = useState<InviteRole>('operator');
  const [invNotes, setInvNotes] = useState('');
  const [savingInv, setSavingInv] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'user' | 'invite';
    id: string;
    label: string;
  } | null>(null);

  const isSuperAdmin = currentUser.role === 'superadmin';

  const loadAll = async () => {
    setLoading(true);
    try {
      const u = await listUsers();
      setUsers(u);
      if (isSuperAdmin) {
        const inv = await listInvites();
        setInvites(inv);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat daftar pengguna.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdmin]);

  const handleRoleChange = async (u: UserProfile, role: UserRole) => {
    if (!isSuperAdmin) return;
    try {
      await updateUserRoleOrStatus(u.uid, {
        role,
        active: u.active,
        displayName: u.displayName,
        photoURL: u.photoURL,
      });
      setUsers((prev) => prev.map((x) => (x.uid === u.uid ? { ...x, role } : x)));
      onNotify(`Peran ${u.displayName} diperbarui menjadi ${ROLE_LABELS[role]}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengubah peran.', 'error');
    }
  };

  const handleToggleActive = async (u: UserProfile) => {
    if (!isSuperAdmin) return;
    const nextActive = !u.active;
    try {
      await updateUserRoleOrStatus(u.uid, {
        role: u.role,
        active: nextActive,
        displayName: u.displayName,
        photoURL: u.photoURL,
      });
      setUsers((prev) => prev.map((x) => (x.uid === u.uid ? { ...x, active: nextActive } : x)));
      onNotify(
        `Akun ${u.displayName} ${nextActive ? 'diaktifkan kembali' : 'dinonaktifkan'}.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui status akun.', 'error');
    }
  };

  const handleAddInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setSavingInv(true);
    try {
      await upsertInvite({
        email: invEmail,
        displayName: invName || invEmail.split('@')[0],
        role: invRole,
        notes: invNotes,
      });
      setInvEmail('');
      setInvName('');
      setInvNotes('');
      await loadAll();
      onNotify('Pra-persetujuan email berhasil disimpan.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan undangan.', 'error');
    } finally {
      setSavingInv(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    try {
      if (confirmDelete.type === 'user') {
        await deleteUserProfile(confirmDelete.id);
        setUsers((prev) => prev.filter((u) => u.uid !== confirmDelete.id));
      } else {
        await deleteInvite(confirmDelete.id);
        setInvites((prev) => prev.filter((i) => i.id !== confirmDelete.id));
      }
      onNotify('Data berhasil dihapus.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus data.', 'error');
    } finally {
      setConfirmDelete(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#142422]">Manajemen Pengguna & Hak Akses</h1>
        <p className="text-sm text-[#566B68] mt-1">
          Kelola akun Google yang terhubung, setujui pengguna baru, dan atur peran RBAC secara real-time di Firestore.
        </p>
      </div>

      {/* Invite / Pre-approval form (Super Admin only) */}
      {isSuperAdmin && (
        <form
          onSubmit={handleAddInvite}
          className="bg-white border border-[#DDE4E2] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#0F5E56]" />
            <h2 className="text-sm font-semibold text-[#142422]">Pra-Persetujuan Email Google Baru</h2>
          </div>
          <p className="text-xs text-[#566B68]">
            Daftarkan email Google staf sebelum mereka login pertama kali agar langsung memperoleh peran yang ditetapkan.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="email"
              required
              value={invEmail}
              onChange={(e) => setInvEmail(e.target.value)}
              placeholder="nama@gmail.com"
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
            />
            <input
              type="text"
              required
              value={invName}
              onChange={(e) => setInvName(e.target.value)}
              placeholder="Nama lengkap"
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
            />
            <select
              value={invRole}
              onChange={(e) => setInvRole(e.target.value as InviteRole)}
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg bg-white"
            >
              <option value="operator">Operator (Kiosk & WA)</option>
              <option value="admin">Administrator</option>
              <option value="viewer">Pemantau (Baca saja)</option>
            </select>
            <input
              type="text"
              value={invNotes}
              onChange={(e) => setInvNotes(e.target.value)}
              placeholder="Catatan (opsional)"
              className="px-3 py-2 text-sm border border-[#C6D3D0] rounded-lg"
            />
          </div>
          <button
            type="submit"
            disabled={savingInv}
            className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44] disabled:opacity-50"
          >
            {savingInv ? 'Menyimpan...' : 'Simpan Pra-Persetujuan'}
          </button>
        </form>
      )}

      {/* Active Accounts Table */}
      <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAEFEE]">
          <h2 className="text-sm font-semibold text-[#142422]">
            Daftar Akun Terdaftar ({users.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#F8FAF9] text-xs font-medium text-[#566B68] border-b border-[#EAEFEE]">
              <tr>
                <th className="px-5 py-3 text-left">Pengguna</th>
                <th className="px-4 py-3 text-left">Email</th>
                <th className="px-4 py-3 text-left">Peran</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFEE]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#566B68]">
                    Memuat daftar akun...
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = u.uid === currentUser.uid;
                  const isPrimary = u.email.toLowerCase() === BOOTSTRAPPED_SUPERADMIN_EMAIL;
                  return (
                    <tr key={u.uid} className="hover:bg-[#FAFCFB]">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          {u.photoURL ? (
                            <img
                              src={u.photoURL}
                              alt={u.displayName}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-[#EAF3F1] text-[#0F5E56] flex items-center justify-center text-xs font-bold shrink-0">
                              {u.displayName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <p className="font-medium text-[#142422]">{u.displayName}</p>
                            {isPrimary && (
                              <p className="text-xs text-[#0F5E56]">Pemilik Utama</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#566B68]">{u.email}</td>
                      <td className="px-4 py-3">
                        {isSuperAdmin && !isPrimary && !isSelf ? (
                          <select
                            value={u.role}
                            onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                            className="px-2.5 py-1.5 text-xs border border-[#C6D3D0] rounded-md bg-white"
                          >
                            <option value="superadmin">Super Admin</option>
                            <option value="admin">Administrator</option>
                            <option value="operator">Operator</option>
                            <option value="viewer">Pemantau</option>
                            <option value="pending">Menunggu Persetujuan</option>
                          </select>
                        ) : (
                          <span className="text-xs font-medium text-[#142422]">
                            {ROLE_LABELS[u.role]}
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-4 py-3 text-xs font-medium ${
                          u.active ? 'text-[#15803D]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {u.active ? 'Aktif' : 'Nonaktif'}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {isSuperAdmin && !isPrimary && !isSelf && (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleToggleActive(u)}
                              className="px-2.5 py-1.5 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-md hover:bg-[#DFE8E6]"
                            >
                              {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDelete({
                                  type: 'user',
                                  id: u.uid,
                                  label: u.displayName,
                                })
                              }
                              aria-label="Hapus pengguna"
                              className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pending Invites Table */}
      {isSuperAdmin && invites.length > 0 && (
        <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EAEFEE]">
            <h2 className="text-sm font-semibold text-[#142422]">Daftar Pra-Persetujuan ({invites.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F8FAF9] text-xs font-medium text-[#566B68] border-b border-[#EAEFEE]">
                <tr>
                  <th className="px-5 py-3 text-left">Email</th>
                  <th className="px-4 py-3 text-left">Nama</th>
                  <th className="px-4 py-3 text-left">Peran Awal</th>
                  <th className="px-4 py-3 text-left">Catatan</th>
                  <th className="px-5 py-3 text-right">Hapus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAEFEE]">
                {invites.map((inv) => (
                  <tr key={inv.id} className="hover:bg-[#FAFCFB]">
                    <td className="px-5 py-3 text-xs font-medium text-[#142422]">{inv.email}</td>
                    <td className="px-4 py-3 text-xs text-[#142422]">{inv.displayName}</td>
                    <td className="px-4 py-3 text-xs text-[#0F5E56] font-medium">
                      {ROLE_LABELS[inv.role]}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#566B68]">{inv.notes || '-'}</td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDelete({
                            type: 'invite',
                            id: inv.id,
                            label: inv.email,
                          })
                        }
                        className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Role matrix */}
      <div className="bg-white border border-[#DDE4E2] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAEFEE]">
          <h2 className="text-sm font-semibold text-[#142422]">Matriks Hak Akses</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#F8FAF9] text-[#566B68] font-medium border-b border-[#EAEFEE]">
              <tr>
                <th className="px-5 py-2.5 text-left">Fitur</th>
                <th className="px-3 py-2.5 text-center">Super Admin</th>
                <th className="px-3 py-2.5 text-center">Admin</th>
                <th className="px-3 py-2.5 text-center">Operator</th>
                <th className="px-3 py-2.5 text-center">Pemantau</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFEE] text-[#142422]">
              {[
                ['Kiosk presensi & catat kehadiran', 'Ya', 'Ya', 'Ya', 'Tidak'],
                ['Lihat rekap harian, bulanan & tukin', 'Ya', 'Ya', 'Ya', 'Ya'],
                ['Kirim notifikasi WhatsApp pegawai', 'Ya', 'Ya', 'Ya', 'Tidak'],
                ['Kelola pegawai, jadwal, libur & lokasi', 'Ya', 'Ya', 'Tidak', 'Tidak'],
                ['Atur template WA & identitas instansi', 'Ya', 'Ya', 'Tidak', 'Tidak'],
                ['Backup & restore data', 'Ya', 'Ya', 'Tidak', 'Tidak'],
                ['Kelola pengguna, peran & lisensi', 'Ya', 'Tidak', 'Tidak', 'Tidak'],
              ].map(([feat, ...cols]) => (
                <tr key={feat}>
                  <td className="px-5 py-2.5 font-medium">{feat}</td>
                  {cols.map((c, i) => (
                    <td
                      key={i}
                      className={`px-3 py-2.5 text-center ${
                        c === 'Ya' ? 'text-[#15803D] font-medium' : 'text-[#8DA09C]'
                      }`}
                    >
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Hapus Data Pengguna"
        message={`Anda yakin ingin menghapus ${confirmDelete?.label || ''}?`}
        confirmLabel="Hapus"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
