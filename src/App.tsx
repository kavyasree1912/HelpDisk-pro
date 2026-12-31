import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Building2,
  CreditCard,
  FileText,
  FolderKanban,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Ticket,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { AdminConsole, type AdminTab } from './components/AdminConsole';
import { AgentWorkspace } from './components/AgentWorkspace';
import { AuthScreen } from './components/AuthScreen';
import { BillingView } from './components/BillingView';
import { CustomerPortal } from './components/CustomerPortal';
import { LandingPage } from './components/LandingPage';
import { NotificationsPopover } from './components/NotificationsPopover';
import { NotificationsView } from './components/NotificationsView';
import { ProfileView } from './components/ProfileView';
import { RoleDashboardOverview } from './components/RoleDashboards';
import { Avatar } from './components/ui';
import { api, setAuthToken } from './lib/api';
import type { AppNotification, CompanySettings, UserPublic } from './types';

type ActiveRoute =
  | 'dashboard'
  | 'new_ticket'
  | 'tickets'
  | 'billing'
  | 'assigned'
  | 'unassigned'
  | 'admin_dashboard'
  | 'admin_agents'
  | 'admin_categories'
  | 'admin_reports'
  | 'admin_settings'
  | 'notifications'
  | 'profile';

export default function App() {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [unauthView, setUnauthView] = useState<'landing' | 'auth'>('landing');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authPrefillEmail, setAuthPrefillEmail] = useState<string | undefined>(undefined);
  const [route, setRoute] = useState<ActiveRoute>('dashboard');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [companySettings, setCompanySettings] = useState<CompanySettings>({
    companyName: 'From Tech',
    productName: 'From Tech HelpDesk Pro',
    supportEmail: 'support@fromtech.com',
    upiId: 'fromtech.support@upi',
    showDemoAccounts: true,
    updatedAt: '',
  });
  const notifContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .getPublicSettings()
      .then((res) => setCompanySettings(res.settings))
      .catch(() => {});
  }, []);

  useEffect(() => {
    document.title = `${companySettings.companyName} — HelpDesk Pro Support Portal`;
  }, [companySettings.companyName]);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await api.notifications();
      setNotifications(res.notifications);
    } catch {
      // Ignore background notification polling failures
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      return;
    }
    loadNotifications();
    const timer = setInterval(loadNotifications, 20000);
    return () => clearInterval(timer);
  }, [user, loadNotifications]);

  useEffect(() => {
    if (!notifOpen) return;
    const handler = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [notifOpen]);

  const handleAuthenticated = (token: string, authedUser: UserPublic) => {
    setAuthToken(token);
    setUser(authedUser);
    setSelectedTicketId(null);
    setSidebarOpen(false);
    setRoute(authedUser.role === 'admin' ? 'admin_dashboard' : 'dashboard');
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Continue local logout
    }
    setAuthToken(null);
    setUser(null);
    setSelectedTicketId(null);
    setNotifOpen(false);
    setSidebarOpen(false);
    setRoute('dashboard');
    setUnauthView('landing');
    setAuthPrefillEmail(undefined);
  };

  const navigate = (next: ActiveRoute) => {
    setRoute(next);
    setSidebarOpen(false);
    if (next !== 'tickets' && next !== 'assigned' && next !== 'unassigned') {
      setSelectedTicketId(null);
    }
  };

  const handleMarkNotifRead = async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    await api.markNotificationRead(id).catch(() => {});
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    await api.markAllNotificationsRead().catch(() => {});
  };

  const handleOpenTicket = (ticketId: string) => {
    setSelectedTicketId(ticketId);
    setRoute('tickets');
    setSidebarOpen(false);
  };

  if (!user) {
    if (unauthView === 'landing') {
      return (
        <LandingPage
          settings={companySettings}
          onOpenAuth={(mode, prefillEmail) => {
            setAuthMode(mode);
            setAuthPrefillEmail(prefillEmail);
            setUnauthView('auth');
          }}
        />
      );
    }
    return (
      <AuthScreen
        key={`${authMode}-${authPrefillEmail || ''}`}
        initialMode={authMode}
        initialEmail={authPrefillEmail}
        settings={companySettings}
        onAuthenticated={handleAuthenticated}
        onBackToHome={() => {
          setUnauthView('landing');
          setAuthPrefillEmail(undefined);
        }}
      />
    );
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const navItems: Array<{
    id: ActiveRoute;
    label: string;
    icon: typeof LayoutDashboard;
  }> =
    user.role === 'admin'
      ? [
          { id: 'admin_dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'tickets', label: 'All Tickets', icon: Inbox },
          { id: 'admin_agents', label: 'Agents', icon: Users },
          { id: 'admin_categories', label: 'Categories', icon: FolderKanban },
          { id: 'admin_reports', label: 'Reports', icon: FileText },
          { id: 'admin_settings', label: 'Company', icon: Building2 },
          { id: 'notifications', label: 'Notifications', icon: Bell },
          { id: 'profile', label: 'Profile', icon: UserCog },
        ]
      : user.role === 'agent'
        ? [
            { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'tickets', label: 'Ticket Inbox', icon: Inbox },
            { id: 'assigned', label: 'My Assigned', icon: UserCheck },
            { id: 'notifications', label: 'Notifications', icon: Bell },
            { id: 'profile', label: 'Profile', icon: UserCog },
          ]
        : [
            { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'new_ticket', label: 'Create Ticket', icon: PlusCircle },
            { id: 'tickets', label: 'My Tickets', icon: Ticket },
            { id: 'billing', label: 'Billing & Credits', icon: CreditCard },
            { id: 'notifications', label: 'Notifications', icon: Bell },
            { id: 'profile', label: 'Profile', icon: UserCog },
          ];

  const adminTab: AdminTab =
    route === 'admin_agents'
      ? 'team'
      : route === 'admin_categories'
        ? 'categories'
        : route === 'admin_reports'
          ? 'reports'
          : route === 'admin_settings'
            ? 'settings'
            : 'dashboard';

  const activeTitle =
    navItems.find((item) => item.id === route)?.label ||
    (route === 'unassigned' ? 'Unassigned Queue' : companySettings.productName);

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Deep Navy Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-60 bg-slate-950 text-slate-200 flex flex-col overflow-hidden transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <img
          src="/src/assets/images/bg_abstract_navy_data_1798360607756.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
        />
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/90 via-slate-950/88 to-slate-950/95"
          aria-hidden="true"
        />
        <div className="relative z-10 h-14 px-5 flex items-center justify-between border-b border-slate-800/80 shrink-0">
          <button
            type="button"
            onClick={() => navigate(user.role === 'admin' ? 'admin_dashboard' : 'dashboard')}
            className="flex items-center gap-2.5 text-white font-semibold tracking-tight whitespace-nowrap cursor-pointer"
          >
            <BarChart3 className="h-5 w-5 text-sky-400 shrink-0" />
            <span className="flex flex-col leading-none text-left">
              <span className="text-sm font-semibold tracking-tight text-white truncate max-w-[140px]">
                {companySettings.companyName}
              </span>
              <span className="text-[10px] font-mono uppercase tracking-wider text-sky-300 mt-0.5">
                HelpDesk Pro
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="relative z-10 flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              route === item.id || (item.id === 'tickets' && route === 'unassigned');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-left">{item.label}</span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-blue-500 text-white text-[10px] font-mono font-medium flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="relative z-10 p-3 border-t border-slate-800/80 shrink-0 space-y-2">
          <button
            type="button"
            onClick={() => navigate('profile')}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-slate-800/80 transition-colors text-left cursor-pointer"
          >
            <Avatar name={user.name} src={user.avatarUrl} size="sm" />
            <div className="min-w-0 leading-tight">
              <p className="text-xs font-semibold text-white truncate">{user.name}</p>
              <p className="text-[11px] text-slate-400 capitalize truncate">{user.role}</p>
            </div>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/80 rounded-md transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 sticky top-0 z-30 bg-white border-b border-slate-200 px-2.5 sm:px-3 lg:px-4 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold text-slate-900 truncate">{activeTitle}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="relative" ref={notifContainerRef}>
              <button
                type="button"
                onClick={() => {
                  const next = !notifOpen;
                  setNotifOpen(next);
                  if (next) loadNotifications();
                }}
                aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
                className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-blue-700 text-white text-[10px] font-mono font-medium flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <NotificationsPopover
                  notifications={notifications}
                  onClose={() => setNotifOpen(false)}
                  onMarkRead={handleMarkNotifRead}
                  onMarkAllRead={handleMarkAllRead}
                  onOpenTicket={handleOpenTicket}
                />
              )}
            </div>
          </div>
        </header>

        <main className="relative flex-1 min-h-0 overflow-hidden bg-slate-100">
          <img
            src={
              route === 'new_ticket' || route === 'billing'
                ? '/src/assets/images/bg_customer_support_create_1798372110287.jpg'
                : route === 'tickets' && user.role === 'customer'
                  ? '/src/assets/images/bg_tickets_queue_archive_1798372109766.jpg'
                  : route === 'dashboard' && user.role === 'customer'
                    ? '/src/assets/images/bg_customer_support_create_1798372110287.jpg'
                    : route === 'dashboard' && user.role === 'agent'
                      ? '/src/assets/images/bg_tickets_queue_archive_1798372109766.jpg'
                      : route === 'admin_dashboard' || route === 'admin_reports'
                        ? '/src/assets/images/hero_ticketing_operations_1798360277526.jpg'
                        : route === 'admin_agents' || route === 'admin_categories'
                          ? '/src/assets/images/omnichannel_team_collab_1798360275492.jpg'
                          : route === 'profile'
                            ? '/src/assets/images/bg_security_datacenter_1798360608366.jpg'
                            : route === 'notifications'
                              ? '/src/assets/images/login_studio_backdrop_1798215949583.jpg'
                              : '/src/assets/images/bg_light_office_minimal_1798360608276.jpg'
            }
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
          />
          <div
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-50/50 via-slate-50/58 to-slate-50/72 backdrop-blur-[1px]"
            aria-hidden="true"
          />
          <div className="relative z-10 min-h-full">
          {route === 'profile' ? (
            <ProfileView user={user} onUserUpdated={setUser} />
          ) : route === 'notifications' ? (
            <NotificationsView
              notifications={notifications}
              onMarkRead={handleMarkNotifRead}
              onMarkAllRead={handleMarkAllRead}
              onOpenTicket={handleOpenTicket}
            />
          ) : user.role === 'customer' ? (
            route === 'billing' ? (
              <BillingView
                user={user}
                settings={companySettings}
                onBillingUpdated={loadNotifications}
                onGoCreateTicket={() => navigate('new_ticket')}
              />
            ) : route === 'dashboard' ? (
              <RoleDashboardOverview
                user={user}
                onOpenTicket={handleOpenTicket}
                onNavigate={(target) => {
                  if (target === 'new_ticket') navigate('new_ticket');
                  else if (target === 'billing') navigate('billing');
                  else navigate('tickets');
                }}
              />
            ) : (
              <CustomerPortal
                user={user}
                initialView={route === 'new_ticket' ? 'new' : 'list'}
                selectedTicketId={selectedTicketId}
                onSelectTicket={setSelectedTicketId}
                onTicketsChanged={loadNotifications}
                onOpenBilling={() => navigate('billing')}
              />
            )
          ) : user.role === 'admin' &&
            (route === 'admin_dashboard' ||
              route === 'admin_agents' ||
              route === 'admin_categories' ||
              route === 'admin_reports' ||
              route === 'admin_settings') ? (
            <AdminConsole
              currentUser={user}
              activeTab={adminTab}
              settings={companySettings}
              onSettingsUpdated={setCompanySettings}
              onTabChange={(t) => {
                const map: Record<AdminTab, ActiveRoute> = {
                  dashboard: 'admin_dashboard',
                  team: 'admin_agents',
                  categories: 'admin_categories',
                  reports: 'admin_reports',
                  settings: 'admin_settings',
                };
                setRoute(map[t]);
              }}
            />
          ) : route === 'dashboard' ? (
            <RoleDashboardOverview
              user={user}
              onOpenTicket={handleOpenTicket}
              onNavigate={(target) => {
                if (target === 'assigned') navigate('assigned');
                else if (target === 'unassigned') navigate('unassigned');
                else navigate('tickets');
              }}
            />
          ) : (
            <AgentWorkspace
              user={user}
              defaultAgentFilter={
                route === 'assigned' ? 'me' : route === 'unassigned' ? 'unassigned' : ''
              }
              selectedTicketId={selectedTicketId}
              onSelectTicket={setSelectedTicketId}
              onTicketsChanged={loadNotifications}
            />
          )}
          </div>
        </main>
      </div>
    </div>
  );
}
