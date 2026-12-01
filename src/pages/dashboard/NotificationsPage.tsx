import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { formatDate } from '../../lib/format.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { EmptyState, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

export function NotificationsPage() {
  const { refreshMe } = useAuth();
  const { pushToast } = useToast();
  const [notifications, setNotifications] = useState<Array<Record<string, unknown>>>([]);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ notifications: Array<Record<string, unknown>> }>(
        '/api/notifications'
      );
      setNotifications(res.notifications || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const markRead = async (id: string) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
    await loadNotifications();
    await refreshMe();
  };

  const markAllRead = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    pushToast({ tone: 'success', title: 'All notifications marked as read' });
    await loadNotifications();
    await refreshMe();
  };

  const visible = onlyUnread
    ? notifications.filter((n) => Number(n.is_read) === 0)
    : notifications;

  return (
    <DashboardLayout
      title="Notifications & Reminders"
      breadcrumb="Activity Alerts"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyUnread((v) => !v)}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              onlyUnread
                ? 'border-[#EA580C] bg-orange-50 text-[#EA580C]'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {onlyUnread ? 'Showing Unread' : 'Unread Only'}
          </button>
          <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1726] px-3 py-2 text-xs font-semibold text-white hover:bg-[#162C46] transition-colors whitespace-nowrap shrink-0"
          >
            <CheckCheck className="h-4 w-4" />
            <span>Mark All Read</span>
          </button>
        </div>
      }
    >
      {loading ? (
        <SkeletonRows count={3} heightClass="h-24" />
      ) : visible.length === 0 ? (
        <EmptyState
          title={onlyUnread ? 'All caught up' : 'No notifications yet'}
          description="Operational updates for bookings, agreements, UPI verifications, and payment deadlines appear here."
        />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {visible.map((n) => {
            const isRead = Number(n.is_read) === 1;
            return (
              <div
                key={String(n.id)}
                className={`p-4 sm:p-5 flex flex-wrap items-start justify-between gap-4 transition-colors ${
                  isRead ? 'bg-white' : 'bg-orange-50/40'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`rounded-lg p-2 shrink-0 ${
                      isRead ? 'bg-slate-100 text-slate-400' : 'bg-orange-100 text-[#EA580C]'
                    }`}
                  >
                    <Bell className="h-4 w-4" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#10243A]">
                        {String(n.title)}
                      </span>
                      {!isRead && (
                        <span className="rounded bg-[#EA580C] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          NEW
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600">{String(n.message)}</p>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {formatDate(String(n.created_at))} · {String(n.event_type)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-xs shrink-0">
                  <Link
                    to={String(n.link_path || '/dashboard')}
                    className="font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
                  >
                    Open →
                  </Link>
                  {!isRead && (
                    <button
                      type="button"
                      onClick={() => markRead(String(n.id))}
                      className="text-slate-600 hover:text-[#10243A] font-medium whitespace-nowrap"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </DashboardLayout>
  );
}
