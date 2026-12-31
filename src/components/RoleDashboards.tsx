import { useEffect, useState } from 'react';
import { ArrowRight, CreditCard, Plus } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { BillingStatus, DashboardSummary, TicketSummary, UserPublic } from '../types';
import {
  EmptyState,
  ErrorBanner,
  formatRelativeTime,
  PriorityText,
  StatusText,
} from './ui';

export function RoleDashboardOverview({
  user,
  onOpenTicket,
  onNavigate,
}: {
  user: UserPublic;
  onOpenTicket: (id: string) => void;
  onNavigate: (target: 'new_ticket' | 'tickets' | 'assigned' | 'unassigned' | 'billing') => void;
}) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [recentTickets, setRecentTickets] = useState<TicketSummary[]>([]);
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      api.dashboardSummary(),
      api.listTickets({ sort: 'updated_desc', page: 1, pageSize: 6 }),
    ])
      .then(([sumRes, tktRes]) => {
        if (!active) return;
        setSummary(sumRes.summary);
        setRecentTickets(tktRes.tickets);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Unable to load dashboard summary.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    if (user.role === 'customer') {
      api
        .billingStatus()
        .then((res) => {
          if (active) setBilling(res.billing);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [user.id, user.role]);

  const isCustomer = user.role === 'customer';

  return (
    <div className="w-full px-2 sm:px-3 lg:px-4 py-4 space-y-5">
      <div className="relative overflow-hidden rounded-xl bg-slate-950 text-white banner-premium animate-fade-up">
        <img
          src={
            isCustomer
              ? '/src/assets/images/bg_customer_support_create_1798372110287.jpg'
              : '/src/assets/images/bg_tickets_queue_archive_1798372109766.jpg'
          }
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-55 img-kenburns"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/75 to-blue-950/60"
          aria-hidden="true"
        />
        <div className="relative z-10 px-6 py-7 sm:px-8 sm:py-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-widest text-sky-300">
              {isCustomer ? 'Customer Support Portal' : 'Agent Operations Dashboard'}
            </p>
            <h1 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Welcome back, {user.name.split(' ')[0]}
            </h1>
            <p className="mt-1.5 text-sm text-slate-200 max-w-xl">
              {isCustomer
                ? 'Overview of your support requests, active conversations, and recent updates.'
                : 'Live summary of your assigned tickets, unassigned queue, and active statuses.'}
            </p>
          </div>

          {isCustomer ? (
            <button
              type="button"
              onClick={() => onNavigate('new_ticket')}
              className="btn-premium inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
            >
              <Plus className="h-4 w-4" />
              Create new ticket
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('tickets')}
              className="btn-premium inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
            >
              Open ticket inbox
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {loading || !summary ? (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
      ) : isCustomer ? (
        <div className="space-y-4 animate-fade-up-delay-1">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 stagger-grid">
            <StatCard label="Total tickets" value={summary.totalTickets} />
            <StatCard label="Open" value={summary.openTickets} accent="text-blue-700" />
            <StatCard
              label="In progress"
              value={summary.inProgressTickets + summary.waitingTickets}
              accent="text-amber-700"
            />
            <StatCard label="Resolved" value={summary.resolvedTickets} accent="text-emerald-700" />
          </div>
          {billing && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 rounded-xl bg-white/95 backdrop-blur-sm border border-slate-200 shadow-sm card-lift">
              <div className="flex items-center gap-3">
                <CreditCard
                  className={`h-5 w-5 shrink-0 ${
                    billing.freeTicketAvailable
                      ? 'text-emerald-600'
                      : billing.paidCredits > 0
                        ? 'text-blue-700'
                        : 'text-amber-600'
                  }`}
                />
                <div className="text-sm">
                  <p className="font-semibold text-slate-900">
                    {billing.freeTicketAvailable
                      ? 'Your 1st ticket is free'
                      : billing.paidCredits > 0
                        ? `${billing.paidCredits} paid ticket credit${billing.paidCredits === 1 ? '' : 's'} available`
                        : 'Free ticket used — credits needed for next ticket'}
                  </p>
                  <p className="text-xs text-slate-500">
                    Every account includes 1 free ticket; additional tickets use prepaid credit packs.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('billing')}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-950 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                {billing.totalAvailableToSubmit > 0 ? 'View billing' : 'Buy ticket credits'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 stagger-grid">
          <StatCard
            label="Assigned to me"
            value={summary.assignedTickets ?? 0}
            accent="text-blue-700"
            onClick={() => onNavigate('assigned')}
          />
          <StatCard
            label="Unassigned"
            value={summary.unassignedTickets ?? 0}
            accent="text-violet-700"
            onClick={() => onNavigate('unassigned')}
          />
          <StatCard label="Open" value={summary.openTickets} />
          <StatCard label="In progress" value={summary.inProgressTickets} accent="text-amber-700" />
          <StatCard label="Waiting" value={summary.waitingTickets} />
          <StatCard label="Resolved" value={summary.resolvedTickets} accent="text-emerald-700" />
        </div>
      )}

      {/* Recent tickets */}
      <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl overflow-hidden animate-fade-up-delay-2">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Recent ticket activity</h2>
          <button
            type="button"
            onClick={() => onNavigate('tickets')}
            className="text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
          >
            View all
          </button>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3].map((i) => (
              <div key={i} className="px-6 py-4 animate-pulse h-14 bg-slate-50/40" />
            ))}
          </div>
        ) : recentTickets.length === 0 ? (
          <EmptyState
            title="No tickets yet"
            description={
              isCustomer
                ? 'Create your first support ticket to get help from our team.'
                : 'Your inbox is currently clear.'
            }
            actionLabel={isCustomer ? 'Create new ticket' : undefined}
            onAction={isCustomer ? () => onNavigate('new_ticket') : undefined}
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {recentTickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onOpenTicket(t.id)}
                className="w-full text-left px-6 py-4 hover:bg-slate-50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                    <span className="font-mono font-medium text-slate-700">{t.ticketNumber}</span>
                    <span aria-hidden="true">·</span>
                    <StatusText status={t.status} />
                    <span aria-hidden="true">·</span>
                    <PriorityText priority={t.priority} />
                    <span aria-hidden="true">·</span>
                    <span>{t.categoryName}</span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900 truncate">{t.subject}</p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                  {formatRelativeTime(t.updatedAt)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  accent = 'text-slate-900',
  onClick,
}: {
  label: string;
  value: number;
  accent?: string;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${accent}`}>{value}</p>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="text-left bg-white/95 backdrop-blur-sm border border-slate-200 hover:border-blue-300 rounded-xl p-5 card-lift transition-colors cursor-pointer"
      >
        {inner}
      </button>
    );
  }
  return <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-5 card-lift">{inner}</div>;
}
