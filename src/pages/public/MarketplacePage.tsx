import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Box,
  CheckSquare,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import type { VehicleDTO } from '../../../shared/types.ts';
import type { DumperPaintFinish } from '../../components/three/Dumper3DViewer.tsx';
import { apiRequest } from '../../lib/api.ts';
import { formatInr } from '../../lib/format.ts';
import { PublicLayout } from '../../components/PublicLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { VehicleImage } from '../../components/VehicleImage.tsx';
import { EmptyState, SkeletonRows } from '../../components/ui/DesignPrimitives.tsx';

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

export function MarketplacePage() {
  const navigate = useNavigate();
  const [vehicles, setVehicles] = useState<VehicleDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [minCapacity, setMinCapacity] = useState('');
  const [maxDailyInr, setMaxDailyInr] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sort, setSort] = useState('default');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [preview3DVehicle, setPreview3DVehicle] = useState<VehicleDTO | null>(null);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (city) params.set('city', city);
    if (minCapacity) params.set('minCapacity', minCapacity);
    if (maxDailyInr) params.set('maxDailyPaise', String(Number(maxDailyInr) * 100));
    if (statusFilter) params.set('status', statusFilter);
    if (sort !== 'default') params.set('sort', sort);

    apiRequest<{ vehicles: VehicleDTO[] }>(`/api/vehicles?${params.toString()}`)
      .then((res) => {
        setVehicles(res.vehicles);
        setError('');
      })
      .catch((err) => setError(err.message || 'Unable to load vehicles'))
      .finally(() => setLoading(false));
  }, [q, city, minCapacity, maxDailyInr, statusFilter, sort]);

  const cities = useMemo(
    () => Array.from(new Set(vehicles.map((v) => v.locationCity))).sort(),
    [vehicles]
  );

  const comparedVehicles = useMemo(
    () => vehicles.filter((v) => compareIds.includes(v.id)),
    [vehicles, compareIds]
  );

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : prev
    );
  };

  const resetFilters = () => {
    setQ('');
    setCity('');
    setMinCapacity('');
    setMaxDailyInr('');
    setStatusFilter('');
    setSort('default');
  };

  const availableCount = useMemo(
    () => vehicles.filter((v) => v.status === 'available').length,
    [vehicles]
  );

  return (
    <PublicLayout>
      <div className="bg-[#0B1726] text-white border-b border-slate-800">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-[#FB923C] mb-1">
              Commercial Equipment Marketplace
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Verified Construction Dumpers &amp; Tippers
            </h1>
            <p className="mt-1.5 text-sm text-slate-300 max-w-2xl">
              Compare payload capacities, compliance paperwork validity, and daily or monthly rates
              with transactional booking protection.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-slate-300 shrink-0">
            <span>{vehicles.length} units listed</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-400">{availableCount} available now</span>
          </div>
        </div>
      </div>

      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Filters */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2 relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search brand, model, type, reg no..."
                className="fb-input pl-9"
              />
            </div>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              aria-label="Filter by city"
              className="fb-input"
            >
              <option value="">All Cities</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={minCapacity}
              onChange={(e) => setMinCapacity(e.target.value)}
              aria-label="Minimum payload capacity"
              className="fb-input"
            >
              <option value="">Any Capacity</option>
              <option value="18">18+ Tonnes</option>
              <option value="22">22+ Tonnes</option>
              <option value="25">25+ Tonnes</option>
              <option value="30">30+ Tonnes</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by availability"
              className="fb-input"
            >
              <option value="">All Statuses</option>
              <option value="available">Available Now</option>
              <option value="booked">Booked</option>
              <option value="currently_rented">Currently Rented</option>
            </select>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-slate-400 shrink-0" />
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label="Sort vehicles"
                className="fb-input"
              >
                <option value="default">Available &amp; Lowest Rate</option>
                <option value="price_desc">Rate: High to Low</option>
                <option value="capacity_desc">Capacity: High to Low</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <label htmlFor="maxRate" className="font-medium">
                Max Daily Rate (₹):
              </label>
              <input
                id="maxRate"
                type="number"
                value={maxDailyInr}
                onChange={(e) => setMaxDailyInr(e.target.value)}
                placeholder="e.g. 4000"
                className="w-28 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-mono focus:outline-none focus:border-[#EA580C]"
              />
            </div>
            {(q || city || minCapacity || maxDailyInr || statusFilter || sort !== 'default') && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-[#EA580C] font-semibold hover:underline"
              >
                Reset all filters
              </button>
            )}
          </div>
        </div>

        {/* Comparison bar */}
        {comparedVehicles.length > 0 && (
          <div className="bg-[#0B1726] text-white rounded-xl border border-slate-800 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
              {comparedVehicles.map((cv) => (
                <div key={cv.id} className="bg-white/8 border border-white/10 rounded-lg p-3 text-xs">
                  <div className="font-semibold text-white">
                    {cv.brand} {cv.model} ({cv.registrationNumber})
                  </div>
                  <div className="mt-1 text-slate-300 font-mono tabular-nums">
                    {formatInr(cv.dailyRatePaise)}/day · {cv.capacityTonnes}T · {cv.locationCity}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="rounded-lg border border-white/20 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => navigate(`/marketplace/${comparedVehicles[0].id}`)}
                className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C]"
              >
                Inspect Primary Unit
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-[#DC2626]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <SkeletonRows key={n} count={1} heightClass="h-80" />
            ))}
          </div>
        ) : vehicles.length === 0 ? (
          <EmptyState
            title="No dumpers match your current filters"
            description="Adjust your city, payload capacity, availability status, or daily rate ceiling to explore more fleet inventory."
            action={
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-lg bg-[#10243A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1B334E]"
              >
                Reset Filters
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {vehicles.map((v) => {
              const isCompared = compareIds.includes(v.id);
              const hasExpiredDoc = v.documents.some((d) => d.status === 'expired');

              return (
                <div
                  key={v.id}
                  className="group bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col hover:border-slate-300 hover:shadow-md transition-all"
                >
                  <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                    <Link to={`/marketplace/${v.id}`} className="block w-full h-full">
                      <VehicleImage
                        src={v.imageUrl}
                        alt={`${v.brand} ${v.model} ${v.dumperType}`}
                        registration={v.registrationNumber}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setPreview3DVehicle(v)}
                      className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0B1726]/90 border border-white/20 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#EA580C] transition-colors"
                      title="Open interactive 3D engineering preview"
                    >
                      <Box className="h-3.5 w-3.5" />
                      <span>3D View</span>
                    </button>
                  </div>

                  <div className="p-5 flex-1 flex flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={`/marketplace/${v.id}`}
                        className="font-display text-lg font-bold text-[#10243A] hover:text-[#EA580C] transition-colors leading-snug"
                      >
                        {v.brand} {v.model}
                      </Link>
                      <StatusBadge status={v.status} />
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span>{v.dumperType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono font-medium text-[#10243A]">
                        {v.capacityTonnes}T ({v.capacityCubicMeters} m³)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-slate-400" />
                        {v.locationCity}, {v.locationState}
                      </span>
                    </div>

                    <div className="mt-2.5 text-xs text-slate-600 flex items-center justify-between gap-2">
                      <span className="truncate">
                        <span className="font-medium text-[#10243A]">{v.ownerBusinessName}</span>
                        {v.ownerVerified && (
                          <span className="inline-flex items-center gap-1 ml-1.5 text-[#0F766E] font-medium">
                            <ShieldCheck className="h-3.5 w-3.5 inline" aria-hidden="true" />
                            Verified
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                        {v.registrationNumber}
                      </span>
                    </div>

                    <div className="mt-2 text-[11px] font-mono text-slate-500">
                      Compliance:{' '}
                      <span className={hasExpiredDoc ? 'text-[#DC2626] font-semibold' : 'text-[#16A34A]'}>
                        {hasExpiredDoc ? 'Document Renewal Required' : 'RC & Insurance Valid'}
                      </span>
                    </div>

                    <div className="mt-auto pt-4 mt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-mono text-base font-bold tabular-nums text-[#10243A]">
                          {formatInr(v.dailyRatePaise)}
                          <span className="text-xs font-normal text-slate-500"> / day</span>
                        </div>
                        <div className="font-mono text-xs tabular-nums text-slate-500">
                          {formatInr(v.monthlyRatePaise)} / month
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleCompare(v.id)}
                          title="Compare rate & specs"
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                            isCompared
                              ? 'border-[#EA580C] bg-orange-50 text-[#EA580C]'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {isCompared ? (
                            <CheckSquare className="h-3.5 w-3.5" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-slate-400" />
                          )}
                          <span>Compare</span>
                        </button>
                        <Link
                          to={`/marketplace/${v.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#10243A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1B334E] transition-colors"
                        >
                          <span>Inspect</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3D Preview Modal */}
      {preview3DVehicle && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1726]/75"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-[#0B1726] text-white overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-4">
              <div>
                <div className="font-display text-base font-bold text-white">
                  {preview3DVehicle.brand} {preview3DVehicle.model} — Interactive 3D Preview
                </div>
                <div className="text-xs text-slate-400">
                  {preview3DVehicle.dumperType} · {preview3DVehicle.capacityTonnes}T ·{' '}
                  <span className="font-mono">{preview3DVehicle.registrationNumber}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  to={`/marketplace/${preview3DVehicle.id}`}
                  className="rounded-lg bg-[#EA580C] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#C2410C]"
                >
                  Open Booking Page
                </Link>
                <button
                  type="button"
                  onClick={() => setPreview3DVehicle(null)}
                  aria-label="Close 3D preview"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="h-[440px] w-full">
              <Suspense
                fallback={
                  <VehicleImage
                    src={preview3DVehicle.imageUrl}
                    alt={`${preview3DVehicle.brand} ${preview3DVehicle.model}`}
                    registration={preview3DVehicle.registrationNumber}
                    className="w-full h-full object-cover"
                  />
                }
              >
                <Dumper3DViewer
                  mode="detail"
                  paintFinish={pickFinishForVehicle(preview3DVehicle)}
                  fallbackImageSrc={preview3DVehicle.imageUrl}
                  fallbackAlt={`${preview3DVehicle.brand} ${preview3DVehicle.model}`}
                  registrationLabel={preview3DVehicle.registrationNumber}
                  className="h-full w-full"
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}
    </PublicLayout>
  );
}
