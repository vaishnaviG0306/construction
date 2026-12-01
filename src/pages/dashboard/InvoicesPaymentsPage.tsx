import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  QrCode,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { formatDate, formatInr } from '../../lib/format.ts';
import { downloadInvoicePdf } from '../../lib/pdf.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx';
import { EmptyState, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

interface UpiQrState {
  invoiceId: string;
  invoiceNumber: string;
  upiId: string;
  displayName: string;
  amountInr: string;
  upiUri: string;
  qrDataUrl: string;
  isDemoUpi: boolean;
}

type InvoiceFilter = 'all' | 'due' | 'overdue' | 'paid';

export function InvoicesPaymentsPage() {
  const { user, refreshMe } = useAuth();
  const { pushToast } = useToast();
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [gatewayStatus, setGatewayStatus] = useState<{ configured: boolean; message: string } | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<InvoiceFilter>('all');
  const [error, setError] = useState('');

  // UPI Payment modal state
  const [upiModal, setUpiModal] = useState<UpiQrState | null>(null);
  const [utrRef, setUtrRef] = useState('');
  const [payAmountInr, setPayAmountInr] = useState('');
  const [receiptFileName, setReceiptFileName] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);

  // Extension modal
  const [extInvoiceId, setExtInvoiceId] = useState<string | null>(null);
  const [extDueDate, setExtDueDate] = useState('');
  const [extReason, setExtReason] = useState('');

  // Dispute modal
  const [disputeInvoiceId, setDisputeInvoiceId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeDesc, setDisputeDesc] = useState('');

  // Confirm rejection dialog
  const [rejectPaymentId, setRejectPaymentId] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, gwRes] = await Promise.all([
        apiRequest<{ invoices: Array<Record<string, unknown>> }>('/api/payments/invoices'),
        apiRequest<{ configured: boolean; message: string }>('/api/payments/gateway/status'),
      ]);
      setInvoices(invRes.invoices || []);
      setGatewayStatus(gwRes);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInvoices();
  }, [loadInvoices]);

  const openUpiModal = async (inv: Record<string, unknown>) => {
    setError('');
    try {
      const qr = await apiRequest<Omit<UpiQrState, 'invoiceId' | 'invoiceNumber'>>(
        `/api/payments/invoices/${String(inv.id)}/upi-qr`
      );
      setUpiModal({
        invoiceId: String(inv.id),
        invoiceNumber: String(inv.invoice_number),
        ...qr,
      });
      setPayAmountInr(qr.amountInr);
      setUtrRef('');
      setReceiptFileName('upi_transfer_receipt.png');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const submitUpiPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upiModal) return;
    setSubmittingPay(true);
    setError('');
    try {
      const res = await apiRequest<{ message: string }>('/api/payments/upi-submit', {
        method: 'POST',
        body: {
          invoiceId: upiModal.invoiceId,
          utrReference: utrRef,
          amountInr: Number(payAmountInr),
          receiptFileName,
        },
      });
      pushToast({ tone: 'success', title: 'UTR submitted for verification', description: res.message });
      setUpiModal(null);
      await loadInvoices();
      await refreshMe();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmittingPay(false);
    }
  };

  const verifyPayment = async (paymentId: string, decision: 'approve' | 'reject') => {
    setError('');
    setVerifying(true);
    try {
      const res = await apiRequest<{ message: string }>(`/api/payments/${paymentId}/verify`, {
        method: 'POST',
        body: {
          decision,
          verificationNotes:
            decision === 'approve'
              ? 'Bank/UPI credit verified by owner.'
              : 'UTR credit not found in owner bank statement.',
        },
      });
      pushToast({
        tone: decision === 'approve' ? 'success' : 'warning',
        title: decision === 'approve' ? 'Payment receipt verified' : 'UTR claim rejected',
        description: res.message,
      });
      setRejectPaymentId(null);
      await loadInvoices();
      await refreshMe();
    } catch (err) {
      setError((err as Error).message);
      setRejectPaymentId(null);
    } finally {
      setVerifying(false);
    }
  };

  const requestGatewayCheckout = async (invoiceId: string) => {
    setError('');
    try {
      await apiRequest('/api/payments/gateway/create-order', {
        method: 'POST',
        body: { invoiceId },
      });
    } catch (err) {
      setError((err as Error).message);
      pushToast({ tone: 'info', title: 'Direct UPI recommended', description: (err as Error).message });
    }
  };

  const submitExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extInvoiceId) return;
    setError('');
    try {
      const res = await apiRequest<{ message: string }>('/api/payments/extensions', {
        method: 'POST',
        body: {
          invoiceId: extInvoiceId,
          requestedDueDate: extDueDate,
          reason: extReason,
        },
      });
      pushToast({ tone: 'success', title: 'Extension request submitted', description: res.message });
      setExtInvoiceId(null);
      setExtReason('');
      await loadInvoices();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const submitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeInvoiceId) return;
    setError('');
    try {
      const res = await apiRequest<{ message: string }>('/api/payments/disputes', {
        method: 'POST',
        body: {
          invoiceId: disputeInvoiceId,
          reason: disputeReason,
          description: disputeDesc,
        },
      });
      pushToast({ tone: 'warning', title: 'Payment dispute logged', description: res.message });
      setDisputeInvoiceId(null);
      setDisputeReason('');
      setDisputeDesc('');
      await loadInvoices();
      await refreshMe();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const filteredInvoices = invoices.filter((inv) => {
    const s = String(inv.status);
    if (filter === 'due') return ['pending', 'due', 'partially_paid'].includes(s);
    if (filter === 'overdue') return s === 'overdue';
    if (filter === 'paid') return s === 'paid';
    return true;
  });

  return (
    <DashboardLayout title="Invoices & Payment Verification" breadcrumb="Settlement Ledger">
      {gatewayStatus && !gatewayStatus.configured && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-3">
          <span>
            <strong className="text-[#10243A]">Payment Gateway Module:</strong>{' '}
            {gatewayStatus.message}
          </span>
          <span className="font-mono text-[11px] font-semibold text-[#0F766E] shrink-0">
            Direct UPI Active
          </span>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-1 w-fit">
        {(
          [
            ['all', `All (${invoices.length})`],
            ['due', 'Pending & Due'],
            ['overdue', 'Overdue'],
            ['paid', 'Paid'],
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
        <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-[#DC2626] flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Direct UPI QR & UTR Submission Panel */}
      {upiModal && (
        <div className="bg-white rounded-xl border-2 border-[#EA580C] p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#10243A]">
                Direct UPI Payment — {upiModal.invoiceNumber}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Funds transfer directly to the owner&apos;s UPI account. Settlement updates once
                the owner confirms receipt against their bank statement.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setUpiModal(null)}
              aria-label="Close UPI panel"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            <div className="md:col-span-4 flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
              <img
                src={upiModal.qrDataUrl}
                alt={`UPI QR code for ${upiModal.upiId}`}
                className="w-44 h-44 rounded-lg border border-slate-200 bg-white"
              />
              <div className="mt-3 font-mono text-xs font-semibold text-[#10243A]">
                {upiModal.upiId}
              </div>
              <div className="text-xs text-slate-600">{upiModal.displayName}</div>
              {upiModal.isDemoUpi && (
                <div className="mt-2 text-[11px] font-medium text-amber-800 bg-amber-100 rounded px-2 py-0.5">
                  Demo UPI ID (Sandbox Testing)
                </div>
              )}
              <a
                href={upiModal.upiUri}
                className="mt-3 inline-block rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#10243A] hover:bg-slate-50"
              >
                Open Compatible UPI App
              </a>
            </div>

            <form onSubmit={submitUpiPayment} className="md:col-span-8 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Amount Paid (INR)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={payAmountInr}
                    onChange={(e) => setPayAmountInr(e.target.value)}
                    className="fb-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    UTR / UPI Transaction Reference
                  </label>
                  <input
                    type="text"
                    required
                    minLength={8}
                    value={utrRef}
                    onChange={(e) => setUtrRef(e.target.value.toUpperCase())}
                    placeholder="e.g. 432198765432"
                    className="fb-input font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Payment Receipt Reference / Screenshot Filename
                </label>
                <input
                  type="text"
                  value={receiptFileName}
                  onChange={(e) => setReceiptFileName(e.target.value)}
                  className="fb-input"
                />
              </div>
              <button
                type="submit"
                disabled={submittingPay}
                className="rounded-lg bg-[#EA580C] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#C2410C] disabled:opacity-50"
              >
                {submittingPay ? 'Submitting...' : 'Submit UTR for Owner Verification'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Extension Request Form */}
      {extInvoiceId && (
        <form
          onSubmit={submitExtension}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
        >
          <h3 className="font-display text-base font-bold text-[#10243A]">
            Request Payment Due Date Extension
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="date"
              required
              value={extDueDate}
              onChange={(e) => setExtDueDate(e.target.value)}
              className="fb-input font-mono"
            />
            <input
              type="text"
              required
              value={extReason}
              onChange={(e) => setExtReason(e.target.value)}
              placeholder="Reason for requesting revised settlement date..."
              className="sm:col-span-2 fb-input"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-[#0B1726] px-4 py-2 text-xs font-semibold text-white"
            >
              Submit Extension Request
            </button>
            <button
              type="button"
              onClick={() => setExtInvoiceId(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Dispute Form */}
      {disputeInvoiceId && (
        <form
          onSubmit={submitDispute}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
        >
          <h3 className="font-display text-base font-bold text-[#10243A]">Raise Payment Dispute</h3>
          <input
            type="text"
            required
            value={disputeReason}
            onChange={(e) => setDisputeReason(e.target.value)}
            placeholder="Dispute subject (e.g. UTR verified in bank, rate mismatch)"
            className="fb-input"
          />
          <textarea
            rows={2}
            required
            value={disputeDesc}
            onChange={(e) => setDisputeDesc(e.target.value)}
            placeholder="Provide supporting details and transaction context..."
            className="fb-input"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white"
            >
              Open Controlled Dispute
            </button>
            <button
              type="button"
              onClick={() => setDisputeInvoiceId(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <SkeletonRows count={3} heightClass="h-44" />
      ) : filteredInvoices.length === 0 ? (
        <EmptyState
          title="No invoices match this view"
          description="Invoices are issued automatically when both owner and contractor accept a digital rental agreement."
        />
      ) : (
        <div className="space-y-5">
          {filteredInvoices.map((inv) => {
            const payments = (inv.payments || []) as Array<Record<string, unknown>>;
            const items = (inv.items || []) as Array<Record<string, unknown>>;
            const totalDuePaise = Number(inv.totalDuePaise || 0);
            const paidPaise = Number(inv.paid_paise || 0);
            const outstandingPaise = Number(inv.outstandingPaise || 0);
            const paidPct =
              totalDuePaise > 0 ? Math.min(100, Math.round((paidPaise / totalDuePaise) * 100)) : 0;
            const isCompanyContractor =
              user?.role === 'company_manager' &&
              Boolean(user?.companyId) &&
              user?.companyId === inv.company_id &&
              user?.id !== inv.owner_id;
            const isContractor = user?.id === inv.contractor_id || isCompanyContractor;
            const isOwnerOrAdmin =
              user?.id === inv.owner_id ||
              user?.role === 'admin' ||
              (user?.role === 'company_manager' &&
                Boolean(user?.companyId) &&
                user?.companyId === inv.company_id &&
                user?.id === inv.owner_id);

            return (
              <div
                key={String(inv.id)}
                className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-base font-bold text-[#10243A]">
                        {String(inv.invoice_number)}
                      </span>
                      <StatusBadge status={String(inv.status)} />
                      <span className="text-xs text-slate-500 font-mono">
                        Booking {String(inv.booking_code)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Owner: <span className="font-semibold">{String(inv.owner_business)}</span> ·
                      Contractor:{' '}
                      <span className="font-semibold">{String(inv.contractor_business)}</span>
                      {inv.project_name ? ` · Project: ${String(inv.project_name)}` : ''}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 font-mono">
                      Due: {formatDate(String(inv.due_date))} · Grace Ends:{' '}
                      {formatDate(String(inv.grace_end_date))} ({String(inv.grace_period_days)}d)
                    </div>
                  </div>

                  <div className="text-right space-y-1 min-w-[200px]">
                    <div className="text-[11px] text-slate-500">
                      Total / Verified Paid / Remaining
                    </div>
                    <div className="font-mono text-sm font-bold tabular-nums text-[#10243A]">
                      {formatInr(totalDuePaise)} /{' '}
                      <span className="text-[#16A34A]">{formatInr(paidPaise)}</span> /{' '}
                      <span className={outstandingPaise > 0 ? 'text-[#DC2626]' : 'text-slate-600'}>
                        {formatInr(outstandingPaise)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-[#16A34A] rounded-full"
                        style={{ width: `${paidPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Line Items */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                  {items.map((it) => (
                    <div key={String(it.id)} className="flex justify-between gap-3">
                      <span className="text-slate-700">{String(it.description)}</span>
                      <span className="font-mono font-medium tabular-nums text-[#10243A]">
                        {formatInr(Number(it.total_paise))}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Payment Attempts / UTR Verification Table */}
                {payments.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      Payment Claims &amp; Verification Log
                    </div>
                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {payments.map((p) => (
                        <div
                          key={String(p.id)}
                          className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-[#10243A]">
                                {formatInr(Number(p.amount_paise))}
                              </span>
                              <span className="font-mono text-slate-600">
                                UTR: {String(p.utr_reference || p.gateway_payment_id || '—')}
                              </span>
                              <StatusBadge status={String(p.status)} />
                              {Number(p.is_demo) === 1 && (
                                <span className="text-[11px] text-slate-500">(Demo Transaction)</span>
                              )}
                            </div>
                            {Boolean(p.verification_notes) && (
                              <div className="text-slate-500 mt-0.5">
                                {String(p.verification_notes)}
                              </div>
                            )}
                          </div>

                          {isOwnerOrAdmin && p.status === 'submitted' && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => verifyPayment(String(p.id), 'approve')}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Verify Bank Receipt</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectPaymentId(String(p.id))}
                                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 font-semibold text-[#DC2626] hover:bg-red-50 whitespace-nowrap"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>Reject UTR</span>
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    {isContractor && outstandingPaise > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => openUpiModal(inv)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] whitespace-nowrap"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          <span>Pay via Direct UPI</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => requestGatewayCheckout(String(inv.id))}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          Razorpay Gateway
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setExtInvoiceId(String(inv.id));
                            setExtDueDate(String(inv.due_date));
                          }}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          Request Extension
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setDisputeInvoiceId(String(inv.id))}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-[#D97706] hover:bg-amber-100 whitespace-nowrap"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      <span>Raise Dispute</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      downloadInvoicePdf(inv);
                      pushToast({ tone: 'info', title: 'Downloading Invoice PDF' });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1726] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162C46] whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download PDF Invoice</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(rejectPaymentId)}
        title="Reject Submitted UTR Reference?"
        description="Rejecting this UTR marks the claim as rejected and notifies the contractor. Overdue invoices remain restricted until valid bank receipt is verified."
        confirmLabel="Reject UTR Claim"
        tone="danger"
        loading={verifying}
        onConfirm={() =>
          rejectPaymentId ? verifyPayment(rejectPaymentId, 'reject') : undefined
        }
        onCancel={() => setRejectPaymentId(null)}
      />
    </DashboardLayout>
  );
}
