import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api.ts';
import { formatDate, formatInr } from '../../lib/format.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx';
import { EmptyState, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

export function DisputesExtensionsPage() {
  const { user, refreshMe } = useAuth();
  const { pushToast } = useToast();
  const [disputes, setDisputes] = useState<Array<Record<string, unknown>>>([]);
  const [extensions, setExtensions] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'primary' | 'amber';
    run: () => Promise<void>;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        disputes: Array<Record<string, unknown>>;
        extensions: Array<Record<string, unknown>>;
      }>('/api/payments/disputes');
      setDisputes(res.disputes || []);
      setExtensions(res.extensions || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleExtension = async (id: string, decision: 'approved' | 'rejected') => {
    setError('');
    try {
      const res = await apiRequest<{ message: string }>(`/api/payments/extensions/${id}`, {
        method: 'PATCH',
        body: {
          decision,
          reviewNotes:
            decision === 'approved'
              ? 'Extension approved and invoice due date updated.'
              : 'Extension request declined.',
        },
      });
      pushToast({
        tone: decision === 'approved' ? 'success' : 'info',
        title: decision === 'approved' ? 'Extension approved' : 'Extension rejected',
        description: res.message,
      });
      await loadData();
      await refreshMe();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const resolveDispute = async (
    id: string,
    status: 'under_review' | 'resolved_contractor' | 'resolved_owner' | 'closed'
  ) => {
    setError('');
    try {
      const res = await apiRequest<{ message: string }>(`/api/payments/disputes/${id}`, {
        method: 'PATCH',
        body: {
          status,
          resolutionNotes: `Updated to ${status.replace(/_/g, ' ')} after reviewing transaction records.`,
        },
      });
      pushToast({ tone: 'success', title: 'Dispute status updated', description: res.message });
      await loadData();
      await refreshMe();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const runConfirm = async () => {
    if (!confirmAction) return;
    setBusy(true);
    try {
      await confirmAction.run();
    } finally {
      setBusy(false);
      setConfirmAction(null);
    }
  };

  const canReviewExtensions = user?.role === 'dumper_owner' || user?.role === 'admin';
  const canReviewDisputes = user?.role === 'dumper_owner' || user?.role === 'admin';

  return (
    <DashboardLayout
      title="Disputes & Payment Extension Requests"
      breadcrumb="Resolution Center"
    >
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {loading ? (
        <SkeletonRows count={3} heightClass="h-32" />
      ) : (
        <div className="space-y-8">
          <section className="space-y-3">
            <h2 className="font-display text-lg font-bold text-[#10243A]">
              Payment Extension Requests
            </h2>
            {extensions.length === 0 ? (
              <EmptyState
                title="No payment extension requests"
                description="Due date revision requests submitted by contractors appear here for review."
              />
            ) : (
              <div className="space-y-3">
                {extensions.map((ext) => (
                  <div
                    key={String(ext.id)}
                    className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-1 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-[#10243A]">
                          {String(ext.invoice_number)}
                        </span>
                        <StatusBadge status={String(ext.status)} />
                      </div>
                      <div className="text-slate-600">
                        Contractor: {String(ext.contractor_business)} · Current Due:{' '}
                        {formatDate(String(ext.current_due_date))} → Requested:{' '}
                        <strong className="font-mono text-[#10243A]">
                          {formatDate(String(ext.requested_due_date))}
                        </strong>
                      </div>
                      <div className="text-slate-700">Reason: {String(ext.reason)}</div>
                    </div>

                    {canReviewExtensions && ext.status === 'pending' && (
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => handleExtension(String(ext.id), 'approved')}
                          className="rounded-lg bg-[#16A34A] px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                        >
                          Approve Extension
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmAction({
                              title: 'Decline Extension Request?',
                              description: `Reject revised due date request for invoice ${String(
                                ext.invoice_number
                              )}?`,
                              confirmLabel: 'Decline Extension',
                              tone: 'danger',
                              run: () => handleExtension(String(ext.id), 'rejected'),
                            })
                          }
                          className="rounded-lg border border-red-200 px-3 py-1.5 font-semibold text-[#DC2626] hover:bg-red-50"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-lg font-bold text-[#10243A]">Payment Disputes</h2>
            {disputes.length === 0 ? (
              <EmptyState
                title="No payment disputes logged"
                description="Controlled payment or invoice discrepancies raised by either counterparty will be tracked here."
              />
            ) : (
              <div className="space-y-3">
                {disputes.map((d) => (
                  <div
                    key={String(d.id)}
                    className="bg-white rounded-xl border border-slate-200 p-5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#10243A]">
                          {String(d.invoice_number)}
                        </span>
                        <span className="font-semibold text-sm text-[#10243A]">
                          {String(d.reason)}
                        </span>
                        <StatusBadge status={String(d.status)} />
                      </div>
                      <span className="font-mono text-xs text-slate-600 tabular-nums">
                        Invoice Amount: {formatInr(Number(d.amount_paise))}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{String(d.description)}</p>
                    <div className="text-[11px] text-slate-500">
                      Raised by {String(d.raised_by_name)} against {String(d.against_name)}
                      {d.resolution_notes ? ` · Resolution: ${String(d.resolution_notes)}` : ''}
                    </div>
                    {canReviewDisputes && ['open', 'under_review'].includes(String(d.status)) && (
                      <div className="pt-2 flex flex-wrap gap-2 text-xs">
                        {d.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => resolveDispute(String(d.id), 'under_review')}
                            className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Mark Under Review
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmAction({
                              title: 'Resolve Dispute (Credit Verified)?',
                              description: `Mark dispute on ${String(
                                d.invoice_number
                              )} as resolved in favor of verified credit?`,
                              confirmLabel: 'Confirm Credit Verified',
                              tone: 'primary',
                              run: () => resolveDispute(String(d.id), 'resolved_contractor'),
                            })
                          }
                          className="rounded-lg bg-[#16A34A] px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                        >
                          Resolve (Credit Verified)
                        </button>
                        {user?.role === 'admin' && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                title: 'Resolve Dispute (Uphold Invoice)?',
                                description: `Uphold original invoice balance for ${String(
                                  d.invoice_number
                                )}?`,
                                confirmLabel: 'Uphold Invoice',
                                tone: 'amber',
                                run: () => resolveDispute(String(d.id), 'resolved_owner'),
                              })
                            }
                            className="rounded-lg bg-[#0B1726] px-3 py-1.5 font-semibold text-white hover:bg-[#162C46]"
                          >
                            Resolve (Uphold Invoice)
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        description={confirmAction?.description || ''}
        confirmLabel={confirmAction?.confirmLabel || 'Confirm'}
        tone={confirmAction?.tone || 'primary'}
        loading={busy}
        onConfirm={runConfirm}
        onCancel={() => setConfirmAction(null)}
      />
    </DashboardLayout>
  );
}
