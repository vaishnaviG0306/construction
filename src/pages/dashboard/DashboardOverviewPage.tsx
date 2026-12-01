import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Download,
  FileCheck2,
  FolderKanban,
  ShieldAlert,
  Truck,
  Users,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest, downloadCsvReport } from '../../lib/api.ts';
import { formatDate, formatInr, titleCase } from '../../lib/format.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import {
  EmptyState,
  KpiMetricCard,
  RestrictionNoticeBanner,
  SkeletonRows,
} from '../../components/ui/DesignPrimitives.tsx';

export function DashboardOverviewPage() {
  const { user, restrictionBanner, refreshMe } = useAuth();
  const { pushToast } = useToast();
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [adminAnalytics, setAdminAnalytics] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    refreshMe();
    apiRequest<Record<string, unknown>>('/api/dashboard/summary')
      .then((res) => setSummary(res))
      .catch(() => setSummary(null))
      .finally(() => setLoading(false));

    if (user?.role === 'admin') {
      apiRequest<{ analytics: Record<string, unknown> }>('/api/admin/overview')
        .then((res) => setAdminAnalytics(res.analytics))
        .catch(() => setAdminAnalytics(null));
    }
  }, [user?.role, refreshMe]);

  const kpis = (summary?.kpis || {}) as Record<string, number>;
  const expiringDocs = (summary?.expiringDocs || []) as Array<Record<string, string>>;
  const upcomingDue = (summary?.upcomingDue || []) as Array<Record<string, unknown>>;
  const recentBookings = (summary?.recentBookings || []) as Array<Record<string, unknown>>;
  const ownerInvoicesByStatus = (summary?.invoicesByStatus || []) as Array<Record<string, unknown>>;
  const vehiclePerformance = (summary?.vehiclePerformance || []) as Array<Record<string, unknown>>;
  const maintenanceAlerts = (summary?.maintenanceAlerts || []) as Array<Record<string, unknown>>;
  const contractorReliability = (summary?.reliability || null) as Record<string, unknown> | null;
  const companyFleetByStatus = (summary?.fleetByStatus || []) as Array<Record<string, unknown>>;
  const projectExpenditure = (summary?.projectExpenditure || []) as Array<Record<string, unknown>>;

  const adminInvoiceChartData = (
    (adminAnalytics?.invoicesByStatus || []) as Array<Record<string, unknown>>
  ).map((row) => ({
    status: titleCase(String(row.status)),
    amountInr: Math.round(Number(row.total_paise || 0) / 100),
    count: Number(row.count || 0),
  }));

  const adminFleetChartData = (
    (adminAnalytics?.vehiclesByStatus || []) as Array<Record<string, unknown>>
  ).map((row) => ({
    status: titleCase(String(row.status)),
    units: Number(row.count || 0),
  }));

  const ownerInvoiceChartData = ownerInvoicesByStatus.map((row) => ({
    status: titleCase(String(row.status)),
    amountInr: Math.round(Number(row.total_paise || 0) / 100),
    count: Number(row.count || 0),
  }));

  const companyFleetChartData = companyFleetByStatus.map((row) => ({
    status: titleCase(String(row.status)),
    units: Number(row.count || 0),
  }));

  const handleExport = () => {
    downloadCsvReport();
    pushToast({ tone: 'info', title: 'Exporting ledger CSV', description: 'Download started.' });
  };

  return (
    <DashboardLayout
      title="Workspace Overview"
      breadcrumb="Command Center"
      actions={
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#10243A] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export CSV</span>
        </button>
      }
    >
      {user && user.verificationStatus !== 'approved' && user.role !== 'admin' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-[#D97706] shrink-0 mt-0.5" />
            <div className="text-sm text-amber-950">
              <div className="font-semibold">
                Business Verification Status: {titleCase(user.verificationStatus)}
              </div>
              <div className="text-xs text-amber-800 mt-0.5">
                Complete your business profile and submit verification documents to unlock full
                marketplace and listing operations.
              </div>
            </div>
          </div>
          <Link
            to="/dashboard/profile"
            className="rounded-lg bg-[#0B1726] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162C46] transition-colors whitespace-nowrap shrink-0 self-start"
          >
            Complete Profile
          </Link>
        </div>
      )}

      {/* Contractor Cross-Owner Restriction Banner */}
      {user?.role === 'contractor' && restrictionBanner?.isRestricted && (
        <RestrictionNoticeBanner banner={restrictionBanner} />
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div
                key={n}
                className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse"
              />
            ))}
          </div>
          <SkeletonRows count={2} heightClass="h-44" />
        </div>
      ) : user?.role === 'dumper_owner' ? (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="space-y-6"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <KpiMetricCard
              label="Total Fleet Dumpers"
              value={String(kpis.totalDumpers ?? 0)}
              subtext={`${kpis.availableDumpers ?? 0} available · ${kpis.maintenanceUnits ?? 0} in service`}
              icon={Truck}
            />
            <KpiMetricCard
              label="Active Rentals & Requests"
              value={String(kpis.activeRentals ?? 0)}
              subtext={`${kpis.activeBookings ?? 0} open booking pipeline`}
              tone="orange"
              icon={CalendarClock}
            />
            <KpiMetricCard
              label="Pending UPI Verifications"
              value={String(kpis.pendingUpiVerifications ?? 0)}
              subtext="Bank statement UTR checks awaiting"
              tone={(kpis.pendingUpiVerifications ?? 0) > 0 ? 'amber' : 'default'}
              icon={CreditCard}
            />
            <KpiMetricCard
              label="Verified Earnings"
              value={formatInr(kpis.monthlyEarningsPaise)}
              tone="green"
              icon={CheckCircle2}
            />
            <KpiMetricCard
              label="Pending Receivables"
              value={formatInr(kpis.pendingPaymentsPaise)}
              tone="amber"
              icon={Activity}
            />
            <KpiMetricCard
              label="Overdue Receivables"
              value={formatInr(kpis.overduePaymentsPaise)}
              tone={(kpis.overduePaymentsPaise ?? 0) > 0 ? 'red' : 'default'}
              icon={ShieldAlert}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Revenue / Invoices by Status Chart */}
            <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-base font-bold text-[#10243A]">
                    Invoice Billing Breakdown (INR)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Real-time invoice totals across verification states
                  </p>
                </div>
                <Link
                  to="/dashboard/invoices"
                  className="text-xs font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
                >
                  Verify UTRs →
                </Link>
              </div>
              {ownerInvoiceChartData.length === 0 ? (
                <EmptyState
                  title="No invoices issued yet"
                  description="Invoices appear automatically when bookings transition through mutual agreement acceptance."
                />
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={ownerInvoiceChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(val: unknown) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Amount']}
                      />
                      <Bar dataKey="amountInr" fill="#EA580C" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Compliance Alerts + Maintenance */}
            <div className="lg:col-span-5 space-y-5">
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display text-base font-bold text-[#10243A]">
                    Compliance Expiry Alerts
                  </h2>
                  <Link
                    to="/dashboard/fleet"
                    className="text-xs font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
                  >
                    Manage Fleet →
                  </Link>
                </div>
                {expiringDocs.length === 0 ? (
                  <p className="text-xs text-slate-600">
                    All RC, insurance, and fitness documents are currently valid.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {expiringDocs.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between text-xs border border-amber-200 bg-amber-50/70 rounded-lg px-3 py-2"
                      >
                        <span className="font-mono font-semibold text-[#10243A]">
                          {d.registration_number} · {d.doc_type.toUpperCase()}
                        </span>
                        <span className="text-[#D97706] font-medium font-mono">
                          {formatDate(d.expiry_date)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display text-base font-bold text-[#10243A] flex items-center gap-1.5">
                    <Wrench className="h-4 w-4 text-[#EA580C]" />
                    <span>Recent Maintenance</span>
                  </h2>
                  <Link
                    to="/dashboard/maintenance"
                    className="text-xs font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
                  >
                    Full Log →
                  </Link>
                </div>
                {maintenanceAlerts.length === 0 ? (
                  <p className="text-xs text-slate-600">No service entries logged.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {maintenanceAlerts.map((m) => (
                      <div key={String(m.id)} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-[#10243A]">
                            {String(m.registration_number)}
                          </span>{' '}
                          <span className="text-slate-600">· {String(m.service_type)}</span>
                        </div>
                        <span className="font-mono font-semibold tabular-nums text-[#10243A] shrink-0">
                          {formatInr(Number(m.cost_paise))}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Recent Bookings Schedule */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-bold text-[#10243A]">
                  Recent Booking Schedule
                </h2>
                <Link
                  to="/dashboard/bookings"
                  className="text-xs font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
                >
                  All Bookings →
                </Link>
              </div>
              {recentBookings.length === 0 ? (
                <p className="text-xs text-slate-600">No rental requests yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {recentBookings.map((b) => (
                    <div key={String(b.id)} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#10243A]">
                            {String(b.booking_code)}
                          </span>
                          <StatusBadge status={String(b.status)} />
                        </div>
                        <div className="text-slate-500 mt-0.5 truncate">
                          {String(b.contractor_business)} · {formatDate(String(b.start_date))} →{' '}
                          {formatDate(String(b.end_date))}
                        </div>
                      </div>
                      <div className="font-mono font-semibold tabular-nums text-[#10243A] shrink-0">
                        {formatInr(Number(b.total_estimated_paise))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Fleet Performance Summary */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-bold text-[#10243A]">
                  Fleet Unit Performance
                </h2>
                <Link
                  to="/dashboard/fleet"
                  className="text-xs font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
                >
                  Inspect Units →
                </Link>
              </div>
              {vehiclePerformance.length === 0 ? (
                <p className="text-xs text-slate-600">Add dumpers to monitor unit utilization.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {vehiclePerformance.map((v) => (
                    <div
                      key={String(v.registration_number)}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#10243A] truncate">
                          {String(v.brand)} {String(v.model)}{' '}
                          <span className="font-mono text-slate-500">
                            ({String(v.registration_number)})
                          </span>
                        </div>
                        <div className="text-slate-500 font-mono">
                          {formatInr(Number(v.daily_rate_paise))}/day · {Number(v.bookings_count)} bookings
                        </div>
                      </div>
                      <StatusBadge status={String(v.status)} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      ) : user?.role === 'contractor' ? (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="space-y-6"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <KpiMetricCard
              label="Active Rentals"
              value={String(kpis.activeRentals ?? 0)}
              subtext={`${kpis.totalBookings ?? 0} total requests · ${kpis.completedRentals ?? 0} completed`}
              tone="orange"
              icon={Truck}
            />
            <KpiMetricCard
              label="Active Projects & Agreements"
              value={`${kpis.projectsCount ?? 0} / ${kpis.agreementsCount ?? 0}`}
              subtext="Projects / signed digital agreements"
              icon={FolderKanban}
            />
            <KpiMetricCard
              label="Verified Paid Total"
              value={formatInr(kpis.paidPaise)}
              tone="green"
              icon={CheckCircle2}
            />
            <KpiMetricCard
              label="Pending Payments"
              value={formatInr(kpis.pendingPaymentsPaise)}
              tone="amber"
              icon={CreditCard}
            />
            <KpiMetricCard
              label="Overdue Balance"
              value={formatInr(kpis.overduePaymentsPaise)}
              tone={(kpis.overduePaymentsPaise ?? 0) > 0 ? 'red' : 'default'}
              icon={ShieldAlert}
            />
            <KpiMetricCard
              label="Payment Reliability Tier"
              value={String(contractorReliability?.reliabilityTier || 'Verified')}
              subtext={
                contractorReliability
                  ? `${Number(contractorReliability.onTimePayments || 0)} on-time / ${Number(
                      contractorReliability.delayedPayments || 0
                    )} delayed`
                  : undefined
              }
              tone={contractorReliability?.isRestricted ? 'red' : 'default'}
              icon={FileCheck2}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-bold text-[#10243A]">
                  Upcoming Payment Deadlines
                </h2>
                <Link
                  to="/dashboard/invoices"
                  className="text-xs font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
                >
                  Manage Invoices →
                </Link>
              </div>
              {upcomingDue.length === 0 ? (
                <p className="text-sm text-slate-600">No upcoming due invoices at this time.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {upcomingDue.map((u) => (
                    <div
                      key={String(u.id)}
                      className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#10243A]">
                          {String(u.invoice_number)}
                        </span>
                        <StatusBadge status={String(u.status)} />
                      </div>
                      <span className="text-slate-500 font-mono">
                        Due {formatDate(String(u.due_date))}
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[#10243A]">
                        {formatInr(Number(u.remaining_paise))}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-bold text-[#10243A]">
                  Recent Dumper Bookings
                </h2>
                <Link
                  to="/dashboard/bookings"
                  className="text-xs font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
                >
                  View Bookings →
                </Link>
              </div>
              {recentBookings.length === 0 ? (
                <p className="text-sm text-slate-600">
                  No bookings requested yet. Browse the marketplace to hire dumpers.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {recentBookings.map((b) => (
                    <div key={String(b.id)} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#10243A]">
                            {String(b.booking_code)}
                          </span>
                          <StatusBadge status={String(b.status)} />
                        </div>
                        <div className="text-slate-500 mt-0.5 truncate">
                          Owner: {String(b.owner_business)} · {formatDate(String(b.start_date))} →{' '}
                          {formatDate(String(b.end_date))}
                        </div>
                      </div>
                      <span className="font-mono font-bold tabular-nums text-[#10243A] shrink-0">
                        {formatInr(Number(b.total_estimated_paise))}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      ) : user?.role === 'company_manager' ? (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="space-y-6"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiMetricCard
              label="Company Fleet Units"
              value={String(kpis.companyVehicles ?? 0)}
              icon={Truck}
            />
            <KpiMetricCard
              label="Active Company Projects"
              value={String(kpis.activeProjects ?? 0)}
              tone="orange"
              icon={Building2}
            />
            <KpiMetricCard
              label="Total Billed Spend"
              value={formatInr(kpis.totalSpendPaise)}
              icon={CreditCard}
            />
            <KpiMetricCard
              label="Verified Paid"
              value={formatInr(kpis.paidPaise)}
              tone="green"
              icon={CheckCircle2}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
              <h2 className="font-display text-base font-bold text-[#10243A] mb-4">
                Company Fleet Availability Breakdown
              </h2>
              {companyFleetChartData.length === 0 ? (
                <p className="text-xs text-slate-600">No fleet units assigned to this company yet.</p>
              ) : (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={companyFleetChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="units" fill="#0F766E" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-bold text-[#10243A]">
                  Project Budget vs Billed Expenditure
                </h2>
                <Link
                  to="/dashboard/projects"
                  className="text-xs font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
                >
                  Open Projects →
                </Link>
              </div>
              {projectExpenditure.length === 0 ? (
                <p className="text-xs text-slate-600">No active company projects recorded.</p>
              ) : (
                <div className="space-y-4">
                  {projectExpenditure.map((p) => {
                    const budget = Number(p.budget_paise || 0);
                    const billed = Number(p.billed_paise || 0);
                    const pct = budget > 0 ? Math.min(100, Math.round((billed / budget) * 100)) : 0;
                    return (
                      <div key={String(p.id)} className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-semibold text-[#10243A]">{String(p.name)}</span>
                            <span className="text-slate-500"> · {String(p.site_location)}</span>
                          </div>
                          <span className="font-mono font-semibold tabular-nums text-[#10243A]">
                            {formatInr(billed)} / {formatInr(budget)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-[#EA580C] rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="space-y-6"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiMetricCard
              label="Total Registered Users"
              value={String(kpis.usersCount ?? 0)}
              subtext={`${kpis.companiesCount ?? 0} companies onboarded`}
              icon={Users}
            />
            <KpiMetricCard
              label="Listed Dumpers"
              value={`${kpis.vehiclesCount ?? 0}`}
              subtext={`${kpis.availableVehicles ?? 0} currently available`}
              icon={Truck}
            />
            <KpiMetricCard
              label="Active / Pending Bookings"
              value={`${kpis.activeRentals ?? 0} / ${kpis.pendingBookings ?? 0}`}
              tone="orange"
              icon={CalendarClock}
            />
            <KpiMetricCard
              label="Restricted Contractors"
              value={String(kpis.restrictedContractors ?? 0)}
              tone={(kpis.restrictedContractors ?? 0) > 0 ? 'red' : 'default'}
              icon={ShieldAlert}
            />
            <KpiMetricCard
              label="Verified Payments"
              value={formatInr(kpis.verifiedPaidPaise)}
              tone="green"
              icon={CheckCircle2}
            />
            <KpiMetricCard
              label="Overdue Balances"
              value={formatInr(kpis.overduePaise)}
              tone={(kpis.overduePaise ?? 0) > 0 ? 'red' : 'default'}
              icon={CreditCard}
            />
            <KpiMetricCard
              label="Open Disputes"
              value={String(kpis.openDisputes ?? 0)}
              tone={(kpis.openDisputes ?? 0) > 0 ? 'amber' : 'default'}
              icon={AlertTriangle}
            />
            <KpiMetricCard
              label="Pending KYC Reviews"
              value={String(kpis.pendingVerifications ?? 0)}
              icon={FileCheck2}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
              <h2 className="font-display text-base font-bold text-[#10243A] mb-4">
                Invoice Volume by Status (INR)
              </h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={adminInvoiceChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="status" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(val: unknown) => [`₹${Number(val).toLocaleString('en-IN')}`, 'INR']}
                    />
                    <Bar dataKey="amountInr" fill="#EA580C" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
              <h2 className="font-display text-base font-bold text-[#10243A] mb-4">
                Fleet Utilization Breakdown (Units)
              </h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={adminFleetChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="units" fill="#0F766E" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-sm font-bold text-[#10243A]">
                Administrative Controls &amp; Audit Desk
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                Review KYC verifications, inspect cross-owner contractor restrictions, and audit
                immutable security events.
              </div>
            </div>
            <Link
              to="/dashboard/admin"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1726] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162C46] transition-colors whitespace-nowrap shrink-0"
            >
              <span>Open Admin Console</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </motion.div>
      )}

      {user && (
        <div className="bg-white rounded-xl border border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <div>
            Signed in as <span className="font-semibold text-[#10243A]">{user.name}</span> (
            <span className="font-mono">{user.email}</span>)
          </div>
          <div className="flex items-center gap-2">
            <span>Verification Status:</span>
            <StatusBadge status={user.verificationStatus} />
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
