import React, { useCallback, useEffect, useState } from 'react';
import { Building2, FolderKanban, Truck, Users } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { formatDate, formatInr, titleCase } from '../../lib/format.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { EmptyState, KpiMetricCard, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

export function CompanyWorkspacePage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [data, setData] = useState<{
    company: Record<string, unknown>;
    members: Array<Record<string, unknown>>;
    vehicles: Array<Record<string, unknown>>;
    projects: Array<Record<string, unknown>>;
    subscription: Record<string, unknown> | null;
  } | null>(null);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [companyRole, setCompanyRole] = useState('fleet_manager');
  const [error, setError] = useState('');

  const loadCompany = useCallback(async () => {
    if (!user?.companyId) return;
    try {
      const res = await apiRequest<NonNullable<typeof data>>(`/api/company/${user.companyId}`);
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [user?.companyId]);

  useEffect(() => {
    loadCompany();
  }, [loadCompany]);

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.companyId) return;
    setError('');
    try {
      await apiRequest(`/api/company/${user.companyId}/members`, {
        method: 'POST',
        body: { memberName, memberEmail, companyRole },
      });
      pushToast({
        tone: 'success',
        title: 'Employee added to tenant',
        description: `${memberName} assigned as ${titleCase(companyRole)}.`,
      });
      setMemberName('');
      setMemberEmail('');
      await loadCompany();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <DashboardLayout title="Multi-Tenant Company Workspace" breadcrumb="Enterprise Tenant">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {!user?.companyId ? (
        <EmptyState
          title="No construction company tenant attached"
          description="Your account operates as an independent user rather than a multi-tenant company workspace."
        />
      ) : data ? (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-6 flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-[#0B1726] p-2.5 text-[#EA580C] shrink-0">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-xl font-bold text-[#10243A]">
                  {String(data.company.name)}
                </h2>
                <div className="text-xs text-slate-600 mt-1">
                  GSTIN: <span className="font-mono">{String(data.company.gstin || '—')}</span> ·{' '}
                  {String(data.company.address || '')}
                </div>
              </div>
            </div>
            {data.subscription && (
              <div className="text-right text-xs">
                <div className="font-semibold text-[#10243A]">
                  Plan: {String(data.subscription.plan_name)}
                </div>
                <div className="text-slate-500 font-mono">
                  {formatInr(Number(data.subscription.monthly_price_paise))}/mo · Valid until{' '}
                  {formatDate(String(data.subscription.current_period_end))}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <KpiMetricCard label="Tenant Employees" value={String(data.members.length)} icon={Users} />
            <KpiMetricCard label="Assigned Dumpers" value={String(data.vehicles.length)} icon={Truck} />
            <KpiMetricCard
              label="Company Projects"
              value={String(data.projects.length)}
              tone="orange"
              icon={FolderKanban}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={addMember}
              className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 space-y-3"
            >
              <h3 className="font-display text-base font-bold text-[#10243A]">
                Add Company Employee &amp; Role
              </h3>
              <input
                type="text"
                required
                placeholder="Employee Full Name"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                className="fb-input"
              />
              <input
                type="email"
                required
                placeholder="employee@company.in"
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                className="fb-input"
              />
              <select
                value={companyRole}
                onChange={(e) => setCompanyRole(e.target.value)}
                className="fb-input bg-white"
              >
                <option value="fleet_manager">Fleet Manager</option>
                <option value="project_manager">Project Manager</option>
                <option value="accounts">Accounts &amp; Billing</option>
                <option value="company_admin">Company Admin</option>
              </select>
              <button
                type="submit"
                className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors"
              >
                Assign Employee Role
              </button>
            </form>

            <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6">
              <h3 className="font-display text-base font-bold text-[#10243A] mb-3">
                Tenant Directory ({data.members.length})
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {data.members.map((m) => (
                  <div
                    key={String(m.id)}
                    className="py-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-semibold text-[#10243A]">{String(m.member_name)}</div>
                      <div className="font-mono text-slate-500">{String(m.member_email)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[#0F766E]">
                        {titleCase(String(m.company_role))}
                      </span>
                      <StatusBadge status={String(m.status)} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <SkeletonRows count={2} heightClass="h-40" />
      )}
    </DashboardLayout>
  );
}
