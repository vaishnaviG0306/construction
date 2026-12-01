import { useEffect, useState } from 'react';
import { Search, ShieldCheck } from 'lucide-react';
import type { ContractorReliabilityDTO } from '../../../shared/types.ts';
import { apiRequest } from '../../lib/api.ts';
import { formatInr } from '../../lib/format.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { EmptyState, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

export function ContractorReliabilityPage() {
  const { user } = useAuth();
  const [records, setRecords] = useState<ContractorReliabilityDTO[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    if (user.role === 'contractor') {
      apiRequest<{ reliability: ContractorReliabilityDTO }>(
        `/api/payments/contractors/${user.id}/reliability`
      )
        .then((res) => setRecords(res.reliability ? [res.reliability] : []))
        .catch((err) => setError((err as Error).message))
        .finally(() => setLoading(false));
    } else {
      apiRequest<{ contractors: ContractorReliabilityDTO[] }>(
        '/api/payments/contractors/reliability-directory'
      )
        .then((res) => setRecords(res.contractors || []))
        .catch((err) => setError((err as Error).message))
        .finally(() => setLoading(false));
    }
  }, [user]);

  const filtered = records.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.businessName.toLowerCase().includes(q) ||
      r.contractorName.toLowerCase().includes(q) ||
      r.reliabilityTier.toLowerCase().includes(q)
    );
  });

  return (
    <DashboardLayout
      title="Verified Contractor Payment Reliability"
      breadcrumb="Accountability Network"
    >
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 flex items-start gap-2.5">
        <ShieldCheck className="h-4 w-4 text-[#0F766E] shrink-0 mt-0.5" />
        <span>
          <strong className="text-[#10243A]">Transparency Standard:</strong> Accountability
          indicators are calculated strictly from verified rental completions, owner-confirmed
          payments, and formal dispute records—never unverified claims.
        </span>
      </div>

      {records.length > 1 && (
        <div className="relative max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by business name, contact, or tier..."
            className="fb-input pl-9 bg-white"
          />
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {loading ? (
        <SkeletonRows count={2} heightClass="h-40" />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No matching contractor records"
          description="Try clearing your search filter to inspect verified contractor settlement records."
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((r) => (
            <div
              key={r.contractorId}
              className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#10243A]">
                    {r.businessName}
                  </h2>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Primary Contact: {r.contractorName} · Verification: {r.verificationStatus}
                  </div>
                </div>
                <StatusBadge
                  status={
                    r.isRestricted
                      ? 'restricted'
                      : r.reliabilityTier === 'Verified Strong'
                      ? 'approved'
                      : 'due'
                  }
                  label={r.reliabilityTier}
                />
              </div>

              {r.isRestricted && r.restrictionReason && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-[#DC2626]">
                  Active Platform Restriction: {r.restrictionReason}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-3 border-t border-slate-100 text-xs">
                <div>
                  <div className="text-slate-500">Completed Rentals</div>
                  <div className="font-mono text-base font-bold text-[#10243A] tabular-nums">
                    {r.totalCompletedRentals}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Verified Invoices</div>
                  <div className="font-mono text-base font-bold text-[#10243A] tabular-nums">
                    {r.totalVerifiedInvoices}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">On-Time / Delayed</div>
                  <div className="font-mono text-base font-bold text-[#10243A] tabular-nums">
                    {r.onTimePayments} / {r.delayedPayments}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Outstanding Balance</div>
                  <div className="font-mono text-base font-bold text-[#D97706] tabular-nums">
                    {formatInr(r.outstandingBalancePaise)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Overdue Balance</div>
                  <div className="font-mono text-base font-bold text-[#DC2626] tabular-nums">
                    {formatInr(r.overdueBalancePaise)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Resolved / Open Disputes</div>
                  <div className="font-mono text-base font-bold text-[#10243A] tabular-nums">
                    {r.resolvedDisputesCount} / {r.openDisputesCount}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
}
