import React, { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { formatDate, formatInr, titleCase } from '../../lib/format.ts';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx';
import { EmptyState, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

export function AdminPanelPage() {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<'users' | 'restrictions' | 'tickets' | 'audit' | 'settings'>(
    'users'
  );
  const [overview, setOverview] = useState<{
    users: Array<Record<string, unknown>>;
    restrictions: Array<Record<string, unknown>>;
    auditLogs: Array<Record<string, unknown>>;
    settings: Array<Record<string, string>>;
  } | null>(null);
  const [tickets, setTickets] = useState<Array<Record<string, unknown>>>([]);
  const [search, setSearch] = useState('');
  const [overrideTarget, setOverrideTarget] = useState<string | null>(null);
  const [overrideAction, setOverrideAction] = useState<'override' | 'restrict'>('override');
  const [overrideReason, setOverrideReason] = useState('');
  const [graceDays, setGraceDays] = useState(3);
  const [reminderDays, setReminderDays] = useState(3);
  const [error, setError] = useState('');

  const [confirmUserAction, setConfirmUserAction] = useState<{
    userId: string;
    nextStatus: string;
    label: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAdminData = useCallback(async () => {
    try {
      const [ov, tk] = await Promise.all([
        apiRequest<NonNullable<typeof overview>>('/api/admin/overview'),
        apiRequest<{ tickets: Array<Record<string, unknown>> }>('/api/support-tickets'),
      ]);
      setOverview(ov);
      setTickets(tk.tickets || []);
      const g = ov.settings.find((s) => s.key === 'default_grace_period_days');
      const r = ov.settings.find((s) => s.key === 'reminder_days_before_due');
      if (g) setGraceDays(Number(g.value));
      if (r) setReminderDays(Number(r.value));
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const updateUser = async (
    id: string,
    payload: { verificationStatus?: string; status?: string; verificationNotes?: string }
  ) => {
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: payload,
      });
      pushToast({ tone: 'success', title: 'User record updated', description: res.message });
      setConfirmUserAction(null);
      await loadAdminData();
    } catch (err) {
      setError((err as Error).message);
      setConfirmUserAction(null);
    } finally {
      setBusy(false);
    }
  };

  const submitOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTarget) return;
    setError('');
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/admin/restrictions/${overrideTarget}/override`,
        {
          method: 'POST',
          body: { action: overrideAction, reason: overrideReason },
        }
      );
      pushToast({
        tone: 'info',
        title: 'Restriction state updated & audited',
        description: res.message,
      });
      setOverrideTarget(null);
      setOverrideReason('');
      await loadAdminData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const updateTicket = async (id: string, status: string, adminResponse: string) => {
    setError('');
    try {
      await apiRequest(`/api/support-tickets/${id}`, {
        method: 'PATCH',
        body: { status, adminResponse },
      });
      pushToast({ tone: 'success', title: 'Support ticket updated' });
      await loadAdminData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/settings', {
        method: 'PATCH',
        body: { defaultGracePeriodDays: graceDays, reminderDaysBeforeDue: reminderDays },
      });
      pushToast({ tone: 'success', title: 'Platform policies saved', description: res.message });
      await loadAdminData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredUsers = (overview?.users || []).filter((u) => {
    if (!q) return true;
    return (
      String(u.name).toLowerCase().includes(q) ||
      String(u.business_name).toLowerCase().includes(q) ||
      String(u.email).toLowerCase().includes(q)
    );
  });

  const filteredLogs = (overview?.auditLogs || []).filter((a) => {
    if (!q) return true;
    return (
      String(a.action).toLowerCase().includes(q) ||
      String(a.entity_type).toLowerCase().includes(q) ||
      String(a.actor_name || a.actor_id || '').toLowerCase().includes(q)
    );
  });

  return (
    <DashboardLayout
      title="Platform Administration, Restrictions & Audit Logs"
      breadcrumb="Governance Console"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 p-1 bg-white border border-slate-200 rounded-lg w-fit">
          {(
            [
              ['users', 'Users & KYC'],
              ['restrictions', 'Restrictions'],
              ['tickets', 'Support Tickets'],
              ['audit', 'Audit Logs'],
              ['settings', 'Grace Policy'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setTab(k);
                setSearch('');
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === k
                  ? 'bg-[#0B1726] text-white'
                  : 'text-slate-600 hover:text-[#10243A] hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {(tab === 'users' || tab === 'audit') && (
          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tab === 'users' ? 'Search user or business...' : 'Filter audit events...'}
              className="fb-input pl-9 bg-white text-xs"
            />
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {overrideTarget && (
        <form
          onSubmit={submitOverride}
          className="bg-white rounded-xl border-2 border-[#EA580C] p-5 space-y-3"
        >
          <h2 className="font-display text-base font-bold text-[#10243A]">
            Auditable Restriction Override ({overrideAction.toUpperCase()})
          </h2>
          <p className="text-xs text-slate-600">
            Every administrative restriction change requires a documented reason and creates an
            immutable audit log entry.
          </p>
          <input
            type="text"
            required
            minLength={8}
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            placeholder="Mandatory audit reason (min 8 characters)..."
            className="fb-input"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-[#0B1726] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162C46]"
            >
              Confirm &amp; Log Action
            </button>
            <button
              type="button"
              onClick={() => setOverrideTarget(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {!overview ? (
        <SkeletonRows count={3} heightClass="h-32" />
      ) : tab === 'users' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="p-3.5">User / Business</th>
                <th className="p-3.5">Role</th>
                <th className="p-3.5">Verification</th>
                <th className="p-3.5">Account</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.map((u) => (
                <tr key={String(u.id)} className="hover:bg-slate-50/70">
                  <td className="p-3.5">
                    <div className="font-semibold text-[#10243A]">{String(u.name)}</div>
                    <div className="text-slate-500">
                      {String(u.business_name)} · <span className="font-mono">{String(u.email)}</span>
                    </div>
                  </td>
                  <td className="p-3.5 font-medium">{titleCase(String(u.role))}</td>
                  <td className="p-3.5">
                    <StatusBadge status={String(u.verification_status)} />
                  </td>
                  <td className="p-3.5">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={String(u.status)} />
                      {Number(u.is_restricted) === 1 && (
                        <StatusBadge status="restricted" label="Restricted" />
                      )}
                    </div>
                  </td>
                  <td className="p-3.5 text-right space-x-2 whitespace-nowrap">
                    {u.verification_status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => updateUser(String(u.id), { verificationStatus: 'approved' })}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-[#16A34A] hover:bg-emerald-100"
                      >
                        Approve KYC
                      </button>
                    )}
                    {u.role !== 'admin' && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmUserAction({
                            userId: String(u.id),
                            nextStatus: u.status === 'active' ? 'suspended' : 'active',
                            label: `${
                              u.status === 'active' ? 'Suspend' : 'Activate'
                            } ${String(u.business_name)}`,
                          })
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {u.status === 'active' ? 'Suspend' : 'Activate'}
                      </button>
                    )}
                    {u.role === 'contractor' && (
                      <button
                        type="button"
                        onClick={() => {
                          setOverrideTarget(String(u.id));
                          setOverrideAction(
                            Number(u.is_restricted) === 1 ? 'override' : 'restrict'
                          );
                        }}
                        className="rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 font-semibold text-[#EA580C] hover:bg-orange-100"
                      >
                        {Number(u.is_restricted) === 1 ? 'Override Restriction' : 'Restrict'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === 'restrictions' ? (
        overview.restrictions.length === 0 ? (
          <EmptyState
            title="No contractor restriction records"
            description="Platform-wide overdue restriction events and overrides appear here."
          />
        ) : (
          <div className="space-y-3">
            {overview.restrictions.map((r) => (
              <div
                key={String(r.id)}
                className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-[#10243A]">
                      {String(r.contractor_business)} ({String(r.contractor_name)})
                    </span>
                    <StatusBadge status={String(r.status)} />
                  </div>
                  <div className="text-slate-700">{String(r.reason)}</div>
                  <div className="font-mono text-slate-500">
                    Activated: {formatDate(String(r.activated_at))}
                    {r.invoice_number
                      ? ` · Trigger Invoice: ${String(r.invoice_number)} (${formatInr(
                          Number(r.amount_paise)
                        )})`
                      : ''}
                    {r.override_reason ? ` · Admin Override: ${String(r.override_reason)}` : ''}
                  </div>
                </div>
                {r.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => {
                      setOverrideTarget(String(r.contractor_id));
                      setOverrideAction('override');
                    }}
                    className="rounded-lg bg-[#0B1726] px-3.5 py-2 font-semibold text-white hover:bg-[#162C46]"
                  >
                    Auditable Override
                  </button>
                )}
              </div>
            ))}
          </div>
        )
      ) : tab === 'tickets' ? (
        tickets.length === 0 ? (
          <EmptyState
            title="No support tickets logged"
            description="Support requests from fleet owners and contractors will appear here."
          />
        ) : (
          <div className="space-y-3">
            {tickets.map((t) => (
              <div
                key={String(t.id)}
                className="bg-white rounded-xl border border-slate-200 p-5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-[#10243A]">
                    {String(t.subject)} ({String(t.user_name || t.user_id)})
                  </span>
                  <StatusBadge status={String(t.status)} />
                </div>
                <p className="text-slate-600">{String(t.description)}</p>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateTicket(
                        String(t.id),
                        'resolved',
                        'Reviewed and resolved by FleetBridge Operations.'
                      )
                    }
                    className="rounded-lg bg-[#16A34A] px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    Mark Resolved
                  </button>
                  <button
                    type="button"
                    onClick={() => updateTicket(String(t.id), 'closed', 'Closed.')}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50"
                  >
                    Close
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : tab === 'audit' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="p-3">Timestamp</th>
                <th className="p-3">Actor</th>
                <th className="p-3">Action</th>
                <th className="p-3">Entity</th>
                <th className="p-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {filteredLogs.map((a) => (
                <tr key={String(a.id)} className="hover:bg-slate-50/70">
                  <td className="p-3 text-slate-500 whitespace-nowrap">
                    {String(a.created_at).slice(0, 19).replace('T', ' ')}
                  </td>
                  <td className="p-3 text-[#10243A]">
                    {String(a.actor_name || a.actor_id || 'System')} (
                    {String(a.actor_role || 'sys')})
                  </td>
                  <td className="p-3 font-semibold text-[#EA580C]">{String(a.action)}</td>
                  <td className="p-3">
                    {String(a.entity_type)}:{String(a.entity_id)}
                  </td>
                  <td className="p-3 text-slate-600 max-w-xs truncate">{String(a.details_json)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <form
          onSubmit={saveSettings}
          className="bg-white rounded-xl border border-slate-200 p-6 max-w-lg space-y-4"
        >
          <h2 className="font-display text-base font-bold text-[#10243A]">
            Rental Grace Period &amp; Reminder Policy
          </h2>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Default Contract Grace Period (Days)
            </label>
            <select
              value={graceDays}
              onChange={(e) => setGraceDays(Number(e.target.value))}
              className="fb-input bg-white"
            >
              <option value={1}>1 Day</option>
              <option value={3}>3 Days (Standard)</option>
              <option value={5}>5 Days</option>
              <option value={7}>7 Days</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Payment Reminder Lead Time (Days Before Due Date)
            </label>
            <input
              type="number"
              min={1}
              max={14}
              value={reminderDays}
              onChange={(e) => setReminderDays(Number(e.target.value))}
              className="fb-input font-mono"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors"
          >
            Save Platform Policies
          </button>
        </form>
      )}

      <ConfirmDialog
        open={Boolean(confirmUserAction)}
        title={confirmUserAction?.label || 'Confirm Account Status Change'}
        description="Account status changes are immediately enforced across active sessions and recorded in the platform audit log."
        confirmLabel="Confirm Status Change"
        tone={confirmUserAction?.nextStatus === 'suspended' ? 'danger' : 'primary'}
        loading={busy}
        onConfirm={() =>
          confirmUserAction
            ? updateUser(confirmUserAction.userId, { status: confirmUserAction.nextStatus })
            : undefined
        }
        onCancel={() => setConfirmUserAction(null)}
      />
    </DashboardLayout>
  );
}
