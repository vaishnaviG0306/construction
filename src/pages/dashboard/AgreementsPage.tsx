import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Download, Edit3 } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { formatDate, formatInr } from '../../lib/format.ts';
import { downloadAgreementPdf } from '../../lib/pdf.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { EmptyState, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

export function AgreementsPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [agreements, setAgreements] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [amendingId, setAmendingId] = useState<string | null>(null);
  const [amendReason, setAmendReason] = useState('');
  const [amendGrace, setAmendGrace] = useState(3);

  const loadAgreements = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ agreements: Array<Record<string, unknown>> }>(
        '/api/bookings/agreements/list'
      );
      setAgreements(res.agreements || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAgreements();
  }, [loadAgreements]);

  const acceptAgreement = async (id: string) => {
    setError('');
    try {
      const res = await apiRequest<{ message: string }>(`/api/bookings/agreements/${id}/accept`, {
        method: 'POST',
      });
      pushToast({ tone: 'success', title: 'Agreement accepted', description: res.message });
      await loadAgreements();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const submitAmendment = async (id: string) => {
    setError('');
    try {
      const res = await apiRequest<{ message: string }>(`/api/bookings/agreements/${id}/amend`, {
        method: 'POST',
        body: { amendmentReason: amendReason, gracePeriodDays: amendGrace },
      });
      pushToast({ tone: 'info', title: 'Amendment published', description: res.message });
      setAmendingId(null);
      setAmendReason('');
      await loadAgreements();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <DashboardLayout title="Digital Rental Agreements" breadcrumb="Contracts & Compliance">
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <strong className="text-[#10243A]">Legal Template Notice:</strong> Agreements are generated
        from configurable commercial templates. Perform jurisdiction-specific legal review before
        commercial enforcement.
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {loading ? (
        <SkeletonRows count={2} heightClass="h-44" />
      ) : agreements.length === 0 ? (
        <EmptyState
          title="No rental agreements generated yet"
          description="Agreements are issued automatically when an equipment owner accepts a booking request."
        />
      ) : (
        <div className="space-y-5">
          {agreements.map((agr) => {
            const vehicles = (agr.vehicles || []) as Array<Record<string, unknown>>;
            const versions = (agr.versions || []) as Array<Record<string, unknown>>;
            const isOwner = user?.id === agr.owner_id;
            const isContractor =
              user?.id === agr.contractor_id ||
              (user?.role === 'company_manager' &&
                Boolean(user.companyId) &&
                agr.company_id === user.companyId);
            const canAccept =
              (isOwner && !agr.owner_accepted_at) ||
              (isContractor && !agr.contractor_accepted_at);

            return (
              <div
                key={String(agr.id)}
                className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-base font-bold text-[#10243A]">
                        {String(agr.agreement_number)}
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        v{String(agr.version)} · Booking {String(agr.booking_code)}
                      </span>
                      <StatusBadge status={String(agr.status)} />
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Owner: <span className="font-semibold">{String(agr.owner_business)}</span> ·
                      Contractor:{' '}
                      <span className="font-semibold">{String(agr.contractor_business)}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-base font-bold tabular-nums text-[#10243A]">
                      {formatInr(Number(agr.total_estimated_paise))}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      {formatDate(String(agr.start_date))} → {formatDate(String(agr.end_date))} ·
                      Grace {String(agr.grace_period_days)} days
                    </div>
                  </div>
                </div>

                {vehicles.length > 0 && (
                  <div className="text-xs text-slate-600">
                    Vehicles:{' '}
                    <span className="font-mono text-[#10243A]">
                      {vehicles
                        .map(
                          (v) =>
                            `${String(v.registration_number)} (${String(v.brand)} ${String(
                              v.model
                            )})`
                        )
                        .join(', ')}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-slate-50 rounded-lg border border-slate-200 p-4">
                  <div>
                    <span className="font-semibold text-[#10243A]">Driver:</span>{' '}
                    <span className="text-slate-600">{String(agr.driver_responsibility)}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-[#10243A]">Fuel:</span>{' '}
                    <span className="text-slate-600">{String(agr.fuel_responsibility)}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-[#10243A]">Routine Maintenance:</span>{' '}
                    <span className="text-slate-600">
                      {String(agr.maintenance_responsibility)}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-[#10243A]">Major Repairs:</span>{' '}
                    <span className="text-slate-600">
                      {String(agr.major_repair_responsibility)}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-[#10243A]">Damage Terms:</span>{' '}
                    <span className="text-slate-600">{String(agr.damage_terms)}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-[#10243A]">Cancellation:</span>{' '}
                    <span className="text-slate-600">{String(agr.cancellation_terms)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
                  <div className="flex flex-wrap items-center gap-4 text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      {agr.owner_accepted_at ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" />
                      ) : (
                        <Clock className="h-3.5 w-3.5 text-amber-500" />
                      )}
                      <span>
                        Owner:{' '}
                        <strong className="text-[#10243A]">
                          {agr.owner_accepted_at
                            ? formatDate(String(agr.owner_accepted_at))
                            : 'Pending'}
                        </strong>
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      {agr.contractor_accepted_at ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" />
                      ) : (
                        <Clock className="h-3.5 w-3.5 text-amber-500" />
                      )}
                      <span>
                        Contractor:{' '}
                        <strong className="text-[#10243A]">
                          {agr.contractor_accepted_at
                            ? formatDate(String(agr.contractor_accepted_at))
                            : 'Pending'}
                        </strong>
                      </span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canAccept && (
                      <button
                        type="button"
                        onClick={() => acceptAgreement(String(agr.id))}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Accept Agreement</span>
                      </button>
                    )}
                    {!['active', 'expired'].includes(String(agr.status)) && (
                      <button
                        type="button"
                        onClick={() =>
                          setAmendingId(amendingId === String(agr.id) ? null : String(agr.id))
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Amend Terms</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        downloadAgreementPdf(agr);
                        pushToast({ tone: 'info', title: 'Downloading Agreement PDF' });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1726] px-3.5 py-1.5 font-semibold text-white hover:bg-[#162C46] whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download PDF</span>
                    </button>
                  </div>
                </div>

                {amendingId === String(agr.id) && (
                  <div className="rounded-lg border border-orange-200 bg-orange-50/40 p-4 space-y-3">
                    <div className="text-xs font-semibold text-[#10243A]">
                      Propose Amendment (creates new version &amp; requires renewed acceptance)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          value={amendReason}
                          onChange={(e) => setAmendReason(e.target.value)}
                          placeholder="Reason for amendment..."
                          className="fb-input bg-white text-xs"
                        />
                      </div>
                      <select
                        value={amendGrace}
                        onChange={(e) => setAmendGrace(Number(e.target.value))}
                        className="fb-input bg-white text-xs"
                      >
                        <option value={1}>Grace Period: 1 day</option>
                        <option value={3}>Grace Period: 3 days</option>
                        <option value={5}>Grace Period: 5 days</option>
                        <option value={7}>Grace Period: 7 days</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => submitAmendment(String(agr.id))}
                      className="rounded-lg bg-[#EA580C] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#C2410C]"
                    >
                      Save Amendment Version
                    </button>
                  </div>
                )}

                {versions.length > 0 && (
                  <div className="text-[11px] text-slate-500">
                    Version History:{' '}
                    {versions
                      .map((v) => `v${String(v.version)} (${String(v.amendment_reason)})`)
                      .join(' · ')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </DashboardLayout>
  );
}
