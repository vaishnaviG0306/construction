import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Plus, ShieldAlert, Wrench } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { formatDate, formatInr } from '../../lib/format.ts';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { EmptyState, KpiMetricCard, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';
import type { VehicleDTO } from '../../../shared/types.ts';

export function MaintenancePage() {
  const { pushToast } = useToast();
  const [records, setRecords] = useState<Array<Record<string, unknown>>>([]);
  const [damageReports, setDamageReports] = useState<Array<Record<string, unknown>>>([]);
  const [vehicles, setVehicles] = useState<VehicleDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    vehicleId: '',
    serviceType: '',
    description: '',
    costInr: 12000,
    serviceDate: new Date().toISOString().slice(0, 10),
    nextDueDate: '',
    downtimeDays: 1,
    setVehicleUnderMaintenance: false,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, vRes] = await Promise.all([
        apiRequest<{
          maintenanceRecords: Array<Record<string, unknown>>;
          damageReports: Array<Record<string, unknown>>;
        }>('/api/maintenance'),
        apiRequest<{ vehicles: VehicleDTO[] }>('/api/vehicles/mine'),
      ]);
      setRecords(mRes.maintenanceRecords || []);
      setDamageReports(mRes.damageReports || []);
      setVehicles(vRes.vehicles || []);
      if (vRes.vehicles?.[0] && !form.vehicleId) {
        setForm((f) => ({ ...f, vehicleId: vRes.vehicles[0].id }));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [form.vehicleId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/maintenance', { method: 'POST', body: form });
      setShowAdd(false);
      pushToast({ tone: 'success', title: 'Maintenance entry saved', description: form.serviceType });
      setForm({ ...form, serviceType: '', description: '' });
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const totalCostPaise = records.reduce((sum, r) => sum + Number(r.cost_paise || 0), 0);
  const totalDowntime = records.reduce((sum, r) => sum + Number(r.downtime_days || 0), 0);

  return (
    <DashboardLayout
      title="Maintenance & Damage Ledger"
      breadcrumb="Workshop & Inspections"
      actions={
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Log Maintenance</span>
        </button>
      }
    >
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiMetricCard
          label="Total Service Spend"
          value={formatInr(totalCostPaise)}
          icon={Wrench}
        />
        <KpiMetricCard
          label="Cumulative Downtime"
          value={`${totalDowntime} days`}
          tone="amber"
          icon={Clock}
        />
        <KpiMetricCard
          label="Logged Damage Reports"
          value={String(damageReports.length)}
          tone={damageReports.length > 0 ? 'red' : 'default'}
          icon={ShieldAlert}
        />
      </div>

      {showAdd && (
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
        >
          <h2 className="font-display text-base font-bold text-[#10243A]">Log Service / Repair</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <select
              value={form.vehicleId}
              onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}
              className="fb-input bg-white"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registrationNumber} — {v.brand} {v.model}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Service Type (e.g. Brake Overhaul)"
              value={form.serviceType}
              onChange={(e) => setForm({ ...form, serviceType: e.target.value })}
              className="fb-input"
            />
            <input
              type="number"
              placeholder="Cost (INR)"
              value={form.costInr}
              onChange={(e) => setForm({ ...form, costInr: Number(e.target.value) })}
              className="fb-input font-mono"
            />
          </div>
          <textarea
            rows={2}
            required
            placeholder="Work performed and parts replaced..."
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="fb-input"
          />
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.setVehicleUnderMaintenance}
              onChange={(e) =>
                setForm({ ...form, setVehicleUnderMaintenance: e.target.checked })
              }
              className="accent-[#EA580C]"
            />
            <span>Mark vehicle status as &quot;Under Maintenance&quot; (blocks new bookings)</span>
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C]"
            >
              Save Maintenance Entry
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <SkeletonRows count={2} heightClass="h-40" />
      ) : (
        <>
          <div className="bg-white rounded-xl border border-slate-200 p-6">
            <h2 className="font-display text-base font-bold text-[#10243A] mb-4">
              Service &amp; Expense History
            </h2>
            {records.length === 0 ? (
              <EmptyState
                title="No maintenance records logged"
                description="Log oil changes, hydraulic repairs, and downtime intervals for each unit in your fleet."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Vehicle</th>
                      <th className="py-2 pr-4">Service Type</th>
                      <th className="py-2 pr-4">Date</th>
                      <th className="py-2 pr-4">Downtime</th>
                      <th className="py-2 pr-4 text-right">Cost</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {records.map((r) => (
                      <tr key={String(r.id)} className="hover:bg-slate-50/60">
                        <td className="py-3 pr-4 font-mono font-semibold text-[#10243A]">
                          {String(r.registration_number)}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-[#10243A]">{String(r.service_type)}</div>
                          <div className="text-slate-500">{String(r.description)}</div>
                        </td>
                        <td className="py-3 pr-4 font-mono">{formatDate(String(r.service_date))}</td>
                        <td className="py-3 pr-4 font-mono">{String(r.downtime_days)}d</td>
                        <td className="py-3 pr-4 font-mono text-right tabular-nums font-semibold">
                          {formatInr(Number(r.cost_paise))}
                        </td>
                        <td className="py-3">
                          <StatusBadge status={String(r.status)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-6">
            <h2 className="font-display text-base font-bold text-[#10243A] mb-4">
              Damage Inspection Reports
            </h2>
            {damageReports.length === 0 ? (
              <p className="text-sm text-slate-600">No damage reports recorded.</p>
            ) : (
              <div className="space-y-3">
                {damageReports.map((d) => (
                  <div
                    key={String(d.id)}
                    className="rounded-lg border border-slate-200 p-4 text-xs flex flex-wrap justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-[#10243A]">
                        {String(d.registration_number)} · Booking {String(d.booking_code)} ·
                        Severity: {String(d.severity).toUpperCase()}
                      </div>
                      <div className="text-slate-600 mt-1">{String(d.description)}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-semibold text-[#10243A] tabular-nums">
                        Est. Repair: {formatInr(Number(d.estimated_repair_paise))}
                      </div>
                      <div className="mt-1">
                        <StatusBadge status={String(d.status)} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </DashboardLayout>
  );
}
