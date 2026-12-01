import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { formatDate, formatInr } from '../../lib/format.ts';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { EmptyState, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

export function ProjectsPage() {
  const { pushToast } = useToast();
  const [projects, setProjects] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    name: '',
    siteLocation: '',
    startDate: '2026-12-01',
    expectedCompletionDate: '2027-04-30',
    managerName: '',
    budgetInr: 400000,
  });

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ projects: Array<Record<string, unknown>> }>(
        '/api/bookings/projects/list'
      );
      setProjects(res.projects || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/bookings/projects', {
        method: 'POST',
        body: form,
      });
      setShowCreate(false);
      pushToast({
        tone: 'success',
        title: 'Construction project created',
        description: `${form.name} is ready for multi-owner vehicle allocations.`,
      });
      setForm({ ...form, name: '', siteLocation: '' });
      await loadProjects();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <DashboardLayout
      title="Construction Projects & Multi-Owner Allocation"
      breadcrumb="Site Operations"
      actions={
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>New Project</span>
        </button>
      }
    >
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#10243A]">
            Create Construction Project
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Project Name
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ring Road Package 4 Earthwork"
                className="fb-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Site Location
              </label>
              <input
                type="text"
                required
                value={form.siteLocation}
                onChange={(e) => setForm({ ...form, siteLocation: e.target.value })}
                className="fb-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Project Manager
              </label>
              <input
                type="text"
                value={form.managerName}
                onChange={(e) => setForm({ ...form, managerName: e.target.value })}
                className="fb-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Rental Budget (INR)
              </label>
              <input
                type="number"
                value={form.budgetInr}
                onChange={(e) => setForm({ ...form, budgetInr: Number(e.target.value) })}
                className="fb-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Start Date
              </label>
              <input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="fb-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Expected Completion
              </label>
              <input
                type="date"
                value={form.expectedCompletionDate}
                onChange={(e) => setForm({ ...form, expectedCompletionDate: e.target.value })}
                className="fb-input font-mono"
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C]"
            >
              Create Project
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <SkeletonRows count={2} heightClass="h-44" />
      ) : projects.length === 0 ? (
        <EmptyState
          title="No construction projects created yet"
          description="Create a project site to allocate dumpers from multiple fleet owners and monitor billed vs budgeted spend."
          action={
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white"
            >
              Create First Project
            </button>
          }
        />
      ) : (
        <div className="space-y-5">
          {projects.map((p) => {
            const assignments = (p.assignments || []) as Array<Record<string, unknown>>;
            const budgetPaise = Number(p.budget_paise || 0);
            const billedPaise = Number(p.totalBilledPaise || 0);
            const utilizationPct =
              budgetPaise > 0 ? Math.min(100, Math.round((billedPaise / budgetPaise) * 100)) : 0;

            return (
              <div
                key={String(p.id)}
                className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="font-display text-lg font-bold text-[#10243A]">
                        {String(p.name)}
                      </h2>
                      <StatusBadge status={String(p.status)} />
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Site: {String(p.site_location)} · PM: {String(p.manager_name)} ·{' '}
                      {formatDate(String(p.start_date))} →{' '}
                      {formatDate(String(p.expected_completion_date))}
                    </div>
                  </div>
                  <div className="font-mono text-xs text-slate-600">
                    Budget:{' '}
                    <span className="font-bold text-[#10243A]">{formatInr(budgetPaise)}</span>
                  </div>
                </div>

                {/* Budget Utilization Bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Budget Utilization</span>
                    <span className="font-mono font-semibold tabular-nums text-[#10243A]">
                      {utilizationPct}% billed
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        utilizationPct >= 90 ? 'bg-[#DC2626]' : 'bg-[#EA580C]'
                      }`}
                      style={{ width: `${utilizationPct}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-100 text-xs">
                  <div>
                    <div className="text-slate-500">Assigned Vehicles</div>
                    <div className="font-mono text-base font-bold text-[#10243A] tabular-nums">
                      {assignments.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Total Billed</div>
                    <div className="font-mono text-base font-bold text-[#10243A] tabular-nums">
                      {formatInr(billedPaise)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Pending Balance</div>
                    <div className="font-mono text-base font-bold text-[#D97706] tabular-nums">
                      {formatInr(Number(p.pendingPaise))}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Overdue Balance</div>
                    <div className="font-mono text-base font-bold text-[#DC2626] tabular-nums">
                      {formatInr(Number(p.overduePaise))}
                    </div>
                  </div>
                </div>

                {assignments.length > 0 && (
                  <div className="pt-3 border-t border-slate-100">
                    <div className="text-xs font-semibold text-slate-700 mb-2">
                      Assigned Dumpers Across Owners
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {assignments.map((a) => (
                        <div
                          key={String(a.id)}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between text-xs gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#10243A] truncate">
                              {String(a.brand)} {String(a.model)} ({String(a.registration_number)})
                            </div>
                            <div className="text-slate-500 truncate">
                              Owner: {String(a.owner_business)}
                            </div>
                          </div>
                          <StatusBadge status={String(a.booking_status || 'active')} />
                        </div>
                      ))}
                    </div>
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
