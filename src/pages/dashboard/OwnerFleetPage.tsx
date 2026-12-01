import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Box, LayoutGrid, List, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import type { VehicleDTO } from '../../../shared/types.ts';
import { apiRequest } from '../../lib/api.ts';
import { formatDate, formatInr } from '../../lib/format.ts';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { VehicleImage } from '../../components/VehicleImage.tsx';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx';
import { EmptyState, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

const Dumper3DViewer = lazy(() =>
  import('../../components/three/Dumper3DViewer.tsx').then((m) => ({ default: m.Dumper3DViewer }))
);

const SAMPLE_IMAGES = [
  ['/src/assets/images/dumper_tata_signa_1796100037885.jpg', 'Yellow 12-Wheeler Tipper'],
  ['/src/assets/images/dumper_ashok_leyland_1796100038732.jpg', 'White & Blue Hydraulic Tipper'],
  ['/src/assets/images/dumper_bharatbenz_hd_1796100037998.jpg', 'Amber Heavy-Duty Dumper'],
  ['/src/assets/images/dumper_volvo_fm_1796100038579.jpg', 'Mining Quarry Dumper'],
];

export function OwnerFleetPage() {
  const { pushToast } = useToast();
  const [vehicles, setVehicles] = useState<VehicleDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [showAdd, setShowAdd] = useState(false);
  const [preview3D, setPreview3D] = useState<VehicleDTO | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState<VehicleDTO | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    registrationNumber: '',
    brand: 'Tata Motors',
    model: 'Signa 3525.K',
    manufacturingYear: 2024,
    dumperType: '12-Wheeler Rock Tipper',
    capacityTonnes: 25,
    capacityCubicMeters: 18,
    locationCity: 'Pune',
    locationState: 'Maharashtra',
    dailyRateInr: 3600,
    monthlyRateInr: 82000,
    insuranceExpiry: '2027-06-30',
    fitnessExpiry: '2027-06-30',
    imageUrl: SAMPLE_IMAGES[0][0],
    description: '',
  });

  const loadVehicles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ vehicles: VehicleDTO[] }>('/api/vehicles/mine');
      setVehicles(res.vehicles || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVehicles();
  }, [loadVehicles]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/vehicles', {
        method: 'POST',
        body: form,
      });
      setShowAdd(false);
      pushToast({
        tone: 'success',
        title: 'Dumper published to marketplace',
        description: `${form.registrationNumber} (${form.brand} ${form.model}) is now listed.`,
      });
      setForm((f) => ({ ...f, registrationNumber: '' }));
      await loadVehicles();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const updateStatus = async (id: string, status: string) => {
    setError('');
    try {
      await apiRequest(`/api/vehicles/${id}`, {
        method: 'PATCH',
        body: { status },
      });
      pushToast({ tone: 'success', title: 'Vehicle availability status updated' });
      await loadVehicles();
    } catch (err) {
      setError((err as Error).message);
      pushToast({ tone: 'error', title: 'Status update failed', description: (err as Error).message });
    }
  };

  const deactivateVehicle = async () => {
    if (!confirmDeactivate) return;
    setSubmittingAction(true);
    setError('');
    try {
      const res = await apiRequest<{ message: string }>(`/api/vehicles/${confirmDeactivate.id}`, {
        method: 'DELETE',
      });
      pushToast({ tone: 'info', title: 'Dumper deactivated', description: res.message });
      setConfirmDeactivate(null);
      await loadVehicles();
    } catch (err) {
      setError((err as Error).message);
      pushToast({ tone: 'error', title: 'Deactivation failed', description: (err as Error).message });
      setConfirmDeactivate(null);
    } finally {
      setSubmittingAction(false);
    }
  };

  return (
    <DashboardLayout
      title="Fleet & Dumper Management"
      breadcrumb="Equipment Inventory"
      actions={
        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`rounded-md p-1.5 transition-colors ${
                viewMode === 'grid'
                  ? 'bg-[#0B1726] text-white'
                  : 'text-slate-500 hover:text-[#10243A]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              className={`rounded-md p-1.5 transition-colors ${
                viewMode === 'table'
                  ? 'bg-[#0B1726] text-white'
                  : 'text-slate-500 hover:text-[#10243A]'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Dumper</span>
          </button>
        </div>
      }
    >
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#10243A]">Register New Dumper</h2>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Registration Number
              </label>
              <input
                type="text"
                required
                placeholder="MH12AB1234"
                value={form.registrationNumber}
                onChange={(e) =>
                  setForm({ ...form, registrationNumber: e.target.value.toUpperCase() })
                }
                className="fb-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Brand</label>
              <input
                type="text"
                required
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                className="fb-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Model</label>
              <input
                type="text"
                required
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                className="fb-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Dumper Type
              </label>
              <input
                type="text"
                required
                value={form.dumperType}
                onChange={(e) => setForm({ ...form, dumperType: e.target.value })}
                className="fb-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Capacity (Tonnes)
              </label>
              <input
                type="number"
                required
                value={form.capacityTonnes}
                onChange={(e) => setForm({ ...form, capacityTonnes: Number(e.target.value) })}
                className="fb-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Location City
              </label>
              <input
                type="text"
                required
                value={form.locationCity}
                onChange={(e) => setForm({ ...form, locationCity: e.target.value })}
                className="fb-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Daily Rate (INR)
              </label>
              <input
                type="number"
                required
                value={form.dailyRateInr}
                onChange={(e) => setForm({ ...form, dailyRateInr: Number(e.target.value) })}
                className="fb-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Monthly Rate (INR)
              </label>
              <input
                type="number"
                required
                value={form.monthlyRateInr}
                onChange={(e) => setForm({ ...form, monthlyRateInr: Number(e.target.value) })}
                className="fb-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Insurance Valid Until
              </label>
              <input
                type="date"
                required
                value={form.insuranceExpiry}
                onChange={(e) => setForm({ ...form, insuranceExpiry: e.target.value })}
                className="fb-input font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Fleet Photo Preset
              </label>
              <select
                value={form.imageUrl}
                onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                className="fb-input bg-white"
              >
                {SAMPLE_IMAGES.map(([url, label]) => (
                  <option key={url} value={url}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Notes</label>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="BS-VI tipper with hydraulic body..."
                className="fb-input"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors"
            >
              Save Dumper Listing
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <SkeletonRows count={3} heightClass="h-36" />
      ) : vehicles.length === 0 ? (
        <EmptyState
          title="No dumpers listed yet"
          description="Publish your first commercial tipper or heavy haulage unit to start accepting availability-locked bookings."
          action={
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C]"
            >
              <Plus className="h-4 w-4" />
              <span>Add First Dumper</span>
            </button>
          }
        />
      ) : viewMode === 'table' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="p-3.5">Unit &amp; Reg. No.</th>
                <th className="p-3.5">Location</th>
                <th className="p-3.5">Capacity</th>
                <th className="p-3.5 text-right">Daily / Monthly</th>
                <th className="p-3.5">Availability</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {vehicles.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50/70">
                  <td className="p-3.5">
                    <div className="font-semibold text-[#10243A]">
                      {v.brand} {v.model}
                    </div>
                    <div className="font-mono text-slate-500">{v.registrationNumber}</div>
                  </td>
                  <td className="p-3.5 text-slate-700">{v.locationCity}</td>
                  <td className="p-3.5 font-mono text-slate-700">{v.capacityTonnes}T</td>
                  <td className="p-3.5 text-right font-mono tabular-nums text-[#10243A]">
                    {formatInr(v.dailyRatePaise)} / {formatInr(v.monthlyRatePaise)}
                  </td>
                  <td className="p-3.5">
                    <StatusBadge status={v.status} />
                  </td>
                  <td className="p-3.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPreview3D(v)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-[#10243A] hover:bg-slate-50"
                      >
                        3D
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeactivate(v)}
                        className="rounded-lg border border-red-200 bg-white px-2.5 py-1 font-medium text-[#DC2626] hover:bg-red-50"
                      >
                        Deactivate
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {vehicles.map((v) => (
            <div
              key={v.id}
              className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col"
            >
              <div className="flex flex-col sm:flex-row">
                <div className="sm:w-44 h-44 sm:h-auto shrink-0 bg-slate-100 relative">
                  <VehicleImage
                    src={v.imageUrl}
                    alt={`${v.brand} ${v.model}`}
                    registration={v.registrationNumber}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-4 flex-1 space-y-2.5 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-display font-bold text-[#10243A] truncate">
                        {v.brand} {v.model}
                      </div>
                      <div className="font-mono text-xs text-slate-500">
                        {v.registrationNumber} · {v.capacityTonnes}T · {v.locationCity}
                      </div>
                    </div>
                    <StatusBadge status={v.status} />
                  </div>
                  <div className="font-mono text-xs font-semibold text-[#10243A] tabular-nums">
                    {formatInr(v.dailyRatePaise)} / day · {formatInr(v.monthlyRatePaise)} / month
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] font-mono">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E] shrink-0" />
                    {v.documents.map((d) => (
                      <span
                        key={d.id}
                        className={
                          d.status === 'expiring_soon' || d.status === 'expired'
                            ? 'text-[#DC2626] font-semibold'
                            : 'text-slate-500'
                        }
                      >
                        {d.docType.toUpperCase()}: {formatDate(d.expiryDate)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <select
                  value={v.status}
                  onChange={(e) => updateStatus(v.id, e.target.value)}
                  aria-label={`Change status for ${v.registrationNumber}`}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#10243A] focus:outline-none focus:border-[#EA580C]"
                >
                  <option value="available">Available</option>
                  <option value="booked">Booked</option>
                  <option value="currently_rented">Currently Rented</option>
                  <option value="under_maintenance">Under Maintenance</option>
                  <option value="temporarily_unavailable">Temporarily Unavailable</option>
                </select>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreview3D(v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#10243A] hover:bg-slate-100 whitespace-nowrap"
                  >
                    <Box className="h-3.5 w-3.5 text-[#EA580C]" />
                    <span>3D Model</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeactivate(v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-red-50 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Deactivate</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Lazy 3D Inspector Modal */}
      {preview3D && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1726]/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl rounded-2xl border border-white/15 bg-[#0B1726] p-4 sm:p-6 text-white shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-display text-lg font-bold">
                  {preview3D.brand} {preview3D.model} — Interactive 3D Chassis Preview
                </div>
                <div className="font-mono text-xs text-slate-400">
                  {preview3D.registrationNumber} · {preview3D.dumperType} · {preview3D.capacityTonnes}T
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreview3D(null)}
                aria-label="Close 3D modal"
                className="rounded-lg border border-white/15 bg-white/5 p-2 text-slate-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <Suspense
              fallback={
                <div className="h-[380px] rounded-xl bg-[#07101C] flex items-center justify-center text-xs text-slate-400">
                  Loading 3D chassis...
                </div>
              }
            >
              <Dumper3DViewer
                mode="detail"
                paintFinish="amber"
                fallbackImageSrc={preview3D.imageUrl}
                fallbackAlt={`${preview3D.brand} ${preview3D.model}`}
                registrationLabel={preview3D.registrationNumber}
                className="h-[380px] sm:h-[440px]"
              />
            </Suspense>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeactivate)}
        title="Deactivate Dumper Listing?"
        description={
          confirmDeactivate
            ? `This will suspend ${confirmDeactivate.brand} ${confirmDeactivate.model} (${confirmDeactivate.registrationNumber}) from marketplace availability. Active bookings cannot be deactivated.`
            : ''
        }
        confirmLabel="Deactivate Dumper"
        tone="danger"
        loading={submittingAction}
        onConfirm={deactivateVehicle}
        onCancel={() => setConfirmDeactivate(null)}
      />
    </DashboardLayout>
  );
}
