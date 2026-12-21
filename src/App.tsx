import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, friendlyErrorMessage, googleProvider } from './lib/firebase';
import {
  AttendanceRecord,
  DEFAULT_SCHEDULES,
  DEFAULT_WA_TEMPLATES,
  Employee,
  Holiday,
  LicenseSettings,
  LocationsSettings,
  SchedulesSettings,
  SchoolSettings,
  SignatorySettings,
  UserProfile,
  WaGatewayStatus,
  WaTemplatesSettings,
} from './lib/types';
import { todayIso } from './lib/attendanceUtils';
import {
  ensureUserProfile,
  fetchWaGatewayStatus,
  getLicenseSettings,
  getLocationsSettings,
  getSchedulesSettings,
  getSchoolSettings,
  getSignatorySettings,
  getWaTemplates,
  listAttendanceByRange,
  listEmployees,
  listHolidays,
} from './lib/dataService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastBanner, ToastMessage } from './components/Toast';
import { KioskView } from './components/KioskView';
import { AdminLayout, AdminTab } from './components/AdminLayout';
import { OverviewPanel } from './components/admin/OverviewPanel';
import { WhatsAppDashboardPanel } from './components/admin/WhatsAppDashboardPanel';
import { EmployeesPanel } from './components/admin/EmployeesPanel';
import { SchedulesPanel } from './components/admin/SchedulesPanel';
import { DailyReportPanel } from './components/admin/DailyReportPanel';
import { MonthlyReportPanel } from './components/admin/MonthlyReportPanel';
import { TukinPanel } from './components/admin/TukinPanel';
import { LocationsPanel } from './components/admin/LocationsPanel';
import { IdentityPanel } from './components/admin/IdentityPanel';
import { UsersPanel } from './components/admin/UsersPanel';
import { LicensesPanel } from './components/admin/LicensesPanel';
import { BackupPanel } from './components/admin/BackupPanel';

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [view, setView] = useState<'kiosk' | 'admin'>('kiosk');
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Public & shared settings
  const [school, setSchool] = useState<SchoolSettings>({ schoolName: 'SMP Negeri 2 Krui', logoDataUrl: '' });
  const [licenseSettings, setLicenseSettings] = useState<LicenseSettings>({
    enforceLicense: false,
    activeCode: '',
    activeName: '',
    activeStart: '',
    activeEnd: '',
  });
  const [signatory, setSignatory] = useState<SignatorySettings>({ place: '', date: '', name: '', nip: '' });
  const [locations, setLocations] = useState<LocationsSettings>({ items: [] });
  const [schedules, setSchedules] = useState<SchedulesSettings>(DEFAULT_SCHEDULES);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [waTemplates, setWaTemplates] = useState<WaTemplatesSettings>(DEFAULT_WA_TEMPLATES);
  const [waStatus, setWaStatus] = useState<WaGatewayStatus>({
    configured: false,
    provider: 'wa_me',
    modeLabel: 'WhatsApp Web Langsung (wa.me)',
  });

  // Staff operational data
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [todayAttendance, setTodayAttendance] = useState<AttendanceRecord[]>([]);

  const notify = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      const id = Date.now();
      setToast({ id, text, tone });
      if (tone !== 'error') {
        setTimeout(() => {
          setToast((curr) => (curr?.id === id ? null : curr));
        }, 5000);
      }
    },
    []
  );

  // Load non-PII public branding & WA server mode on boot
  useEffect(() => {
    getSchoolSettings().then(setSchool).catch(() => {});
    getLicenseSettings().then(setLicenseSettings).catch(() => {});
    fetchWaGatewayStatus().then(setWaStatus).catch(() => {});
  }, []);

  // Auth listener & profile hydration
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUserProfile(null);
        setEmployees([]);
        setTodayAttendance([]);
        setView('kiosk');
        setAuthReady(true);
        return;
      }
      try {
        const profile = await ensureUserProfile();
        setUserProfile(profile);
      } catch (err) {
        notify(friendlyErrorMessage(err), 'error');
        setUserProfile(null);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [notify]);

  const isStaff = Boolean(
    userProfile &&
      userProfile.active &&
      ['superadmin', 'admin', 'operator', 'viewer'].includes(userProfile.role)
  );
  const isAdmin = Boolean(
    userProfile && userProfile.active && ['superadmin', 'admin'].includes(userProfile.role)
  );
  const isSuperAdmin = Boolean(
    userProfile && userProfile.active && userProfile.role === 'superadmin'
  );
  const canOperate = Boolean(
    userProfile &&
      userProfile.active &&
      ['superadmin', 'admin', 'operator'].includes(userProfile.role)
  );

  const loadStaffData = useCallback(async () => {
    if (!isStaff) return;
    const today = todayIso();
    const results = await Promise.allSettled([
      listEmployees(),
      listAttendanceByRange(today, today),
      getSignatorySettings(),
      getLocationsSettings(),
      getSchedulesSettings(),
      listHolidays(),
      getWaTemplates(),
      getSchoolSettings(),
      getLicenseSettings(),
      fetchWaGatewayStatus(),
    ]);

    if (results[0].status === 'fulfilled') setEmployees(results[0].value);
    if (results[1].status === 'fulfilled') setTodayAttendance(results[1].value);
    if (results[2].status === 'fulfilled') setSignatory(results[2].value);
    if (results[3].status === 'fulfilled') setLocations(results[3].value);
    if (results[4].status === 'fulfilled') setSchedules(results[4].value);
    if (results[5].status === 'fulfilled') setHolidays(results[5].value);
    if (results[6].status === 'fulfilled') setWaTemplates(results[6].value);
    if (results[7].status === 'fulfilled') setSchool(results[7].value);
    if (results[8].status === 'fulfilled') setLicenseSettings(results[8].value);
    if (results[9].status === 'fulfilled') setWaStatus(results[9].value);
  }, [isStaff]);

  useEffect(() => {
    if (isStaff) {
      loadStaffData();
    }
  }, [isStaff, loadStaffData]);

  const handleGoogleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      notify('Berhasil masuk dengan akun Google.', 'success');
    } catch (err) {
      notify(friendlyErrorMessage(err), 'error');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setView('kiosk');
    notify('Anda telah keluar dari akun.', 'info');
  };

  const handleOpenAdmin = () => {
    if (!userProfile) {
      handleGoogleLogin();
      return;
    }
    if (!userProfile.active) {
      notify('Akun Anda sedang dinonaktifkan oleh Super Admin.', 'error');
      return;
    }
    if (userProfile.role === 'pending') {
      setView('admin');
      return;
    }
    setView('admin');
    loadStaffData();
  };

  // Pending / Inactive screen inside Admin route
  if (view === 'admin' && userProfile && !isStaff) {
    return (
      <>
        <div className="min-h-screen flex items-center justify-center bg-[#F5F7F6] p-6">
          <div className="max-w-md w-full bg-white border border-[#DDE4E2] rounded-2xl p-8 space-y-5 text-center">
            <h1 className="text-xl font-bold text-[#142422]">
              {!userProfile.active ? 'Akun Dinonaktifkan' : 'Menunggu Persetujuan Admin'}
            </h1>
            <p className="text-sm text-[#566B68] leading-relaxed">
              {!userProfile.active
                ? `Akun ${userProfile.email} saat ini tidak aktif. Hubungi Super Admin untuk mengaktifkan kembali.`
                : `Akun Google Anda (${userProfile.email}) sudah terdaftar dengan status Menunggu Persetujuan. Minta Super Admin untuk memberikan peran Operator, Admin, atau Pemantau.`}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setView('kiosk')}
                className="px-4 py-2 text-sm font-medium bg-[#EEF3F2] text-[#142422] rounded-lg hover:bg-[#DFE8E6]"
              >
                Kembali ke Kiosk
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="px-4 py-2 text-sm font-medium bg-[#0F5E56] text-white rounded-lg hover:bg-[#0B4A44]"
              >
                Keluar Akun
              </button>
            </div>
          </div>
        </div>
        <ToastBanner toast={toast} onClose={() => setToast(null)} />
      </>
    );
  }

  return (
    <>
      {view === 'kiosk' || !userProfile ? (
        <KioskView
          school={school}
          userProfile={userProfile}
          authReady={authReady}
          locations={locations}
          schedules={schedules}
          holidays={holidays}
          waTemplates={waTemplates}
          waStatus={waStatus}
          licenseSettings={licenseSettings}
          onGoogleLogin={handleGoogleLogin}
          onOpenAdmin={handleOpenAdmin}
          onNotify={notify}
          onRefresh={async () => {
            await loadStaffData();
            getSchoolSettings().then(setSchool).catch(() => {});
            notify('Data disegarkan.', 'info');
          }}
        />
      ) : (
        <AdminLayout
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          userProfile={userProfile}
          school={school}
          onBackToKiosk={() => setView('kiosk')}
          onSignOut={handleSignOut}
        >
          {activeTab === 'overview' && (
            <OverviewPanel
              employees={employees}
              todayAttendance={todayAttendance}
              onNavigate={(tab) => setActiveTab(tab as AdminTab)}
            />
          )}
          {activeTab === 'whatsapp' && (
            <WhatsAppDashboardPanel
              employees={employees}
              school={school}
              userProfile={userProfile}
              templates={waTemplates}
              gatewayStatus={waStatus}
              onTemplatesChange={setWaTemplates}
              onNotify={notify}
            />
          )}
          {activeTab === 'pegawai' && (
            <EmployeesPanel
              employees={employees}
              canEdit={isAdmin}
              school={school}
              signatory={signatory}
              onEmployeesChange={setEmployees}
              onNotify={notify}
            />
          )}
          {activeTab === 'harian' && (
            <DailyReportPanel
              employees={employees}
              canEdit={canOperate}
              canDelete={isAdmin}
              school={school}
              signatory={signatory}
              onNotify={notify}
            />
          )}
          {activeTab === 'bulanan' && (
            <MonthlyReportPanel
              employees={employees}
              holidays={holidays}
              schedules={schedules}
              school={school}
              signatory={signatory}
              onNotify={notify}
            />
          )}
          {activeTab === 'jadwal' && (
            <SchedulesPanel
              schedules={schedules}
              holidays={holidays}
              canEdit={isAdmin}
              school={school}
              signatory={signatory}
              onSchedulesChange={setSchedules}
              onHolidaysChange={setHolidays}
              onNotify={notify}
            />
          )}
          {activeTab === 'lokasi' && (
            <LocationsPanel
              locations={locations}
              canEdit={isAdmin}
              onLocationsChange={setLocations}
              onNotify={notify}
            />
          )}
          {activeTab === 'tukin' && (
            <TukinPanel
              employees={employees}
              canEdit={isAdmin}
              school={school}
              signatory={signatory}
              onNotify={notify}
            />
          )}
          {activeTab === 'identitas' && isAdmin && (
            <IdentityPanel
              school={school}
              signatory={signatory}
              canEdit={isAdmin}
              onSchoolChange={setSchool}
              onSignatoryChange={setSignatory}
              onNotify={notify}
            />
          )}
          {activeTab === 'pengguna' && isAdmin && (
            <UsersPanel currentUser={userProfile} onNotify={notify} />
          )}
          {activeTab === 'backup' && isAdmin && (
            <BackupPanel onRestored={loadStaffData} onNotify={notify} />
          )}
          {activeTab === 'lisensi' && isSuperAdmin && (
            <LicensesPanel
              licenseSettings={licenseSettings}
              onSettingsChange={setLicenseSettings}
              onNotify={notify}
            />
          )}
        </AdminLayout>
      )}
      <ToastBanner toast={toast} onClose={() => setToast(null)} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
