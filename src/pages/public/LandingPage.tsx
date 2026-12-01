import React, { Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  FileCheck2,
  FolderKanban,
  Lock,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Wrench,
} from 'lucide-react';
import type { VehicleDTO } from '../../../shared/types.ts';
import { apiRequest } from '../../lib/api.ts';
import { formatInr } from '../../lib/format.ts';
import { PublicLayout } from '../../components/PublicLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { VehicleImage } from '../../components/VehicleImage.tsx';
import { AnimatedNumber } from '../../components/ui/DesignPrimitives.tsx';

const Dumper3DViewer = React.lazy(() =>
  import('../../components/three/Dumper3DViewer.tsx').then((m) => ({ default: m.Dumper3DViewer }))
);

interface PublicStats {
  listedVehicles: number;
  availableVehicles: number;
  registeredOwners: number;
  registeredContractors: number;
  completedRentals: number;
  activeRentals: number;
  citiesCount: number;
}

const FAQS = [
  {
    q: 'How does cross-owner contractor payment protection work?',
    a: 'When a contractor misses a verified invoice due date and its agreed grace period (1, 3, 5, or 7 days), FleetBridge activates a platform-wide booking restriction. The contractor cannot book dumpers from any other owner on FleetBridge until all qualifying overdue balances are paid and verified by the receiving owners, or until an approved extension or dispute resolution updates the status.',
  },
  {
    q: 'Does uploading a UPI screenshot or UTR immediately lift a restriction?',
    a: 'No. FleetBridge never marks an invoice paid solely from an uploaded receipt or UTR claim. The dumper owner must verify receipt in their bank or UPI account before the invoice balance updates and restrictions are lifted.',
  },
  {
    q: 'Can contractors still manage active rentals while restricted?',
    a: 'Yes. Existing active agreements, handover and return condition logs, invoices, payment submissions, extension requests, and dispute filings remain accessible. Only new rental booking requests are paused.',
  },
  {
    q: 'Are the generated PDF rental agreements legally reviewed?',
    a: 'FleetBridge generates structured commercial agreements from configurable templates capturing rates, dates, grace periods, and maintenance responsibilities. Organizations should perform jurisdiction-specific legal review before commercial deployment.',
  },
];

const WORKFLOW_STEPS = [
  {
    num: '01',
    title: 'Discover Verified Dumpers',
    desc: 'Filter available tippers by tonnage, city, and pricing model with live RC, insurance, and fitness expiry checks.',
    icon: Truck,
  },
  {
    num: '02',
    title: 'Lock Non-Overlapping Dates',
    desc: 'Submit project-linked booking requests with transactional overlap prevention so double-bookings never occur.',
    icon: CalendarCheck2,
  },
  {
    num: '03',
    title: 'Accept Digital Agreement',
    desc: 'Both owner and contractor accept versioned terms covering driver, fuel, grace period, and return inspection.',
    icon: FileCheck2,
  },
  {
    num: '04',
    title: 'Settle via Bank-Verified UPI',
    desc: 'Pay directly via dynamic UPI QR and submit UTR references. Overdue balances enforce network-wide protection.',
    icon: QrCode,
  },
];

export function LandingPage() {
  const [featured, setFeatured] = useState<VehicleDTO[]>([]);
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeWorkflowIdx, setActiveWorkflowIdx] = useState(0);

  useEffect(() => {
    apiRequest<{ vehicles: VehicleDTO[] }>('/api/vehicles')
      .then((res) => setFeatured(res.vehicles.slice(0, 4)))
      .catch(() => setFeatured([]));

    apiRequest<PublicStats>('/api/public/stats')
      .then((res) => setStats(res))
      .catch(() => setStats(null));
  }, []);

  return (
    <PublicLayout darkHeader>
      {/* 1. HERO SECTION — Deep Industrial Navy Canvas + Interactive 3D Dumper */}
      <section className="relative bg-[#0B1726] text-white overflow-hidden border-b border-slate-800">
        <div className="absolute inset-0 industrial-grid-bg pointer-events-none" />
        <div
          className="absolute -top-32 right-0 w-[640px] h-[640px] rounded-full opacity-20 blur-3xl pointer-events-none"
          style={{ background: 'radial-gradient(circle, #EA580C 0%, transparent 70%)' }}
        />

        <div className="relative max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-14 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 flex flex-col justify-center"
            >
              <div className="text-xs font-semibold tracking-wide text-[#FB923C] mb-3">
                Connecting Construction · Protecting Every Transaction
              </div>
              <h1
                className="font-display font-extrabold tracking-tight text-white leading-[1.09]"
                style={{ fontSize: 'clamp(2.25rem, 3.8vw, 3.6rem)', textWrap: 'balance' }}
              >
                Power Your Projects. Manage Your Fleet. Get Paid with Confidence.
              </h1>
              <p className="mt-5 text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
                One intelligent platform connecting equipment owners, contractors, and construction
                companies.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-6 py-3 text-sm font-semibold text-white hover:bg-[#C2410C] transition-colors whitespace-nowrap shrink-0 shadow-md"
                >
                  <span>Get Started</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/marketplace"
                  className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Explore Platform</span>
                </Link>
              </div>

              <div className="mt-8 pt-6 border-t border-white/10 grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs text-slate-300">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#FB923C] shrink-0" />
                  <span>RC &amp; Insurance Tracked</span>
                </div>
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-[#FB923C] shrink-0" />
                  <span>Cross-Owner Payment Lock</span>
                </div>
                <div className="flex items-center gap-2">
                  <FileCheck2 className="h-4 w-4 text-[#FB923C] shrink-0" />
                  <span>Dual-Signed Agreements</span>
                </div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6"
            >
              <div className="h-full min-h-[340px] sm:min-h-[420px] rounded-2xl overflow-hidden border border-white/15 bg-[#0E1C2F] shadow-2xl">
                <Suspense
                  fallback={
                    <VehicleImage
                      src="/src/assets/images/hero_dumper_fleet_1796100037766.jpg"
                      alt="Heavy-duty commercial construction tipper dumpers on FleetBridge"
                      registration="FLEETBRIDGE COMMERCIAL FLEET"
                      className="w-full h-full object-cover"
                    />
                  }
                >
                  <Dumper3DViewer
                    mode="hero"
                    paintFinish="amber"
                    fallbackImageSrc="/src/assets/images/hero_dumper_fleet_1796100037766.jpg"
                    fallbackAlt="Heavy-duty commercial construction tipper dumpers on FleetBridge"
                    registrationLabel="FLEETBRIDGE 3D TIPPER"
                    className="w-full h-full min-h-[340px] sm:min-h-[420px]"
                  />
                </Suspense>
              </div>
            </motion.div>
          </div>

          {/* Live Platform Telemetry Strip — Strictly from SQLite DB */}
          <div className="mt-12 pt-8 border-t border-white/10 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <div className="text-xs text-slate-400">Listed Fleet Units</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
                {stats ? <AnimatedNumber value={stats.listedVehicles} /> : '—'}
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {stats ? `${stats.availableVehicles} available for dispatch` : 'Loading live inventory'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Operating Locations</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
                {stats ? <AnimatedNumber value={stats.citiesCount} /> : '—'}
              </div>
              <div className="mt-0.5 text-xs text-slate-400">Active regional infrastructure hubs</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Verified Fleet &amp; Contractors</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
                {stats ? (
                  <AnimatedNumber value={stats.registeredOwners + stats.registeredContractors} />
                ) : (
                  '—'
                )}
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {stats
                  ? `${stats.registeredOwners} fleet operators · ${stats.registeredContractors} contractors`
                  : 'Registered accounts'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Tracked Rentals</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#FB923C]">
                {stats ? (
                  <AnimatedNumber value={stats.activeRentals + stats.completedRentals} />
                ) : (
                  '—'
                )}
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {stats
                  ? `${stats.activeRentals} active · ${stats.completedRentals} completed`
                  : 'Contract-backed cycles'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. HOW FLEETBRIDGE WORKS */}
      <section className="py-16 lg:py-20 bg-white border-b border-slate-200">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold text-[#EA580C] mb-2">End-to-End Rental Lifecycle</div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#10243A] tracking-tight">
              How FleetBridge coordinates every dumper from search to verified settlement
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {WORKFLOW_STEPS.map((step, idx) => {
              const Icon = step.icon;
              const selected = activeWorkflowIdx === idx;
              return (
                <button
                  key={step.num}
                  type="button"
                  onClick={() => setActiveWorkflowIdx(idx)}
                  className={`text-left rounded-xl border p-6 transition-all ${
                    selected
                      ? 'border-[#EA580C] bg-orange-50/40 shadow-sm'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <span className="font-mono text-xs font-bold text-[#EA580C]">{step.num}</span>
                    <Icon
                      className={`h-5 w-5 ${selected ? 'text-[#EA580C]' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                  </div>
                  <h3 className="font-display text-base font-bold text-[#10243A]">{step.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{step.desc}</p>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. EQUIPMENT RENTAL MARKETPLACE PREVIEW */}
      <section className="py-16 lg:py-20 bg-[#F4F6F9]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <div className="text-xs font-semibold text-[#0F766E] mb-1">
                Equipment Rental Marketplace
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#10243A] tracking-tight">
                Verified Dumpers Ready for Deployment
              </h2>
            </div>
            <Link
              to="/marketplace"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#EA580C] hover:underline whitespace-nowrap"
            >
              <span>Open Full Marketplace</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {featured.map((v) => (
              <Link
                key={v.id}
                to={`/marketplace/${v.id}`}
                className="group rounded-xl border border-slate-200 bg-white overflow-hidden hover:border-slate-300 hover:shadow-md transition-all flex flex-col"
              >
                <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                  <VehicleImage
                    src={v.imageUrl}
                    alt={`${v.brand} ${v.model} ${v.dumperType}`}
                    registration={v.registrationNumber}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                </div>
                <div className="p-4 flex-1 flex flex-col">
                  <h3 className="font-display text-base font-bold text-[#10243A] leading-snug">
                    {v.brand} {v.model}
                  </h3>
                  <div className="mt-1 text-xs text-slate-500">
                    {v.dumperType} · {v.capacityTonnes}T · {v.locationCity}
                  </div>
                  <div className="mt-1 text-xs text-slate-600 truncate">
                    {v.ownerBusinessName}
                    {v.ownerVerified ? ' · Verified Owner' : ''}
                  </div>
                  <div className="mt-auto pt-3 mt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-sm font-bold tabular-nums text-[#10243A]">
                        {formatInr(v.dailyRatePaise)}
                      </span>
                      <span className="text-xs text-slate-500"> / day</span>
                    </div>
                    <StatusBadge status={v.status} />
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 4. FLEET MANAGEMENT, PROJECT MANAGEMENT, DIGITAL AGREEMENTS & PAYMENT PROTECTION */}
      <section className="py-16 lg:py-20 bg-white border-y border-slate-200">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <div className="text-xs font-semibold text-[#EA580C] mb-2">
              Integrated Operational Modules
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#10243A] tracking-tight">
              Built for commercial fleets, project budgets, and verifiable contracts
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Fleet Management */}
            <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-[#F4F6F9] p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div className="rounded-lg bg-[#10243A] p-2.5 text-white">
                    <Wrench className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-xs text-slate-500">Fleet Management</span>
                </div>
                <h3 className="font-display text-xl font-bold text-[#10243A]">
                  Availability, Maintenance &amp; Compliance Expiry Control
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Track RC, insurance, fitness, and permit expiries before a unit can be booked.
                  Log repairs, downtime days, and return damage reports without spreadsheets.
                </p>
              </div>
              <div className="mt-6 rounded-lg border border-slate-200 bg-white p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-[#10243A]">Overlap Prevention</span>
                  <span className="text-[#16A34A] font-medium">Transactional Lock</span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span>Expired RC / Insurance / Fitness</span>
                  <span className="font-mono">Auto-blocks dispatch</span>
                </div>
              </div>
            </div>

            {/* Project Management */}
            <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-[#F4F6F9] p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div className="rounded-lg bg-[#0F766E] p-2.5 text-white">
                    <FolderKanban className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-xs text-slate-500">Project Management</span>
                </div>
                <h3 className="font-display text-xl font-bold text-[#10243A]">
                  Multi-Owner Equipment Allocation by Construction Site
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Assign dumpers from multiple independent fleet owners into one project budget.
                  Track site-wise billed totals, pending dues, and handover acknowledgements.
                </p>
              </div>
              <div className="mt-6 rounded-lg border border-slate-200 bg-white p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-[#10243A]">Multi-Owner Site Ledger</span>
                  <span className="text-[#2563EB] font-medium">Project-Scoped</span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span>Separate Owner Invoices</span>
                  <span className="font-mono">Rolled up to Site Budget</span>
                </div>
              </div>
            </div>

            {/* Digital Agreements */}
            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div className="rounded-lg bg-[#2563EB] p-2.5 text-white">
                  <FileCheck2 className="h-5 w-5" />
                </div>
                <span className="font-mono text-xs text-slate-500">Digital Agreements</span>
              </div>
              <h3 className="font-display text-xl font-bold text-[#10243A]">
                Dual-Accepted &amp; Versioned Contracts
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Every booking acceptance generates a structured agreement detailing driver, fuel,
                routine service, and grace period terms. Amendments increment the version and require
                renewed sign-off.
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-600">
                <li>· Instant PDF download for field &amp; accounts teams</li>
                <li>· Configurable 1, 3, 5, or 7-day payment grace window</li>
              </ul>
            </div>

            {/* Payment Protection & Analytics */}
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-[#0B1726] text-white p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div className="rounded-lg bg-[#EA580C] p-2.5 text-white">
                    <BarChart3 className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-xs text-slate-400">
                    Payment Protection &amp; Analytics
                  </span>
                </div>
                <h3 className="font-display text-xl font-bold text-white">
                  Direct UPI QR Settlement + Bank-Verified Financial Ledger
                </h3>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                  Contractors scan the owner&apos;s dynamic UPI QR and submit their 12-digit UTR.
                  Invoices update only when the owner confirms actual bank receipt—or via signed
                  Razorpay webhook—feeding live CSV exports and utilization analytics.
                </p>
              </div>
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-white/10 text-xs">
                <div>
                  <div className="text-slate-400">Duplicate UTR Check</div>
                  <div className="mt-0.5 font-semibold text-white">Blocked Server-Side</div>
                </div>
                <div>
                  <div className="text-slate-400">Partial Payments</div>
                  <div className="mt-0.5 font-semibold text-white">Tracked to Rupee</div>
                </div>
                <div>
                  <div className="text-slate-400">Financial Exports</div>
                  <div className="mt-0.5 font-semibold text-white">CSV &amp; PDF Ready</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. CROSS-OWNER CONTRACTOR ACCOUNTABILITY (CORE DIFFERENTIATOR) */}
      <section className="py-16 lg:py-20 bg-[#F4F6F9]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5">
              <div className="text-xs font-semibold text-[#EA580C] mb-2">
                Cross-Owner Contractor Accountability
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#10243A] tracking-tight">
                Stop serial payment defaults before the next dumper leaves the yard.
              </h2>
              <p className="mt-4 text-sm sm:text-base text-slate-600 leading-relaxed">
                Informal phone bookings allow overdue contractors to walk away from Owner A and rent
                immediately from Owner B. FleetBridge protects every registered fleet with automatic,
                fair, auditable accountability.
              </p>
              <div className="mt-6 flex flex-wrap gap-4">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#10243A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1B334E] transition-colors"
                >
                  <span>Try Live Restriction Flow</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6 sm:p-8 space-y-5">
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
                <span className="font-display text-base font-bold text-[#10243A]">
                  Network Enforcement Lifecycle
                </span>
                <span className="font-mono text-xs text-slate-500">Server-Authoritative</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-4 border-b border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">01 · Grace Window Expires</div>
                  <div className="mt-1 text-sm font-bold text-[#10243A]">
                    Unverified Overdue Due
                  </div>
                </div>
                <div className="sm:col-span-2 text-sm text-slate-600">
                  Invoice passes due date + agreed grace period (1–7 days) without owner-verified
                  bank credit or an approved extension.
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-4 border-b border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">02 · Cross-Owner Lock</div>
                  <div className="mt-1 text-sm font-bold text-[#DC2626] flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>New Bookings Blocked</span>
                  </div>
                </div>
                <div className="sm:col-span-2 text-sm text-slate-600">
                  New booking requests with Owner B, Owner C, or any operator are rejected cleanly.
                  Active rentals, invoicing, and dispute filing remain open.
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="text-xs text-slate-500">03 · Verified Clearance</div>
                  <div className="mt-1 text-sm font-bold text-[#16A34A] flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Access Restored</span>
                  </div>
                </div>
                <div className="sm:col-span-2 text-sm text-slate-600">
                  As soon as the receiving owner verifies UTR settlement—or an extension/dispute or
                  auditable admin override resolves the balance—access unlocks immediately.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. USER ROLES SECTION (#owners / #contractors) */}
      <section className="py-16 lg:py-20 bg-white border-y border-slate-200">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold text-[#0F766E] mb-2">Role-Scoped Workspaces</div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#10243A] tracking-tight">
              Tailored tools for every participant in commercial haulage
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div
              id="owners"
              className="scroll-mt-24 rounded-xl border border-slate-200 bg-[#F4F6F9] p-6 sm:p-8 flex flex-col justify-between"
            >
              <div>
                <div className="text-xs font-mono font-semibold text-[#EA580C]">For Dumper Owners</div>
                <h3 className="mt-1 font-display text-xl font-bold text-[#10243A]">
                  Protect Utilization &amp; Collect on Time
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
                  <li>· Screen contractor verified payment reliability before accepting bookings.</li>
                  <li>· Receive direct UPI payments with UTR &amp; bank confirmation controls.</li>
                  <li>· Eliminate double bookings with date-range overlap locking.</li>
                  <li>· Track RC, insurance, fitness expiry alerts, and maintenance expenses.</li>
                </ul>
              </div>
              <div className="mt-6">
                <Link
                  to="/register?role=dumper_owner"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#EA580C] hover:underline"
                >
                  <span>Register as Dumper Owner</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            <div
              id="contractors"
              className="scroll-mt-24 rounded-xl border border-slate-200 bg-[#F4F6F9] p-6 sm:p-8 flex flex-col justify-between"
            >
              <div>
                <div className="text-xs font-mono font-semibold text-[#0F766E]">
                  For Construction Contractors
                </div>
                <h3 className="mt-1 font-display text-xl font-bold text-[#10243A]">
                  Source Compliant Fleets Across Projects
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
                  <li>· Filter verified tippers across cities with upfront daily and monthly rates.</li>
                  <li>· Coordinate dumpers from multiple owners under unified project budgets.</li>
                  <li>· Download itemized PDF invoices and dual-signed rental agreements.</li>
                  <li>· Build verified payment reliability or request formal due-date extensions.</li>
                </ul>
              </div>
              <div className="mt-6">
                <Link
                  to="/register?role=contractor"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F766E] hover:underline"
                >
                  <span>Register as Contractor</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
              <div className="flex items-center gap-2.5 text-xs font-mono font-semibold text-[#2563EB]">
                <Building2 className="h-4 w-4" />
                <span>For Construction Companies</span>
              </div>
              <h3 className="mt-2 font-display text-lg font-bold text-[#10243A]">
                Multi-Tenant Fleet &amp; Project Governance
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Manage employee roles (Fleet Manager, Project Manager, Accounts), track multi-owner
                project expenditure, and enforce strict tenant isolation.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
              <div className="flex items-center gap-2.5 text-xs font-mono font-semibold text-[#10243A]">
                <ShieldCheck className="h-4 w-4" />
                <span>For Platform Administrators</span>
              </div>
              <h3 className="mt-2 font-display text-lg font-bold text-[#10243A]">
                KYC Verification, Dispute Desk &amp; Immutable Audit Trail
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Review business KYC packages, adjudicate formal payment disputes, configure global
                grace policies, and log auditable restriction overrides.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 7. FAQ & FINAL CALL TO ACTION */}
      <section className="py-16 lg:py-20 bg-[#F4F6F9]">
        <div className="max-w-[960px] mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="font-display text-2xl font-bold text-[#10243A] mb-8">
            Frequently Asked Questions
          </h2>
          <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-200 px-6">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 text-left font-semibold text-sm sm:text-base text-[#10243A]"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="mt-3 text-sm text-slate-600 leading-relaxed">{item.a}</p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-14 rounded-2xl bg-[#0B1726] text-white p-8 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                Ready to standardize your dumper rentals and payment protection?
              </h2>
              <p className="mt-2 text-sm text-slate-300 max-w-xl">
                Create a business account or launch our pre-seeded role workspace to inspect live
                bookings, UPI verification, and restriction rules.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                to="/register"
                className="rounded-lg bg-[#EA580C] px-5 py-3 text-sm font-semibold text-white hover:bg-[#C2410C] transition-colors whitespace-nowrap"
              >
                Get Started
              </Link>
              <Link
                to="/login"
                className="rounded-lg border border-white/20 bg-white/5 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                Explore Demo Accounts
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
