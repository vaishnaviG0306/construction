import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShieldAlert, Truck } from 'lucide-react';
import type { RestrictionBannerInfo } from '../../../shared/types.ts';
import { formatDate, formatInr } from '../../lib/format.ts';

export function FleetBridgeLogo({
  dark = false,
  size = 'md',
}: {
  dark?: boolean;
  size?: 'sm' | 'md';
}) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <svg
        width={size === 'sm' ? 26 : 30}
        height={size === 'sm' ? 26 : 30}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          width="32"
          height="32"
          rx="8"
          fill={dark ? '#EA580C' : '#10243A'}
        />
        {/* Architectural bridge span + heavy chassis beam */}
        <path
          d="M5 20.5H27"
          stroke={dark ? '#FFFFFF' : '#F8FAFC'}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M7 20.5C9.5 13.5 22.5 13.5 25 20.5"
          stroke={dark ? '#0B1726' : '#EA580C'}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <rect
          x="10.5"
          y="9.5"
          width="11"
          height="4.2"
          rx="1"
          fill={dark ? '#FFFFFF' : '#EA580C'}
        />
        <circle cx="10.5" cy="24" r="2" fill={dark ? '#FFFFFF' : '#F8FAFC'} />
        <circle cx="21.5" cy="24" r="2" fill={dark ? '#FFFFFF' : '#F8FAFC'} />
      </svg>
      <span
        className={`font-display font-extrabold tracking-tight ${
          size === 'sm' ? 'text-lg' : 'text-xl'
        } ${dark ? 'text-white' : 'text-[#10243A]'}`}
      >
        FleetBridge
      </span>
    </span>
  );
}

export function AnimatedNumber({ value, formatter }: { value: number; formatter?: (v: number) => string }) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplay(value);
      return;
    }

    let raf = 0;
    const start = performance.now();
    const duration = 420;
    const from = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <>{formatter ? formatter(display) : display.toLocaleString('en-IN')}</>;
}

export function KpiMetricCard({
  label,
  value,
  subtext,
  tone = 'default',
  icon: Icon,
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'default' | 'amber' | 'red' | 'green' | 'orange';
  icon?: React.ComponentType<{ className?: string }>;
}) {
  const valueClass =
    tone === 'red'
      ? 'text-[#DC2626]'
      : tone === 'amber'
      ? 'text-[#D97706]'
      : tone === 'orange'
      ? 'text-[#EA580C]'
      : tone === 'green'
      ? 'text-[#16A34A]'
      : 'text-[#10243A]';

  const iconBg =
    tone === 'red'
      ? 'bg-red-50 text-[#DC2626]'
      : tone === 'amber'
      ? 'bg-amber-50 text-[#D97706]'
      : tone === 'orange'
      ? 'bg-orange-50 text-[#EA580C]'
      : tone === 'green'
      ? 'bg-emerald-50 text-[#16A34A]'
      : 'bg-slate-100 text-[#10243A]';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300">
      <div className="flex items-start justify-between gap-3">
        <div className="text-xs font-medium text-slate-500">{label}</div>
        {Icon && (
          <div className={`rounded-lg p-1.5 shrink-0 ${iconBg}`}>
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
        )}
      </div>
      <div className={`mt-2 font-mono text-2xl font-bold tabular-nums tracking-tight ${valueClass}`}>
        {value}
      </div>
      {subtext && <div className="mt-1 text-xs text-slate-500 truncate">{subtext}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl border border-slate-200 bg-[#F4F6F9] text-[#10243A]">
        <Truck className="h-6 w-6 text-[#EA580C]" aria-hidden="true" />
      </div>
      <h3 className="font-display text-base font-bold text-[#10243A]">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ count = 3, heightClass = 'h-24' }: { count?: number; heightClass?: string }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className={`${heightClass} rounded-xl border border-slate-200 bg-white overflow-hidden relative`}
        >
          <div className="h-full w-full bg-gradient-to-r from-slate-100 via-slate-50 to-slate-100 animate-pulse" />
        </div>
      ))}
    </div>
  );
}

export function RestrictionNoticeBanner({
  banner,
  compact = false,
}: {
  banner: RestrictionBannerInfo;
  compact?: boolean;
}) {
  if (!banner.isRestricted) return null;

  return (
    <div className="rounded-xl border border-red-200 bg-red-50/80 p-5 sm:p-6">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
        <div className="flex items-start gap-3.5">
          <div className="rounded-lg bg-red-100 p-2 text-[#DC2626] shrink-0">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-3 min-w-0">
            <div>
              <h2 className="font-display text-base font-bold text-[#10243A]">
                New bookings are temporarily restricted because an invoice remains overdue.
              </h2>
              <p className="mt-1 text-sm text-slate-700 leading-relaxed">
                {banner.reason ||
                  'Verified overdue balances restrict new equipment bookings across all FleetBridge owners until settled, extended, or resolved.'}
              </p>
            </div>

            {banner.overdueInvoices.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {banner.overdueInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="rounded-lg border border-red-200 bg-white px-3.5 py-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#10243A]">{inv.invoiceNumber}</span>
                      <span className="font-mono font-bold tabular-nums text-[#DC2626]">
                        {formatInr(inv.outstandingPaise)}
                      </span>
                    </div>
                    <div className="text-slate-600 truncate">Owner: {inv.ownerBusinessName}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      Due {formatDate(inv.dueDate)} · Grace Ended {formatDate(inv.graceEndDate)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!compact && banner.stepsToResolve.length > 0 && (
              <div className="text-xs text-slate-700 space-y-1">
                <div className="font-semibold text-[#10243A]">How to restore booking access:</div>
                <ul className="space-y-1">
                  {banner.stepsToResolve.map((s) => (
                    <li key={s}>· {s}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap lg:flex-col items-stretch gap-2 shrink-0">
          <Link
            to="/dashboard/invoices"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#EA580C] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors whitespace-nowrap"
          >
            <span>Resolve &amp; Pay Invoice</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            to="/dashboard/disputes"
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#10243A] hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            Extensions &amp; Disputes
          </Link>
        </div>
      </div>
    </div>
  );
}
