import { CheckCheck, X } from 'lucide-react';
import type { AppNotification } from '../types';
import { formatRelativeTime } from './ui';

export function NotificationsPopover({
  notifications,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onOpenTicket,
}: {
  notifications: AppNotification[];
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenTicket: (ticketId: string) => void;
}) {
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div
      role="dialog"
      aria-label="Notifications"
      className="absolute right-0 top-12 w-80 sm:w-96 bg-white border border-slate-200 rounded-lg shadow-lg z-40 overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-900">Notifications</h3>
          {unreadCount > 0 && (
            <span className="text-xs font-mono tabular-nums text-blue-700">
              {unreadCount} unread
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="max-h-96 overflow-y-auto desk-scroll divide-y divide-slate-100">
        {notifications.length === 0 ? (
          <div className="py-10 px-6 text-center text-sm text-slate-500">
            No notifications yet. Replies and status updates appear here.
          </div>
        ) : (
          notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (!n.isRead) onMarkRead(n.id);
                if (n.ticketId) {
                  onOpenTicket(n.ticketId);
                  onClose();
                }
              }}
              className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                n.isRead ? 'bg-white hover:bg-slate-50' : 'bg-blue-50/40 hover:bg-blue-50/70'
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <p
                  className={`text-sm truncate ${
                    n.isRead ? 'font-medium text-slate-700' : 'font-semibold text-slate-900'
                  }`}
                >
                  {n.title}
                </p>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                  {formatRelativeTime(n.createdAt)}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed line-clamp-2">
                {n.message}
              </p>
              {!n.isRead && (
                <p className="mt-1 text-[11px] font-medium text-blue-700">Unread</p>
              )}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
