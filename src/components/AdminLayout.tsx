import { useState } from 'react';
import {
  Building2,
  CalendarClock,
  CalendarDays,
  Camera,
  DatabaseBackup,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { ROLE_LABELS, SchoolSettings, UserProfile } from '../lib/types';

export type AdminTab =
  | 'overview'
  | 'whatsapp'
  | 'pegawai'
  | 'harian'
  | 'bulanan'
  | 'jadwal'
  | 'lokasi'
  | 'tukin'
  | 'identitas'
  | 'pengguna'
  | 'backup'
  | 'lisensi';

interface AdminLayoutProps {
  activeTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  userProfile: UserProfile;
  school: SchoolSettings;
  onBackToKiosk: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: AdminTab;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Array<UserProfile['role']>;
}> = [
  { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard, roles: ['superadmin', 'admin', 'operator', 'viewer'] },
  { id: 'whatsapp', label: 'Notifikasi WA', icon: MessageSquare, roles: ['superadmin', 'admin', 'operator', 'viewer'] },
  { id: 'pegawai', label: 'Data Pegawai', icon: Users, roles: ['superadmin', 'admin', 'operator', 'viewer'] },
  { id: 'harian', label: 'Rekap Harian', icon: FileSpreadsheet, roles: ['superadmin', 'admin', 'operator', 'viewer'] },
  { id: 'bulanan', label: 'Rekap Bulanan', icon: CalendarDays, roles: ['superadmin', 'admin', 'operator', 'viewer'] },
  { id: 'jadwal', label: 'Jadwal & Libur', icon: CalendarClock, roles: ['superadmin', 'admin', 'operator', 'viewer'] },
  { id: 'lokasi', label: 'Lokasi GPS', icon: MapPin, roles: ['superadmin', 'admin', 'viewer'] },
  { id: 'tukin', label: 'Tukin', icon: Wallet, roles: ['superadmin', 'admin', 'viewer'] },
  { id: 'identitas', label: 'Identitas', icon: Building2, roles: ['superadmin', 'admin'] },
  { id: 'pengguna', label: 'Pengguna', icon: ShieldCheck, roles: ['superadmin', 'admin'] },
  { id: 'backup', label: 'Backup & GitHub', icon: DatabaseBackup, roles: ['superadmin', 'admin'] },
  { id: 'lisensi', label: 'Lisensi', icon: KeyRound, roles: ['superadmin'] },
];

export function AdminLayout({
  activeTab,
  onSelectTab,
  userProfile,
  school,
  onBackToKiosk,
  onSignOut,
  children,
}: AdminLayoutProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(userProfile.role));
  const currentLabel = visibleItems.find((i) => i.id === activeTab)?.label || 'Dashboard';

  const navContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 border-b border-[#EAEFEE] flex items-center gap-3 shrink-0">
        {school.logoDataUrl ? (
          <img
            src={school.logoDataUrl}
            alt={school.schoolName || 'Logo'}
            referrerPolicy="no-referrer"
            className="w-8 h-8 object-contain shrink-0"
          />
        ) : (
          <div className="w-8 h-8 rounded-lg bg-[#0F5E56] text-white flex items-center justify-center text-xs font-bold shrink-0">
            EP
          </div>
        )}
        <span className="font-bold text-sm text-[#142422] truncate whitespace-nowrap">
          e-Presensi Admin
        </span>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setDrawerOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#EFF7F6] text-[#0F5E56]'
                  : 'text-[#566B68] hover:bg-[#F3F6F5] hover:text-[#142422]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[#EAEFEE] space-y-2 shrink-0">
        <button
          type="button"
          onClick={onBackToKiosk}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#142422] bg-[#EEF3F2] hover:bg-[#DFE8E6] rounded-lg transition-colors whitespace-nowrap"
        >
          <Camera className="w-3.5 h-3.5 shrink-0" />
          <span>Buka Terminal Kiosk</span>
        </button>

        <div className="px-3 py-2 flex items-center gap-2.5">
          {userProfile.photoURL ? (
            <img
              src={userProfile.photoURL}
              alt={userProfile.displayName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-[#EAF3F1] text-[#0F5E56] flex items-center justify-center text-xs font-bold shrink-0">
              {userProfile.displayName.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#142422] truncate">{userProfile.displayName}</p>
            <p className="text-[11px] text-[#566B68] truncate">{ROLE_LABELS[userProfile.role]}</p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Keluar"
            title="Keluar"
            className="p-1.5 text-[#566B68] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F7F6]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 bg-white border-r border-[#DDE4E2] fixed inset-y-0 left-0 z-30">
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0D211F]/50"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] bg-white h-full border-r border-[#DDE4E2] z-10">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Tutup menu"
              className="absolute top-4 right-3 p-1.5 text-[#566B68] hover:text-[#142422]"
            >
              <X className="w-5 h-5" />
            </button>
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-[#DDE4E2] px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka menu"
              className="lg:hidden p-2 -ml-2 text-[#142422] hover:bg-[#EEF3F2] rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm truncate">
              <span className="text-[#566B68]">{school.schoolName || 'e-Presensi'}</span>
              <span aria-hidden="true" className="mx-2 text-[#C6D3D0]">/</span>
              <span className="font-semibold text-[#142422]">{currentLabel}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToKiosk}
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6] whitespace-nowrap shrink-0"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Kiosk Presensi</span>
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1280px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
