import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Building2, CheckCircle2, Circle, Download, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AdminReports, Category, CompanySettings, UserPublic, UserRole } from '../types';
import { Avatar, ErrorBanner } from './ui';

export type AdminTab = 'dashboard' | 'team' | 'categories' | 'reports' | 'settings';

const PRIORITY_COLORS: Record<string, string> = {
  urgent: '#dc2626',
  high: '#ea580c',
  medium: '#2563eb',
  low: '#64748b',
};

const STATUS_COLORS: Record<string, string> = {
  open: '#1d4ed8',
  in_progress: '#d97706',
  waiting_for_customer: '#7c3aed',
  resolved: '#16a34a',
};

export function AdminConsole({
  currentUser,
  activeTab,
  onTabChange,
  settings,
  onSettingsUpdated,
}: {
  currentUser: UserPublic;
  activeTab?: AdminTab;
  onTabChange?: (tab: AdminTab) => void;
  settings?: CompanySettings | null;
  onSettingsUpdated?: (next: CompanySettings) => void;
}) {
  const [internalTab, setInternalTab] = useState<AdminTab>(activeTab || 'dashboard');
  const tab = activeTab ?? internalTab;
  const setTab = (next: AdminTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const [reports, setReports] = useState<AdminReports | null>(null);
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Reports date range filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Add user form state
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('agent');
  const [savingUser, setSavingUser] = useState(false);

  // Edit user name state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editingUserName, setEditingUserName] = useState('');

  // Category form state
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [savingCat, setSavingCat] = useState(false);

  // Company settings form state
  const [companyName, setCompanyName] = useState(settings?.companyName || 'From Tech');
  const [productName, setProductName] = useState(settings?.productName || 'From Tech HelpDesk Pro');
  const [supportEmail, setSupportEmail] = useState(settings?.supportEmail || 'support@fromtech.com');
  const [upiId, setUpiId] = useState(settings?.upiId || 'fromtech.support@upi');
  const [showDemoAccounts, setShowDemoAccounts] = useState(settings?.showDemoAccounts ?? true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setCompanyName(settings.companyName);
    setProductName(settings.productName);
    setSupportEmail(settings.supportEmail);
    setUpiId(settings.upiId);
    setShowDemoAccounts(settings.showDemoAccounts);
  }, [settings]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSettingsSuccess(null);
    setSavingSettings(true);
    try {
      const res = await api.adminUpdateSettings({
        companyName,
        productName,
        supportEmail,
        upiId,
        showDemoAccounts,
      });
      onSettingsUpdated?.(res.settings);
      setSettingsSuccess('Company settings saved and applied across the portal.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save company settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const loadAll = useCallback(async (range?: { from?: string; to?: string }) => {
    setLoading(true);
    setError(null);
    try {
      const [repRes, usrRes, catRes] = await Promise.all([
        api.adminReports(range),
        api.adminUsers(),
        api.categories(),
      ]);
      setReports(repRes.report);
      setUsers(usrRes.users);
      setCategories(catRes.categories);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load admin console data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleApplyDateFilter = () => {
    loadAll({ from: fromDate || undefined, to: toDate || undefined });
  };

  const handleExportCsv = () => {
    if (!reports) return;
    const lines = [
      ['Metric', 'Value'].join(','),
      ['Total Tickets', reports.summary.totalTickets].join(','),
      ['Open Tickets', reports.summary.openTickets].join(','),
      ['In Progress Tickets', reports.summary.inProgressTickets].join(','),
      ['Waiting Tickets', reports.summary.waitingTickets].join(','),
      ['Resolved Tickets', reports.summary.resolvedTickets].join(','),
      ['Pending Tickets', reports.summary.pendingTickets].join(','),
      ['Avg First Response (hours)', reports.summary.avgFirstResponseHours ?? 'N/A'].join(','),
      ['Total Customers', reports.summary.totalCustomers].join(','),
      ['Active Agents', reports.summary.totalAgents].join(','),
      [''].join(','),
      ['Category', 'Total', 'Open'].join(','),
      ...reports.ticketsByCategory.map((c) => [`"${c.name.replace(/"/g, '""')}"`, c.count, c.openCount].join(',')),
      [''].join(','),
      ['Agent', 'Open', 'In Progress/Waiting', 'Resolved', 'Total Assigned'].join(','),
      ...reports.agentWorkload.map((w) =>
        [`"${w.name.replace(/"/g, '""')}"`, w.openCount, w.inProgressCount, w.resolvedCount, w.totalAssigned].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `helpdesk-pro-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newUserName.trim().length < 2 || !newUserEmail.includes('@') || newUserPassword.length < 8) {
      setError('Enter a valid name, email, and password (8+ characters).');
      return;
    }
    setSavingUser(true);
    try {
      await api.adminCreateUser({
        name: newUserName.trim(),
        email: newUserEmail.trim(),
        password: newUserPassword,
        role: newUserRole,
      });
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setNewUserRole('agent');
      setShowAddUser(false);
      await loadAll({ from: fromDate || undefined, to: toDate || undefined });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create user.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleToggleActive = async (u: UserPublic) => {
    setError(null);
    try {
      await api.adminUpdateUser(u.id, { isActive: !u.isActive });
      await loadAll({ from: fromDate || undefined, to: toDate || undefined });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update account status.');
    }
  };

  const handleChangeRole = async (u: UserPublic, role: UserRole) => {
    setError(null);
    try {
      await api.adminUpdateUser(u.id, { role });
      await loadAll({ from: fromDate || undefined, to: toDate || undefined });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update role.');
    }
  };

  const handleSaveUserName = async (u: UserPublic) => {
    const trimmed = editingUserName.trim();
    if (trimmed.length < 2) {
      setError('Display name must be at least 2 characters.');
      return;
    }
    setError(null);
    try {
      await api.adminUpdateUser(u.id, { name: trimmed });
      setEditingUserId(null);
      setEditingUserName('');
      await loadAll({ from: fromDate || undefined, to: toDate || undefined });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update user name.');
    }
  };

  const handleSaveCategory = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (catName.trim().length < 2) {
      setError('Category name must be at least 2 characters.');
      return;
    }
    setSavingCat(true);
    try {
      if (editingCat) {
        await api.adminUpdateCategory(editingCat.id, {
          name: catName.trim(),
          description: catDesc.trim(),
        });
      } else {
        await api.adminCreateCategory({
          name: catName.trim(),
          description: catDesc.trim(),
        });
      }
      setCatName('');
      setCatDesc('');
      setEditingCat(null);
      await loadAll({ from: fromDate || undefined, to: toDate || undefined });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save category.');
    } finally {
      setSavingCat(false);
    }
  };

  const handleDeleteCategory = async (cat: Category) => {
    setError(null);
    try {
      await api.adminDeleteCategory(cat.id);
      setConfirmDeleteCatId(null);
      await loadAll({ from: fromDate || undefined, to: toDate || undefined });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete category.');
    }
  };

  return (
    <div className="w-full px-2 sm:px-3 lg:px-4 py-4 space-y-5">
      <div className="relative overflow-hidden rounded-xl bg-slate-950 text-white banner-premium animate-fade-up">
        <img
          src={
            tab === 'team' || tab === 'categories'
              ? '/src/assets/images/omnichannel_team_collab_1798360275492.jpg'
              : '/src/assets/images/hero_ticketing_operations_1798360277526.jpg'
          }
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-50 img-kenburns"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-slate-950/92 via-slate-950/78 to-blue-950/65"
          aria-hidden="true"
        />
        <div className="relative z-10 px-6 py-6 sm:px-8 sm:py-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-widest text-sky-300">
              Admin Operations
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {tab === 'dashboard'
                ? 'Admin dashboard'
                : tab === 'team'
                  ? 'Agent & team management'
                  : tab === 'categories'
                    ? 'Category management'
                    : tab === 'settings'
                      ? 'Company settings'
                      : 'Support reports'}
            </h1>
            <p className="mt-1 text-sm text-slate-200">
              {tab === 'dashboard'
                ? 'Live metrics, trends, and workload across all support operations.'
                : tab === 'team'
                  ? 'Add support agents, assign roles, and monitor account status.'
                  : tab === 'categories'
                    ? 'Organize queues used by customers, agents, and AI triage.'
                    : tab === 'settings'
                      ? 'Configure branding, support email, UPI ID, and launch readiness.'
                      : 'Filter operational metrics by date range and export CSV reports.'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-white/10 backdrop-blur-sm border border-white/15 rounded-md overflow-x-auto">
            {(
              [
                { id: 'dashboard', label: 'Dashboard' },
                { id: 'team', label: 'Agents' },
                { id: 'categories', label: 'Categories' },
                { id: 'reports', label: 'Reports' },
                { id: 'settings', label: 'Company' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  tab === t.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-200 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
      ) : tab === 'dashboard' && reports ? (
        <div className="space-y-6">
          {/* 8 KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 stagger-grid">
            <KpiCard label="Total tickets" value={String(reports.summary.totalTickets)} sub={`${reports.summary.unassignedTickets} unassigned`} />
            <KpiCard label="Open tickets" value={String(reports.summary.openTickets)} accent="text-blue-700" sub={`${reports.summary.inProgressTickets} in progress`} />
            <KpiCard label="Waiting reply" value={String(reports.summary.waitingTickets)} accent="text-violet-700" sub={`${reports.summary.pendingTickets} pending total`} />
            <KpiCard label="Resolved" value={String(reports.summary.resolvedTickets)} accent="text-emerald-700" sub={`${reports.summary.resolutionRatePercent}% resolution rate`} />
            <KpiCard
              label="Avg first response"
              value={reports.summary.avgFirstResponseHours !== null ? `${reports.summary.avgFirstResponseHours}h` : '—'}
              sub="Across replied tickets"
            />
            <KpiCard label="Total customers" value={String(reports.summary.totalCustomers)} sub="Registered accounts" />
            <KpiCard label="Active agents" value={String(reports.summary.totalAgents)} sub="Support specialists" />
            <KpiCard
              label="AI helpful rating"
              value={`${reports.summary.aiHelpfulCount} / ${reports.summary.aiHelpfulCount + reports.summary.aiNotHelpfulCount}`}
              accent="text-violet-700"
              sub={`${reports.summary.aiFallbackCount} fallback triages`}
            />
          </div>

          {/* Primary Charts Row */}
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-sm font-semibold text-slate-900">Tickets by category</h2>
              <p className="mt-0.5 text-xs text-slate-500">Distribution across support categories</p>
              <div className="mt-5 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reports.ticketsByCategory} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: '#334155' }} />
                    <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '12px' }} />
                    <Bar dataKey="count" name="Tickets" fill="#1e3a8a" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-sm font-semibold text-slate-900">14-day ticket trends</h2>
              <p className="mt-0.5 text-xs text-slate-500">Tickets created compared with resolved</p>
              <div className="mt-5 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reports.dailyVolume} margin={{ top: 4, right: 8, left: -18, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '12px' }} />
                    <Bar dataKey="created" name="Created" fill="#0f172a" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="resolved" name="Resolved" fill="#16a34a" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Priority, Status & Agent Performance Charts */}
          <div className="grid md:grid-cols-3 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-sm font-semibold text-slate-900">Tickets by priority</h2>
              <div className="mt-4 h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reports.ticketsByPriority} margin={{ top: 4, right: 8, left: -20, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '12px' }} />
                    <Bar dataKey="count" name="Tickets" radius={[4, 4, 0, 0]}>
                      {reports.ticketsByPriority.map((entry) => (
                        <Cell key={entry.priority} fill={PRIORITY_COLORS[entry.priority] || '#2563eb'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-sm font-semibold text-slate-900">Tickets by status</h2>
              <div className="mt-4 h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reports.ticketsByStatus} margin={{ top: 4, right: 8, left: -20, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '12px' }} />
                    <Bar dataKey="count" name="Tickets" radius={[4, 4, 0, 0]}>
                      {reports.ticketsByStatus.map((entry) => (
                        <Cell key={entry.status} fill={STATUS_COLORS[entry.status] || '#1d4ed8'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-sm font-semibold text-slate-900">Agent performance</h2>
              <div className="mt-4 h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reports.agentWorkload} margin={{ top: 4, right: 8, left: -20, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="name" tickFormatter={(v: string) => v.split(' ')[0]} tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '12px' }} />
                    <Bar dataKey="resolvedCount" name="Resolved" fill="#16a34a" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="openCount" name="Open" fill="#2563eb" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Agent Workload Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Agent workload</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-3 px-6 font-medium">Agent</th>
                    <th className="py-3 px-4 font-medium text-right">Open</th>
                    <th className="py-3 px-4 font-medium text-right">Active / Waiting</th>
                    <th className="py-3 px-4 font-medium text-right">Resolved</th>
                    <th className="py-3 px-6 font-medium text-right">Total assigned</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reports.agentWorkload.map((w) => (
                    <tr key={w.agentId} className="hover:bg-slate-50">
                      <td className="py-3 px-6">
                        <p className="font-medium text-slate-900">{w.name}</p>
                        <p className="text-xs font-mono text-slate-500">{w.email}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">{w.openCount}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">{w.inProgressCount}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{w.resolvedCount}</td>
                      <td className="py-3 px-6 text-right font-mono tabular-nums font-medium text-slate-900">{w.totalAssigned}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'reports' && reports ? (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">From date</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">To date</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyDateFilter}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
              >
                Apply filter
              </button>
              {(fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setFromDate('');
                    setToDate('');
                    loadAll();
                  }}
                  className="px-3 py-2 text-sm text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <KpiCard label="Total tickets" value={String(reports.summary.totalTickets)} />
            <KpiCard label="Resolved tickets" value={String(reports.summary.resolvedTickets)} accent="text-emerald-700" />
            <KpiCard label="Pending tickets" value={String(reports.summary.pendingTickets)} accent="text-amber-700" />
            <KpiCard
              label="Avg first response"
              value={reports.summary.avgFirstResponseHours !== null ? `${reports.summary.avgFirstResponseHours}h` : '—'}
            />
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-sm font-semibold text-slate-900">Breakdown by category</h2>
              </div>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">Category</th>
                    <th className="py-2.5 px-4 font-medium text-right">Open</th>
                    <th className="py-2.5 px-6 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reports.ticketsByCategory.map((c) => (
                    <tr key={c.name}>
                      <td className="py-2.5 px-6 text-slate-900">{c.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">{c.openCount}</td>
                      <td className="py-2.5 px-6 text-right font-mono tabular-nums font-medium text-slate-900">{c.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-sm font-semibold text-slate-900">Breakdown by agent</h2>
              </div>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">Agent</th>
                    <th className="py-2.5 px-4 font-medium text-right">Resolved</th>
                    <th className="py-2.5 px-6 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reports.agentWorkload.map((w) => (
                    <tr key={w.agentId}>
                      <td className="py-2.5 px-6 text-slate-900">{w.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">{w.resolvedCount}</td>
                      <td className="py-2.5 px-6 text-right font-mono tabular-nums font-medium text-slate-900">{w.totalAssigned}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'team' ? (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600">
              {users.length} accounts across admins, agents, and customers
            </p>
            <button
              type="button"
              onClick={() => setShowAddUser((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap"
            >
              {showAddUser ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {showAddUser ? 'Close form' : 'Add team member'}
            </button>
          </div>

          {showAddUser && (
            <form
              onSubmit={handleCreateUser}
              className="bg-white border border-slate-200 rounded-xl p-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full name</label>
                <input
                  type="text"
                  required
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder="Samira Patel"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="samira@fromtech.com"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Temporary password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                  >
                    <option value="agent">Agent</option>
                    <option value="admin">Admin</option>
                    <option value="customer">Customer</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap cursor-pointer"
                >
                  {savingUser ? 'Saving...' : 'Create'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-3 px-6 font-medium">User</th>
                    <th className="py-3 px-4 font-medium">Role</th>
                    <th className="py-3 px-4 font-medium text-right">Active</th>
                    <th className="py-3 px-4 font-medium text-right">Resolved</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6">
                        <div className="flex items-center gap-3">
                          <Avatar name={u.name} src={u.avatarUrl} size="sm" />
                          <div className="min-w-0">
                            {editingUserId === u.id ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={editingUserName}
                                  onChange={(e) => setEditingUserName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveUserName(u);
                                    if (e.key === 'Escape') setEditingUserId(null);
                                  }}
                                  autoFocus
                                  className="px-2 py-0.5 text-sm border border-blue-600 rounded focus:outline-none w-40"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveUserName(u)}
                                  className="text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingUserId(null)}
                                  className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <p className="font-medium text-slate-900 flex items-center gap-1.5">
                                <span>{u.name}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUserId(u.id);
                                    setEditingUserName(u.name);
                                  }}
                                  aria-label={`Edit name for ${u.name}`}
                                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              </p>
                            )}
                            <p className="text-xs font-mono text-slate-500">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={u.role}
                          disabled={u.id === currentUser.id}
                          onChange={(e) => handleChangeRole(u, e.target.value as UserRole)}
                          className="px-2 py-1 text-xs bg-white border border-slate-200 rounded capitalize disabled:bg-slate-50 disabled:text-slate-500"
                        >
                          <option value="customer">Customer</option>
                          <option value="agent">Agent</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">{u.activeTickets ?? 0}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{u.resolvedTickets ?? 0}</td>
                      <td className="py-3 px-4 text-xs font-medium">
                        <span className={u.isActive ? 'text-emerald-700' : 'text-slate-400'}>
                          {u.isActive ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="py-3 px-6 text-right">
                        {u.id !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className={`text-xs font-medium cursor-pointer ${
                              u.isActive ? 'text-red-700 hover:text-red-900' : 'text-blue-700 hover:text-blue-900'
                            }`}
                          >
                            {u.isActive ? 'Deactivate' : 'Reactivate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'categories' ? (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveCategory}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {editingCat ? `Edit "${editingCat.name}"` : 'Add new category'}
              </h2>
              {editingCat && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCat(null);
                    setCatName('');
                    setCatDesc('');
                  }}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category name</label>
              <input
                type="text"
                required
                maxLength={60}
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="e.g. Security & Compliance"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <textarea
                rows={3}
                maxLength={240}
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Short guidance used by agents and AI triage..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={savingCat}
              className="w-full py-2 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
            >
              {savingCat ? 'Saving...' : editingCat ? 'Save changes' : 'Create category'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {categories.map((cat) => {
              const isDefault = cat.name.toLowerCase() === 'uncategorized';
              return (
                <div key={cat.id} className="px-5 py-4 flex items-start justify-between gap-4 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-semibold text-slate-900">{cat.name}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {cat.ticketCount ?? 0} tickets
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {cat.description || 'No description provided.'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCat(cat);
                        setCatName(cat.name);
                        setCatDesc(cat.description);
                      }}
                      aria-label={`Edit ${cat.name}`}
                      className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    {!isDefault &&
                      (confirmDeleteCatId === cat.id ? (
                        <div className="inline-flex items-center gap-1.5 text-xs">
                          <span className="text-red-700 font-medium">
                            {(cat.ticketCount ?? 0) > 0
                              ? `Move ${cat.ticketCount} to Uncategorized?`
                              : 'Delete?'}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteCategory(cat)}
                            className="px-2 py-0.5 font-medium text-white bg-red-700 hover:bg-red-800 rounded cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCatId(null)}
                            className="px-1.5 py-0.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCatId(cat.id)}
                          aria-label={`Delete ${cat.name}`}
                          title="Deleting reassigns tickets to Uncategorized"
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : tab === 'settings' ? (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-7 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-6 space-y-5 shadow-sm"
          >
            <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
              <Building2 className="h-5 w-5 text-blue-700" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">Company Branding</h2>
                <p className="text-xs text-slate-500">
                  Changes apply immediately across the landing page, login screen, sidebar, AI triage, and payment receipts.
                </p>
              </div>
            </div>

            {settingsSuccess && (
              <div className="flex items-center gap-2 px-4 py-3 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{settingsSuccess}</span>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="cs-company" className="block text-xs font-medium text-slate-700 mb-1">
                  Company name
                </label>
                <input
                  id="cs-company"
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="From Tech"
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cs-product" className="block text-xs font-medium text-slate-700 mb-1">
                  Portal title
                </label>
                <input
                  id="cs-product"
                  type="text"
                  required
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  placeholder="From Tech HelpDesk Pro"
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="cs-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Support contact email
                </label>
                <input
                  id="cs-email"
                  type="email"
                  required
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  placeholder="support@fromtech.com"
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cs-upi" className="block text-xs font-medium text-slate-700 mb-1">
                  Merchant UPI ID (sandbox preview)
                </label>
                <input
                  id="cs-upi"
                  type="text"
                  required
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="fromtech.support@upi"
                  className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showDemoAccounts}
                  onChange={(e) => setShowDemoAccounts(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span className="text-sm text-slate-800">
                  <span className="font-medium block">Show demo quick-fill accounts on login screen</span>
                  <span className="text-xs text-slate-500">
                    Keep enabled while testing. Turn this off once you add real staff accounts and go live with customers.
                  </span>
                </span>
              </label>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingSettings}
                className="btn-premium px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors cursor-pointer"
              >
                {savingSettings ? 'Saving...' : 'Save company settings'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-6 space-y-4 shadow-sm">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Go-Live Checklist</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Track what is ready for {companyName} and what to add next for production.
              </p>
            </div>

            <ul className="space-y-3 text-sm">
              {[
                { done: true, label: `${companyName} branding & receipts configured`, note: 'Live across landing, login, portal, and .txt receipts' },
                { done: true, label: 'Role-based portals & internal notes active', note: 'Customer, Agent, and Admin isolation enforced' },
                { done: true, label: 'Fast AI triage & reply drafting enabled', note: 'Human-reviewed drafts with private-note isolation' },
                { done: !showDemoAccounts, label: 'Hide demo quick-fill logins', note: 'Toggle off on the left once real agents are created' },
                { done: false, label: 'Connect live INR payment gateway', note: 'Swap sandbox checkout for Razorpay / Cashfree / PayU' },
                { done: false, label: 'Connect email alerts & password resets', note: 'Add Resend / SendGrid / Postmark for outbound mail' },
                { done: false, label: 'Move to hosted database & file storage', note: 'Upgrade local SQLite/uploads for multi-instance scale' },
              ].map((item) => (
                <li key={item.label} className="flex items-start gap-2.5">
                  {item.done ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="h-4 w-4 text-slate-300 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className={`text-xs font-medium ${item.done ? 'text-slate-900' : 'text-slate-700'}`}>
                      {item.label}
                    </p>
                    <p className="text-[11px] text-slate-500">{item.note}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  accent = 'text-slate-900',
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}) {
  return (
    <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-5 card-lift">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${accent}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}
