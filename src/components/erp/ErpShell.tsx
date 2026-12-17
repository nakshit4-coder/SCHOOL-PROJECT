import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Bus,
  CalendarClock,
  CheckCheck,
  CreditCard,
  FileBadge2,
  Globe,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Radio,
  Settings,
  Shield,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../lib/firebase';
import { ROLE_LABELS, type NotificationItem, type RoleKey } from '../../types/erp';
import { Modal } from '../ui/Primitives';
import { AccountingModule } from './AccountingModule';
import {
  ExamsModule,
  ParentPortalModule,
  StudentPortalModule,
  TeacherPortalModule,
  TimetableModule,
} from './AcademicsPortalsModule';
import { DashboardOverview } from './DashboardOverview';
import {
  AnalyticsChannelsModule,
  CertificatesModule,
  CmsSettingsModule,
  HrModule,
  SecurityRbacModule,
  TransportModule,
} from './OperationsModule';
import { RfidAttendanceModule } from './RfidAttendanceModule';
import { StudentsAdmissionsModule } from './StudentsAdmissionsModule';

export type ErpModuleId =
  | 'dashboard'
  | 'students'
  | 'admissions'
  | 'accounting'
  | 'rfid'
  | 'teacher_portal'
  | 'parent_portal'
  | 'student_portal'
  | 'exams'
  | 'timetable'
  | 'hr'
  | 'transport'
  | 'certificates'
  | 'cms_settings'
  | 'security'
  | 'analytics';

interface NavItem {
  id: ErpModuleId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: RoleKey[];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Management Overview', icon: LayoutDashboard, roles: ['super_admin', 'school_admin', 'principal'] },
  { id: 'parent_portal', label: 'Parent Portal', icon: Users, roles: ['parent', 'super_admin'] },
  { id: 'student_portal', label: 'Student Portal', icon: GraduationCap, roles: ['student', 'super_admin'] },
  { id: 'teacher_portal', label: 'Teacher Portal', icon: BookOpen, roles: ['teacher', 'super_admin', 'school_admin', 'principal'] },
  { id: 'students', label: 'Students Directory', icon: Users, roles: ['super_admin', 'school_admin', 'principal'] },
  { id: 'admissions', label: 'Admissions & Enquiries', icon: UserCheck, roles: ['super_admin', 'school_admin', 'principal'] },
  { id: 'accounting', label: 'Accounting & Fees', icon: CreditCard, roles: ['super_admin', 'school_admin', 'accountant', 'principal'] },
  { id: 'rfid', label: 'RFID & Attendance', icon: Radio, roles: ['super_admin', 'school_admin', 'principal', 'teacher'] },
  { id: 'exams', label: 'Exams & Report Cards', icon: FileBadge2, roles: ['super_admin', 'school_admin', 'principal', 'teacher'] },
  { id: 'timetable', label: 'Timetable & Solver', icon: CalendarClock, roles: ['super_admin', 'school_admin', 'principal', 'teacher'] },
  { id: 'hr', label: 'HR & Employee Portal', icon: UserCheck, roles: ['super_admin', 'school_admin', 'principal', 'employee', 'teacher', 'accountant'] },
  { id: 'transport', label: 'Transport & Fleet', icon: Bus, roles: ['super_admin', 'school_admin', 'principal', 'accountant'] },
  { id: 'certificates', label: 'Documents & Certificates', icon: FileBadge2, roles: ['super_admin', 'school_admin', 'principal'] },
  { id: 'analytics', label: 'Analytics & Channels', icon: BarChart3, roles: ['super_admin', 'school_admin', 'principal', 'accountant'] },
  { id: 'cms_settings', label: 'Website CMS & Settings', icon: Settings, roles: ['super_admin', 'school_admin'] },
  { id: 'security', label: 'Users, Roles & Audit', icon: Shield, roles: ['super_admin', 'school_admin', 'principal'] },
];

function getDefaultModuleForRole(role: RoleKey): ErpModuleId {
  switch (role) {
    case 'accountant':
      return 'accounting';
    case 'teacher':
      return 'teacher_portal';
    case 'parent':
      return 'parent_portal';
    case 'student':
      return 'student_portal';
    case 'employee':
      return 'hr';
    default:
      return 'dashboard';
  }
}

export function ErpShell({ onVisitPublicSite }: { onVisitPublicSite: () => void }) {
  const { user, school, darkMode, toggleDarkMode, logout, refreshProfile, pushToast } = useAuth();
  const role = user!.roleKey;

  const allowedNav = useMemo(
    () => NAV_ITEMS.filter((item) => item.roles.includes(role)),
    [role]
  );

  const [activeModule, setActiveModule] = useState<ErpModuleId>(() => getDefaultModuleForRole(role));
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Notifications state
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Profile & Change Password Modal
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileForm, setProfileForm] = useState({
    fullName: user?.fullName || '',
    phone: user?.phone || '',
    mfaEnabled: Boolean(user?.mfaEnabled),
  });
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });

  const loadNotifications = useCallback(async () => {
    try {
      const res = await authFetch('/api/notifications');
      if (!res.ok) return;
      const json = await res.json();
      setNotifications(json.notifications || []);
      setUnreadCount(json.unreadCount || 0);
    } catch {
      // ignore transient poll failure
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    if (!allowedNav.some((n) => n.id === activeModule)) {
      setActiveModule(getDefaultModuleForRole(role));
    }
  }, [allowedNav, activeModule, role]);

  const markNotifRead = async (id: number) => {
    await authFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    loadNotifications();
  };

  const markAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    loadNotifications();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(profileForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      await refreshProfile();
      pushToast('success', 'Profile preferences updated.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Profile update failed.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(pwForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setPwForm({ currentPassword: '', newPassword: '' });
      pushToast('success', json.message);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Password change failed.');
    }
  };

  const activeNavMeta = allowedNav.find((n) => n.id === activeModule) || allowedNav[0];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-[#0f2347] text-white transition-transform duration-200 lg:static lg:translate-x-0 no-print ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#c6922c] text-[#0f2347]">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <div className="font-display text-sm font-bold text-white">Royal ERP</div>
              <div className="text-[11px] text-slate-300">{ROLE_LABELS[role]}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded p-1 text-slate-300 hover:bg-white/10 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {allowedNav.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveModule(item.id);
                  setSidebarOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition ${
                  active
                    ? 'bg-[#c6922c] font-semibold text-[#0f2347]'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3 space-y-1.5">
          <button
            type="button"
            onClick={onVisitPublicSite}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-200 hover:bg-white/10"
          >
            <Globe className="h-4 w-4" />
            Public School Website
          </button>
          <button
            type="button"
            onClick={() => logout()}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-red-200 hover:bg-red-500/20"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 sm:px-6 no-print">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 lg:hidden dark:border-slate-700 dark:text-slate-300"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {school?.name || 'Royal International School'} · {ROLE_LABELS[role]}
              </div>
              <h1 className="font-display text-sm font-bold text-[#0f2347] dark:text-white sm:text-base">
                {activeNavMeta?.label || 'Workspace'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((p) => !p)}
                aria-label="Notifications"
                className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#c6922c] px-1 text-[10px] font-bold text-[#0f2347]">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                    <span className="text-xs font-semibold">Notifications ({unreadCount} unread)</span>
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                    >
                      <CheckCheck className="h-3 w-3" />
                      Mark all read
                    </button>
                  </div>
                  <div className="mt-2 max-h-72 space-y-2 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-500">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => !n.isRead && markNotifRead(n.id)}
                          className={`cursor-pointer rounded-lg p-2.5 text-xs ${
                            n.isRead
                              ? 'bg-slate-50 text-slate-600 dark:bg-slate-800/40 dark:text-slate-400'
                              : 'border border-amber-200 bg-amber-50/70 text-slate-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-slate-100'
                          }`}
                        >
                          <div className="font-semibold">{n.title}</div>
                          <div className="mt-0.5 text-[11px]">{n.message}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Toggle color theme"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                setProfileForm({
                  fullName: user?.fullName || '',
                  phone: user?.phone || '',
                  mfaEnabled: Boolean(user?.mfaEnabled),
                });
                setProfileOpen(true);
              }}
              className="hidden items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 sm:flex"
            >
              <span>{user?.fullName}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {activeModule === 'dashboard' && <DashboardOverview onNavigate={setActiveModule} />}
          {activeModule === 'students' && <StudentsAdmissionsModule initialTab="students" />}
          {activeModule === 'admissions' && <StudentsAdmissionsModule initialTab="admissions" />}
          {activeModule === 'accounting' && <AccountingModule />}
          {activeModule === 'rfid' && <RfidAttendanceModule />}
          {activeModule === 'teacher_portal' && <TeacherPortalModule />}
          {activeModule === 'parent_portal' && <ParentPortalModule />}
          {activeModule === 'student_portal' && <StudentPortalModule />}
          {activeModule === 'exams' && <ExamsModule />}
          {activeModule === 'timetable' && <TimetableModule />}
          {activeModule === 'hr' && <HrModule />}
          {activeModule === 'transport' && <TransportModule />}
          {activeModule === 'certificates' && <CertificatesModule />}
          {activeModule === 'cms_settings' && <CmsSettingsModule />}
          {activeModule === 'security' && <SecurityRbacModule />}
          {activeModule === 'analytics' && <AnalyticsChannelsModule />}
        </main>
      </div>

      {/* Account Profile & Password Modal */}
      <Modal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        title="Account Profile & Security"
        subtitle={`${user?.email} · ${ROLE_LABELS[role]}`}
      >
        <div className="space-y-6">
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <h4 className="text-xs font-semibold text-slate-500 uppercase">Profile Details</h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium">Full Name</label>
                <input
                  required
                  value={profileForm.fullName}
                  onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Phone</label>
                <input
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <label className="flex items-start gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={profileForm.mfaEnabled}
                onChange={(e) => setProfileForm({ ...profileForm, mfaEnabled: e.target.checked })}
                className="mt-0.5"
              />
              <span>
                Account 2FA Preference Flag{' '}
                <span className="font-normal text-slate-500">
                  (Preference stored only — email/password login currently uses single-factor authentication; TOTP verification not enforced yet)
                </span>
              </span>
            </label>
            <button
              type="submit"
              className="rounded-lg bg-[#0f2347] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1a3668]"
            >
              Save Profile
            </button>
          </form>

          <form onSubmit={handleChangePassword} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h4 className="text-xs font-semibold text-slate-500 uppercase">Change Password</h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium">Current Password</label>
                <input
                  type="password"
                  value={pwForm.currentPassword}
                  onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">New Password (min 8 chars)</label>
                <input
                  required
                  minLength={8}
                  type="password"
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <button
              type="submit"
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Update Password
            </button>
          </form>
        </div>
      </Modal>
    </div>
  );
}
