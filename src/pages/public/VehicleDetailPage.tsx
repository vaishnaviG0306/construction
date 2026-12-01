import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  Calculator,
  Calendar,
  Camera,
  CheckCircle2,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import type { PricingModel, VehicleDTO } from '../../../shared/types.ts';
import type { DumperPaintFinish } from '../../components/three/Dumper3DViewer.tsx';
import { ApiError, apiRequest } from '../../lib/api.ts';
import { formatDate, formatInr } from '../../lib/format.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { PublicLayout } from '../../components/PublicLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { VehicleImage } from '../../components/VehicleImage.tsx';
import { RestrictionNoticeBanner, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

const Dumper3DViewer = React.lazy(() =>
  import('../../components/three/Dumper3DViewer.tsx').then((m) => ({ default: m.Dumper3DViewer }))
);

function pickFinishForVehicle(v: VehicleDTO): DumperPaintFinish {
  const b = `${v.brand} ${v.imageUrl}`.toLowerCase();
  if (b.includes('ashok') || b.includes('white')) return 'white';
  if (b.includes('tata') || b.includes('signa')) return 'yellow';
  if (b.includes('volvo')) return 'slate';
  return 'amber';
}

export function VehicleDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, restrictionBanner } = useAuth();
  const { pushToast } = useToast();

  const [vehicle, setVehicle] = useState<VehicleDTO | null>(null);
  const [ownerVehicles, setOwnerVehicles] = useState<VehicleDTO[]>([]);
  const [reservedWindows, setReservedWindows] = useState<Array<Record<string, string>>>([]);
  const [telemetry, setTelemetry] = useState<Record<string, unknown> | null>(null);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'photo' | '3d'>('photo');

  const [pricingModel, setPricingModel] = useState<PricingModel>('daily');
  const [startDate, setStartDate] = useState('2026-12-10');
  const [endDate, setEndDate] = useState('2026-12-30');
  const [quantity, setQuantity] = useState(20);
  const [additionalChargesInr, setAdditionalChargesInr] = useState(5000);
  const [extraVehicleIds, setExtraVehicleIds] = useState<string[]>([]);
  const [projectId, setProjectId] = useState('');
  const [notes, setNotes] = useState('');

  const [availResult, setAvailResult] = useState<{ available: boolean; reason?: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    apiRequest<{
      vehicle: VehicleDTO;
      reservedWindows: Array<Record<string, string>>;
      telemetry: Record<string, unknown>;
    }>(`/api/vehicles/${id}`)
      .then((res) => {
        setVehicle(res.vehicle);
        setReservedWindows(res.reservedWindows || []);
        setTelemetry(res.telemetry || null);
        return apiRequest<{ vehicles: VehicleDTO[] }>('/api/vehicles').then((all) => {
          setOwnerVehicles(
            all.vehicles.filter(
              (x) =>
                x.ownerId === res.vehicle.ownerId &&
                x.id !== res.vehicle.id &&
                x.status === 'available'
            )
          );
        });
      })
      .catch(() => setVehicle(null))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (user && ['contractor', 'company_manager', 'admin'].includes(user.role)) {
      apiRequest<{ projects: Array<{ id: string; name: string }> }>('/api/bookings/projects/list')
        .then((res) => setProjects(res.projects || []))
        .catch(() => setProjects([]));
    }
  }, [user]);

  const unitRatePaise = useMemo(() => {
    if (!vehicle) return 0;
    switch (pricingModel) {
      case 'monthly':
        return vehicle.monthlyRatePaise;
      case 'hourly':
        return vehicle.hourlyRatePaise;
      case 'per_trip':
        return vehicle.tripRatePaise;
      case 'per_km':
        return vehicle.perKmRatePaise;
      case 'daily':
      default:
        return vehicle.dailyRatePaise;
    }
  }, [vehicle, pricingModel]);

  const selectedVehiclesCount = 1 + extraVehicleIds.length;
  const extraUnitsRatePaise = useMemo(() => {
    return extraVehicleIds.reduce((sum, vId) => {
      const sibling = ownerVehicles.find((x) => x.id === vId);
      if (!sibling) return sum;
      const r =
        pricingModel === 'monthly'
          ? sibling.monthlyRatePaise
          : pricingModel === 'hourly'
          ? sibling.hourlyRatePaise
          : pricingModel === 'per_trip'
          ? sibling.tripRatePaise
          : pricingModel === 'per_km'
          ? sibling.perKmRatePaise
          : sibling.dailyRatePaise;
      return sum + r;
    }, 0);
  }, [extraVehicleIds, ownerVehicles, pricingModel]);

  const baseSubtotalPaise = (unitRatePaise + extraUnitsRatePaise) * Math.max(1, quantity);
  const additionalPaise = Math.max(0, Math.round((additionalChargesInr || 0) * 100));
  const totalEstimatedPaise = baseSubtotalPaise + additionalPaise;

  const checkAvailability = async () => {
    if (!vehicle) return;
    try {
      const res = await apiRequest<{ available: boolean; reason?: string }>(
        `/api/vehicles/${vehicle.id}/check-availability`,
        {
          method: 'POST',
          body: { startDate, endDate },
        }
      );
      setAvailResult(res);
      pushToast({
        tone: res.available ? 'success' : 'warning',
        title: res.available ? 'Dates Available' : 'Dates Unavailable',
        description: res.available
          ? 'Selected dates are open and compliance documents are valid.'
          : res.reason,
      });
    } catch (err) {
      setAvailResult({ available: false, reason: (err as Error).message });
    }
  };

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/login');
      return;
    }
    if (!vehicle) return;
    setSubmitting(true);
    setSubmitError('');
    setSubmitSuccess('');
    try {
      const res = await apiRequest<{ bookingCode: string; message: string }>('/api/bookings', {
        method: 'POST',
        body: {
          vehicleIds: [vehicle.id, ...extraVehicleIds],
          startDate,
          endDate,
          pricingModel,
          quantity,
          additionalChargesInr,
          projectId: projectId || null,
          notes,
        },
      });
      setSubmitSuccess(`${res.message} Booking Reference: ${res.bookingCode}`);
      pushToast({
        tone: 'success',
        title: 'Booking Request Submitted',
        description: `Reference ${res.bookingCode} sent to ${vehicle.ownerBusinessName}.`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to submit booking request.';
      setSubmitError(msg);
      pushToast({ tone: 'error', title: 'Booking Request Blocked', description: msg });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <PublicLayout>
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-10">
          <SkeletonRows count={2} heightClass="h-64" />
        </div>
      </PublicLayout>
    );
  }

  if (!vehicle) {
    return (
      <PublicLayout>
        <div className="max-w-[900px] mx-auto px-4 py-16 text-center">
          <h1 className="font-display text-2xl font-bold text-[#10243A]">Dumper Not Found</h1>
          <Link to="/marketplace" className="mt-4 inline-block text-sm font-semibold text-[#EA580C]">
            Return to Marketplace
          </Link>
        </div>
      </PublicLayout>
    );
  }

  return (
    <PublicLayout>
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/marketplace"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#10243A]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Marketplace</span>
          </Link>
          <div className="text-xs font-mono text-slate-500">
            Unit Ref: <span className="font-semibold text-[#10243A]">{vehicle.registrationNumber}</span>
          </div>
        </div>

        {user?.role === 'contractor' && restrictionBanner?.isRestricted && (
          <RestrictionNoticeBanner banner={restrictionBanner} />
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left 7 columns: Photo/3D Switcher, Specs, Compliance, Telemetry */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-lg bg-slate-200/70 p-1">
                  <button
                    type="button"
                    onClick={() => setViewMode('photo')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      viewMode === 'photo'
                        ? 'bg-white text-[#10243A] shadow-sm'
                        : 'text-slate-600 hover:text-[#10243A]'
                    }`}
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>Equipment Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('3d')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      viewMode === '3d'
                        ? 'bg-[#10243A] text-white shadow-sm'
                        : 'text-slate-600 hover:text-[#10243A]'
                    }`}
                  >
                    <Box className="h-3.5 w-3.5" />
                    <span>Interactive 3D Model</span>
                  </button>
                </div>
                <span className="text-[11px] font-mono text-slate-500">
                  {viewMode === '3d'
                    ? 'Interactive 3D Engineering Configuration'
                    : 'Fleet Listing Photograph'}
                </span>
              </div>

              <div className="aspect-[16/10] bg-[#0B1726]">
                {viewMode === '3d' ? (
                  <Suspense
                    fallback={
                      <VehicleImage
                        src={vehicle.imageUrl}
                        alt={`${vehicle.brand} ${vehicle.model}`}
                        registration={vehicle.registrationNumber}
                        className="w-full h-full object-cover"
                      />
                    }
                  >
                    <Dumper3DViewer
                      mode="detail"
                      paintFinish={pickFinishForVehicle(vehicle)}
                      fallbackImageSrc={vehicle.imageUrl}
                      fallbackAlt={`${vehicle.brand} ${vehicle.model}`}
                      registrationLabel={vehicle.registrationNumber}
                      className="w-full h-full"
                    />
                  </Suspense>
                ) : (
                  <VehicleImage
                    src={vehicle.imageUrl}
                    alt={`${vehicle.brand} ${vehicle.model}`}
                    registration={vehicle.registrationNumber}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>

              <div className="p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h1 className="font-display text-2xl font-bold text-[#10243A]">
                      {vehicle.brand} {vehicle.model}
                    </h1>
                    <div className="mt-1 text-sm text-slate-600">
                      {vehicle.dumperType} · {vehicle.manufacturingYear} · Reg{' '}
                      <span className="font-mono font-semibold text-[#10243A]">
                        {vehicle.registrationNumber}
                      </span>
                    </div>
                  </div>
                  <StatusBadge status={vehicle.status} />
                </div>

                <p className="mt-4 text-sm text-slate-600 leading-relaxed">{vehicle.description}</p>

                <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5 border-t border-slate-100">
                  <div>
                    <div className="text-xs text-slate-500">Payload Capacity</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-[#10243A]">
                      {vehicle.capacityTonnes} Tonnes
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Body Volume</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-[#10243A]">
                      {vehicle.capacityCubicMeters} m³
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Dispatch Yard</div>
                    <div className="mt-0.5 text-sm font-bold text-[#10243A]">
                      {vehicle.locationCity}, {vehicle.locationState}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Fuel Spec</div>
                    <div className="mt-0.5 text-sm font-bold text-[#10243A]">
                      {vehicle.fuelType}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Owner & UPI Readiness */}
            <div className="bg-white rounded-xl border border-slate-200 p-6">
              <h2 className="font-display text-base font-bold text-[#10243A]">
                Owner &amp; Payment Settlement Details
              </h2>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Registered Fleet Business</div>
                  <div className="font-semibold text-[#10243A] flex items-center gap-1.5 mt-0.5">
                    <span>{vehicle.ownerBusinessName}</span>
                    {vehicle.ownerVerified && (
                      <ShieldCheck className="h-4 w-4 text-[#0F766E]" aria-label="Verified owner" />
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Contact: {vehicle.ownerName} ·{' '}
                    {vehicle.ownerVerified ? 'KYC Approved' : 'Verification Pending'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Direct UPI Settlement</div>
                  <div className="font-mono text-sm font-medium text-[#10243A] mt-0.5">
                    {vehicle.ownerUpiId || 'Configured upon confirmation'}
                  </div>
                  {vehicle.ownerIsDemoUpi && vehicle.ownerUpiId && (
                    <div className="text-xs text-amber-700 mt-0.5">
                      Demo UPI ID for sandbox verification testing
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Compliance Documents */}
            <div className="bg-white rounded-xl border border-slate-200 p-6">
              <h2 className="font-display text-base font-bold text-[#10243A] mb-4">
                Vehicle Compliance Paperwork
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 pr-4 font-medium">Document</th>
                      <th className="py-2 pr-4 font-medium">Reference Number</th>
                      <th className="py-2 pr-4 font-medium">Valid Until</th>
                      <th className="py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vehicle.documents.map((d) => (
                      <tr key={d.id}>
                        <td className="py-2.5 pr-4 font-semibold uppercase text-xs text-[#10243A]">
                          {d.docType}
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-slate-700">{d.docNumber}</td>
                        <td className="py-2.5 pr-4 font-mono text-xs tabular-nums text-slate-700">
                          {formatDate(d.expiryDate)}
                        </td>
                        <td className="py-2.5">
                          <StatusBadge status={d.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Extensible GPS Telemetry Architecture */}
            {telemetry && (
              <div className="bg-white rounded-xl border border-slate-200 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-base font-bold text-[#10243A] flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[#0F766E]" />
                    <span>GPS &amp; Fleet Telemetry</span>
                  </h2>
                  <span className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-0.5">
                    {telemetry.isSimulated ? 'Simulated / Demo Data' : 'Live GPS Hardware'}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-600">{String(telemetry.statusLabel)}</p>
                <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500">Device ID</div>
                    <div className="font-mono font-medium text-[#10243A] mt-0.5">
                      {String(telemetry.deviceId)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Geofence Status</div>
                    <div className="font-medium text-[#10243A] mt-0.5">
                      {String(telemetry.geofenceState)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Simulated Hours</div>
                    <div className="font-mono font-medium text-[#10243A] mt-0.5">
                      {String(telemetry.engineHoursToday)} hrs
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Simulated Distance</div>
                    <div className="font-mono font-medium text-[#10243A] mt-0.5">
                      {String(telemetry.distanceTodayKm)} km
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right 5 columns: Rental Price Calculator & Booking Request */}
          <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-24">
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100 mb-4">
                <div className="flex items-center gap-2">
                  <Calculator className="h-5 w-5 text-[#EA580C]" />
                  <h2 className="font-display text-lg font-bold text-[#10243A]">
                    Rental Price Calculator
                  </h2>
                </div>
                <div className="text-right">
                  <span className="font-mono text-base font-bold tabular-nums text-[#10243A]">
                    {formatInr(vehicle.dailyRatePaise)}
                  </span>
                  <span className="text-xs text-slate-500"> / day</span>
                </div>
              </div>

              <form onSubmit={handleBookingSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pricing Model
                  </label>
                  <select
                    value={pricingModel}
                    onChange={(e) => {
                      const next = e.target.value as PricingModel;
                      setPricingModel(next);
                      if (next === 'monthly') setQuantity(1);
                      else if (next === 'daily') setQuantity(20);
                    }}
                    className="fb-input"
                  >
                    <option value="daily">Daily ({formatInr(vehicle.dailyRatePaise)} / day)</option>
                    <option value="monthly">
                      Monthly ({formatInr(vehicle.monthlyRatePaise)} / month)
                    </option>
                    <option value="hourly">Hourly ({formatInr(vehicle.hourlyRatePaise)} / hr)</option>
                    <option value="per_trip">
                      Per Trip ({formatInr(vehicle.tripRatePaise)} / trip)
                    </option>
                    <option value="per_km">
                      Per Kilometre ({formatInr(vehicle.perKmRatePaise)} / km)
                    </option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      required
                      className="fb-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      End Date
                    </label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      required
                      className="fb-input font-mono"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={checkAvailability}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-[#10243A] hover:bg-slate-100 transition-colors"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Check Date Range Availability</span>
                </button>

                {availResult && (
                  <div
                    className={`rounded-lg border p-3 text-xs flex items-start gap-2 ${
                      availResult.available
                        ? 'border-emerald-200 bg-emerald-50 text-[#16A34A]'
                        : 'border-red-200 bg-red-50 text-[#DC2626]'
                    }`}
                  >
                    {availResult.available ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>Selected dates are open and compliance paperwork is valid.</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>{availResult.reason}</span>
                      </>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Units ({pricingModel.replace('_', ' ')})
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={quantity}
                      onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                      className="fb-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mobilization / Extras (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={additionalChargesInr}
                      onChange={(e) =>
                        setAdditionalChargesInr(Math.max(0, Number(e.target.value)))
                      }
                      className="fb-input font-mono"
                    />
                  </div>
                </div>

                {ownerVehicles.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Bundle Sibling Units from {vehicle.ownerBusinessName}
                    </label>
                    <div className="space-y-1.5 max-h-28 overflow-y-auto rounded-lg border border-slate-200 p-2.5 bg-slate-50">
                      {ownerVehicles.map((sv) => {
                        const checked = extraVehicleIds.includes(sv.id);
                        return (
                          <label
                            key={sv.id}
                            className="flex items-center justify-between text-xs cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setExtraVehicleIds((prev) =>
                                    checked
                                      ? prev.filter((x) => x !== sv.id)
                                      : [...prev, sv.id]
                                  )
                                }
                              />
                              <span>
                                {sv.brand} {sv.model} ({sv.registrationNumber})
                              </span>
                            </span>
                            <span className="font-mono">{formatInr(sv.dailyRatePaise)}/d</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {projects.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Assign to Construction Project
                    </label>
                    <select
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                      className="fb-input"
                    >
                      <option value="">No project assigned</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Site &amp; Operational Notes
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Material type, shift timings, site access gate..."
                    className="fb-input"
                  />
                </div>

                <div className="rounded-lg bg-[#F4F6F9] border border-slate-200 p-4 space-y-2 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>
                      Base Rental ({selectedVehiclesCount} unit × {quantity})
                    </span>
                    <span className="font-mono tabular-nums">{formatInr(baseSubtotalPaise)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Mobilization / Agreed Extras</span>
                    <span className="font-mono tabular-nums">{formatInr(additionalPaise)}</span>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-[#10243A]">
                    <span>Total Estimated Rental</span>
                    <span className="font-mono tabular-nums">
                      {formatInr(totalEstimatedPaise)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Estimate only. Final invoiced amount is issued upon mutual digital agreement
                    acceptance and verified site logs.
                  </p>
                </div>

                {submitError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-[#DC2626]">
                    {submitError}
                  </div>
                )}
                {submitSuccess && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-[#16A34A]">
                    {submitSuccess}{' '}
                    <Link to="/dashboard/bookings" className="underline font-semibold">
                      View in Bookings →
                    </Link>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    (user?.role === 'contractor' && Boolean(restrictionBanner?.isRestricted))
                  }
                  className="w-full rounded-lg bg-[#EA580C] px-4 py-3 text-sm font-semibold text-white hover:bg-[#C2410C] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {!user
                    ? 'Sign In as Contractor to Request Booking'
                    : submitting
                    ? 'Submitting Request...'
                    : 'Submit Booking Request'}
                </button>
              </form>

              {reservedWindows.length > 0 && (
                <div className="mt-5 pt-4 border-t border-slate-200">
                  <div className="text-xs font-semibold text-slate-700 mb-2">
                    Existing Reserved Date Windows
                  </div>
                  <div className="space-y-1 text-xs text-slate-600 font-mono">
                    {reservedWindows.map((w) => (
                      <div key={w.booking_code}>
                        {w.booking_code}: {w.start_date} → {w.end_date} ({w.status})
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}
