import { Bell, CheckCheck } from 'lucide-react';
import type { AppNotification } from '../types';
import { EmptyState, formatRelativeTime } from './ui';

export function NotificationsView({
  notifications,
  onMarkRead,
  onMarkAllRead,
  onOpenTicket,
}: {
  notifications: AppNotification[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenTicket: (ticketId: string) => void;
}) {
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="w-full px-2 sm:px-3 lg:px-4 py-4 space-y-5">
      <div className="relative overflow-hidden rounded-xl bg-slate-950 text-white banner-premium animate-fade-up">
        <img
          src="/src/assets/images/login_studio_backdrop_1798215949583.jpg"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-50 img-kenburns"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/75 to-blue-950/60"
          aria-hidden="true"
        />
        <div className="relative z-10 px-6 py-6 sm:px-8 sm:py-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-widest text-sky-300">
              Activity Feed
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Notifications
            </h1>
            <p className="mt-1 text-sm text-slate-200">
              {unreadCount > 0
                ? `You have ${unreadCount} unread update${unreadCount === 1 ? '' : 's'}.`
                : 'All caught up with your ticket updates.'}
            </p>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer"
            >
              <CheckCheck className="h-4 w-4" />
              Mark all as read
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {notifications.length === 0 ? (
          <EmptyState
            title="No notifications yet"
            description="When a ticket is created, assigned, replied to, or changes status, updates will appear here."
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`px-6 py-4 flex items-start justify-between gap-4 transition-colors ${
                  n.isRead ? 'bg-white hover:bg-slate-50' : 'bg-blue-50/40 hover:bg-blue-50/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!n.isRead) onMarkRead(n.id);
                    if (n.ticketId) onOpenTicket(n.ticketId);
                  }}
                  className="flex-1 text-left flex items-start gap-3 min-w-0 cursor-pointer"
                >
                  <div className="mt-0.5 shrink-0">
                    <Bell
                      className={`h-4 w-4 ${n.isRead ? 'text-slate-400' : 'text-blue-700'}`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <p
                        className={`text-sm ${
                          n.isRead ? 'font-medium text-slate-800' : 'font-semibold text-slate-900'
                        }`}
                      >
                        {n.title}
                      </p>
                      {n.ticketNumber && (
                        <span className="text-[11px] font-mono text-slate-500">
                          {n.ticketNumber}
                        </span>
                      )}
                      {!n.isRead && (
                        <span className="inline-block h-2 w-2 rounded-full bg-blue-700" />
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">{n.message}</p>
                    <p className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums">
                      {formatRelativeTime(n.createdAt)}
                    </p>
                  </div>
                </button>

                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => onMarkRead(n.id)}
                    className="text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Mark read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
