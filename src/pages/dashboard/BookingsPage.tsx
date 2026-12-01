import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Plus } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { formatDate, formatInr } from '../../lib/format.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx';
import { EmptyState, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

type FilterTab = 'all' | 'pending' | 'active' | 'completed';

const STAGES = ['Requested', 'Agreement', 'Confirmed', 'Active', 'Completed'];

function getStageIndex(status: string): number {
  if (['draft', 'requested', 'under_negotiation'].includes(status)) return 0;
  if (status === 'agreement_pending') return 1;
  if (status === 'confirmed') return 2;
  if (status === 'active') return 3;
  if (status === 'completed') return 4;
  return -1;
}

export function BookingsPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [bookings, setBookings] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [error, setError] = useState('');

  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'amber';
    run: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ bookings: Array<Record<string, unknown>> }>('/api/bookings');
      setBookings(res.bookings || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  const handleAction = async (
    bookingId: string,
    action: string,
    extra: Record<string, unknown> = {}
  ) => {
    setError('');
    try {
      const res = await apiRequest<{ message: string }>(`/api/bookings/${bookingId}/status`, {
        method: 'PATCH',
        body: { action, ...extra },
      });
      pushToast({ tone: 'success', title: 'Booking updated', description: res.message });
      await loadBookings();
    } catch (err) {
      setError((err as Error).message);
      pushToast({ tone: 'error', title: 'Action failed', description: (err as Error).message });
    }
  };

  const acknowledgeHandover = async (bookingId: string) => {
    setError('');
    try {
      const res = await apiRequest<{ message: string }>(`/api/bookings/${bookingId}/handover`, {
        method: 'POST',
        body: { photoRef: `handover_inspection_${Date.now()}.jpg` },
      });
      pushToast({ tone: 'success', title: 'Handover acknowledged', description: res.message });
      await loadBookings();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const acknowledgeReturn = async (bookingId: string, damageFound: boolean) => {
    setError('');
    try {
      const res = await apiRequest<{ message: string }>(`/api/bookings/${bookingId}/return`, {
        method: 'POST',
        body: {
          photoRef: `return_inspection_${Date.now()}.jpg`,
          damageFound,
          damageDescription: damageFound
            ? 'Body dent / tailgate wear noted on return inspection'
            : '',
          severity: 'minor',
          estimatedRepairInr: damageFound ? 4500 : 0,
        },
      });
      pushToast({
        tone: damageFound ? 'warning' : 'success',
        title: damageFound ? 'Damage report filed' : 'Clean return logged',
        description: res.message,
      });
      await loadBookings();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const filteredBookings = bookings.filter((b) => {
    const s = String(b.status);
    if (filter === 'pending') {
      return ['draft', 'requested', 'under_negotiation', 'agreement_pending'].includes(s);
    }
    if (filter === 'active') return ['confirmed', 'active'].includes(s);
    if (filter === 'completed') return ['completed', 'cancelled', 'rejected'].includes(s);
    return true;
  });

  const executeConfirm = async () => {
    if (!confirmState) return;
    setConfirmLoading(true);
    try {
      await confirmState.run();
    } finally {
      setConfirmLoading(false);
      setConfirmState(null);
    }
  };

  return (
    <DashboardLayout
      title="Rental Bookings & Handover"
      breadcrumb="Dispatch Pipeline"
      actions={
        user?.role === 'contractor' || user?.role === 'company_manager' ? (
          <Link
            to="/marketplace"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>New Booking Request</span>
          </Link>
        ) : undefined
      }
    >
      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-1 w-fit">
        {(
          [
            ['all', `All (${bookings.length})`],
            ['pending', 'Pending & Agreements'],
            ['active', 'Confirmed & Active'],
            ['completed', 'Completed / Closed'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              filter === k
                ? 'bg-[#0B1726] text-white'
                : 'text-slate-600 hover:text-[#10243A] hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {loading ? (
        <SkeletonRows count={3} heightClass="h-40" />
      ) : filteredBookings.length === 0 ? (
        <EmptyState
          title="No bookings match this filter"
          description="Bookings move through request, digital agreement acceptance, handover verification, and completion."
          action={
            user?.role === 'contractor' ? (
              <Link
                to="/marketplace"
                className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C]"
              >
                Browse Marketplace
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredBookings.map((b) => {
            const items = (b.items || []) as Array<Record<string, unknown>>;
            const status = String(b.status);
            const stageIdx = getStageIndex(status);
            const isOwner = user?.id === b.owner_id || user?.role === 'admin';
            const isContractor =
              user?.id === b.contractor_id ||
              (user?.role === 'company_manager' && Boolean(user.companyId) && b.company_id === user.companyId);

            return (
              <div
                key={String(b.id)}
                className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-[#10243A]">
                        {String(b.booking_code)}
                      </span>
                      <StatusBadge status={status} />
                    </div>
                    <div className="mt-1.5 text-xs text-slate-600">
                      Owner:{' '}
                      <span className="font-semibold text-[#10243A]">
                        {String(b.owner_business)}
                      </span>{' '}
                      · Contractor:{' '}
                      <span className="font-semibold text-[#10243A]">
                        {String(b.contractor_business)}
                      </span>
                      {b.project_name ? ` · Project: ${String(b.project_name)}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-base font-bold tabular-nums text-[#10243A]">
                      {formatInr(Number(b.total_estimated_paise))}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      {formatDate(String(b.start_date))} → {formatDate(String(b.end_date))}
                    </div>
                  </div>
                </div>

                {/* Lifecycle Stepper */}
                {stageIdx >= 0 && (
                  <div className="grid grid-cols-5 gap-1.5 pt-1">
                    {STAGES.map((label, idx) => {
                      const done = idx < stageIdx;
                      const current = idx === stageIdx;
                      return (
                        <div key={label} className="space-y-1">
                          <div
                            className={`h-1.5 rounded-full ${
                              done
                                ? 'bg-[#0F766E]'
                                : current
                                ? 'bg-[#EA580C]'
                                : 'bg-slate-200'
                            }`}
                          />
                          <div
                            className={`text-[10px] font-medium truncate flex items-center gap-1 ${
                              current
                                ? 'text-[#EA580C] font-semibold'
                                : done
                                ? 'text-[#0F766E]'
                                : 'text-slate-400'
                            }`}
                          >
                            {done && <Check className="h-2.5 w-2.5 shrink-0" />}
                            <span className="truncate">{label}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  {items.map((it) => (
                    <div
                      key={String(it.id)}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                    >
                      <div className="font-semibold text-[#10243A]">
                        {String(it.brand)} {String(it.model)}
                      </div>
                      <div className="font-mono text-slate-600 mt-0.5">
                        {String(it.registration_number)} · {String(it.location_city)}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
                  <div className="text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      Handover: Owner{' '}
                      <strong className="text-[#10243A]">
                        {Number(b.handover_acknowledged_owner) ? 'Ack' : 'Pending'}
                      </strong>{' '}
                      / Contractor{' '}
                      <strong className="text-[#10243A]">
                        {Number(b.handover_acknowledged_contractor) ? 'Ack' : 'Pending'}
                      </strong>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>
                      Return: Owner{' '}
                      <strong className="text-[#10243A]">
                        {Number(b.return_acknowledged_owner) ? 'Ack' : 'Pending'}
                      </strong>{' '}
                      / Contractor{' '}
                      <strong className="text-[#10243A]">
                        {Number(b.return_acknowledged_contractor) ? 'Ack' : 'Pending'}
                      </strong>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isOwner && ['requested', 'under_negotiation'].includes(status) && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAction(String(b.id), 'accept')}
                          className="rounded-lg bg-[#16A34A] px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                        >
                          Accept &amp; Generate Agreement
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleAction(String(b.id), 'negotiate', {
                              negotiationNotes: 'Counter-proposal issued by owner.',
                            })
                          }
                          className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          Negotiate
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({
                              title: 'Reject Booking Request?',
                              description: `Decline booking ${String(b.booking_code)} from ${String(
                                b.contractor_business
                              )}?`,
                              confirmLabel: 'Reject Booking',
                              tone: 'danger',
                              run: () => handleAction(String(b.id), 'reject'),
                            })
                          }
                          className="rounded-lg border border-red-200 px-3 py-1.5 font-medium text-[#DC2626] hover:bg-red-50 whitespace-nowrap"
                        >
                          Reject
                        </button>
                      </>
                    )}

                    {Boolean(b.agreement_id) && (
                      <Link
                        to="/dashboard/agreements"
                        className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold text-[#10243A] hover:bg-slate-100 whitespace-nowrap"
                      >
                        Agreement ({String(b.agreement_number)})
                      </Link>
                    )}

                    {isOwner && status === 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => handleAction(String(b.id), 'start_rental')}
                        className="rounded-lg bg-[#EA580C] px-3 py-1.5 font-semibold text-white hover:bg-[#C2410C] whitespace-nowrap"
                      >
                        Start Rental
                      </button>
                    )}

                    {['confirmed', 'active'].includes(status) && (
                      <button
                        type="button"
                        onClick={() => acknowledgeHandover(String(b.id))}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        Acknowledge Handover
                      </button>
                    )}

                    {status === 'active' && (
                      <>
                        <button
                          type="button"
                          onClick={() => acknowledgeReturn(String(b.id), false)}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          Log Clean Return
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({
                              title: 'Report Return Damage?',
                              description: `File a structured return damage inspection report on booking ${String(
                                b.booking_code
                              )}? This notifies the counterparty and logs an inspection entry.`,
                              confirmLabel: 'Log Damage Report',
                              tone: 'amber',
                              run: () => acknowledgeReturn(String(b.id), true),
                            })
                          }
                          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-medium text-[#D97706] hover:bg-amber-100 whitespace-nowrap"
                        >
                          Report Return Damage
                        </button>
                      </>
                    )}

                    {isOwner && status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleAction(String(b.id), 'complete_rental')}
                        className="rounded-lg bg-[#0B1726] px-3 py-1.5 font-semibold text-white hover:bg-[#162C46] whitespace-nowrap"
                      >
                        Complete Rental
                      </button>
                    )}

                    {isContractor &&
                      ['draft', 'requested', 'under_negotiation'].includes(status) && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({
                              title: 'Cancel Booking Request?',
                              description: `Cancel request ${String(
                                b.booking_code
                              )} and release the requested unit dates?`,
                              confirmLabel: 'Cancel Request',
                              tone: 'danger',
                              run: () => handleAction(String(b.id), 'cancel'),
                            })
                          }
                          className="rounded-lg border border-red-200 px-3 py-1.5 font-medium text-[#DC2626] hover:bg-red-50 whitespace-nowrap"
                        >
                          Cancel Request
                        </button>
                      )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        tone={confirmState?.tone || 'danger'}
        loading={confirmLoading}
        onConfirm={executeConfirm}
        onCancel={() => setConfirmState(null)}
      />
    </DashboardLayout>
  );
}
