import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FileCheck2,
  Lock,
  QrCode,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { formatInr } from '../../lib/format.ts';
import { useToast } from '../../context/ToastContext.tsx';
import { PublicLayout } from '../../components/PublicLayout.tsx';

function PageHero({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <section className="bg-[#0B1726] text-white border-b border-white/10">
      <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="max-w-3xl">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#EA580C]">
            {eyebrow}
          </div>
          <h1 className="mt-2 font-display text-3xl sm:text-4xl font-extrabold tracking-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">{subtitle}</p>
          )}
        </div>
      </div>
    </section>
  );
}

export function AboutPage() {
  return (
    <PublicLayout darkHeader>
      <PageHero
        eyebrow="About FleetBridge"
        title="Commercial Accountability for Heavy Construction Transport"
        subtitle="FleetBridge solves the two hardest bottlenecks in infrastructure haulage: fragmented dumper discovery and unchecked contractor payment defaults across independent fleet owners."
      />
      <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-2.5">
            <div className="inline-flex rounded-lg bg-orange-50 p-2 text-[#EA580C]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h2 className="font-display text-lg font-bold text-[#10243A]">
              Verified Ledger, Zero Informal Guesswork
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Every rental agreement, handover inspection, invoice, and UPI UTR verification is
              recorded in an append-only financial ledger. Owners and contractors operate with
              auditable facts rather than informal chat logs.
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-2.5">
            <div className="inline-flex rounded-lg bg-slate-100 p-2 text-[#10243A]">
              <Building2 className="h-5 w-5" />
            </div>
            <h2 className="font-display text-lg font-bold text-[#10243A]">
              Multi-Tenant Enterprise Isolation
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Individual dumper owners, civil contractors, and multi-site construction companies
              operate in isolated tenant workspaces with role-scoped permissions and auditable
              administrative controls.
            </p>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}

export function HowItWorksPage() {
  const steps = [
    {
      num: '01',
      title: 'Verification & Fleet Onboarding',
      body: 'Owners list dumpers with RC, insurance, fitness, and permit validity dates plus their receiving UPI ID. Contractors register business entities and project sites.',
      icon: Truck,
    },
    {
      num: '02',
      title: 'Availability-Locked Booking Requests',
      body: 'Contractors estimate totals across daily, monthly, hourly, or per-trip billing and submit requests. Backend overlap checks prevent double bookings.',
      icon: Lock,
    },
    {
      num: '03',
      title: 'Mutual Digital Agreement',
      body: 'Upon acceptance, FleetBridge generates a versioned commercial agreement PDF. Both owner and contractor must accept before confirmation and invoice issuance.',
      icon: FileCheck2,
    },
    {
      num: '04',
      title: 'Handover, Return & Maintenance Logs',
      body: 'Both parties acknowledge vehicle handover and return conditions with photo references and structured damage reporting connected directly to maintenance ledgers.',
      icon: ShieldCheck,
    },
    {
      num: '05',
      title: 'Direct UPI Verification & Cross-Owner Protection',
      body: 'Contractors pay owners directly and submit UTR references. If an invoice passes its due date and grace period unverified, platform-wide booking access is restricted until cleared.',
      icon: QrCode,
    },
  ];

  return (
    <PublicLayout darkHeader>
      <PageHero
        eyebrow="Platform Workflow"
        title="How FleetBridge Operates End-to-End"
        subtitle="Five structured stages that keep every tipper dispatch, agreement, handover, and direct UPI settlement verifiable."
      />
      <div className="max-w-[1040px] mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
        <div className="space-y-4">
          {steps.map(({ num, title, body, icon: Icon }) => (
            <div
              key={num}
              className="bg-white rounded-xl border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-start gap-4"
            >
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono text-sm font-bold text-[#EA580C] bg-orange-50 border border-orange-200 rounded-lg px-2.5 py-1">
                  {num}
                </span>
                <div className="rounded-lg bg-slate-100 p-2 text-[#10243A]">
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[#10243A]">{title}</h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{body}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="pt-2">
          <Link
            to="/marketplace"
            className="inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C] transition-colors"
          >
            <span>Explore Dumper Marketplace</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </PublicLayout>
  );
}

export function PricingPage() {
  const [plans, setPlans] = useState<
    Array<{
      id: string;
      name: string;
      monthly_price_paise: number;
      max_vehicles: number;
      max_projects: number;
      features: string[];
    }>
  >([]);

  useEffect(() => {
    apiRequest<{ plans: typeof plans }>('/api/pricing-plans')
      .then((res) => setPlans(res.plans || []))
      .catch(() => setPlans([]));
  }, []);

  return (
    <PublicLayout darkHeader>
      <PageHero
        eyebrow="SaaS Subscription Architecture"
        title="Transparent Fleet & Enterprise Plans"
        subtitle="Core marketplace, agreement, and direct UPI workflows run cleanly for independent owners and multi-site construction companies."
      />
      <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {plans.map((p, idx) => {
            const featured = idx === 1;
            return (
              <div
                key={p.id}
                className={`rounded-xl border p-6 flex flex-col bg-white ${
                  featured ? 'border-[#EA580C] ring-1 ring-[#EA580C]/20' : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-base font-bold text-[#10243A] font-display">{p.name}</div>
                  {featured && (
                    <span className="rounded-md bg-orange-50 border border-orange-200 px-2 py-0.5 text-[11px] font-semibold text-[#EA580C]">
                      Commercial Fleet
                    </span>
                  )}
                </div>
                <div className="mt-3 font-mono text-2xl font-bold tabular-nums text-[#10243A]">
                  {p.monthly_price_paise === 0
                    ? 'Free Tier'
                    : `${formatInr(p.monthly_price_paise)} / mo`}
                </div>
                <div className="mt-2 text-xs text-slate-500 font-mono">
                  Up to {p.max_vehicles} vehicles · {p.max_projects} active projects
                </div>
                <ul className="mt-5 space-y-2.5 text-sm text-slate-600 flex-1 border-t border-slate-100 pt-5">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <CheckCircle2 className="h-4 w-4 text-[#0F766E] shrink-0 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  to="/register"
                  className={`mt-6 block text-center rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${
                    featured
                      ? 'bg-[#EA580C] text-white hover:bg-[#C2410C]'
                      : 'bg-[#0B1726] text-white hover:bg-[#162C46]'
                  }`}
                >
                  Get Started
                </Link>
              </div>
            );
          })}
        </div>
      </div>
    </PublicLayout>
  );
}

export function ContactPage() {
  const { pushToast } = useToast();
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState('other');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [sent, setSent] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSent('');
    try {
      const res = await apiRequest<{ id: string; message: string }>('/api/support-tickets', {
        method: 'POST',
        body: { email, category, subject, description },
      });
      setSent(`${res.message} Ticket ID: ${res.id}`);
      pushToast({ tone: 'success', title: 'Support inquiry submitted', description: `Ticket ${res.id}` });
      setSubject('');
      setDescription('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <PublicLayout darkHeader>
      <PageHero
        eyebrow="Operations Desk"
        title="Contact FleetBridge Support"
        subtitle="Reach our team for compliance verification, payment dispute guidance, or enterprise fleet pilots."
      />
      <div className="max-w-[700px] mx-auto px-4 py-12">
        <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8">
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Your Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="fb-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Inquiry Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="fb-input bg-white"
              >
                <option value="other">Commercial Pilot / General</option>
                <option value="account_verification">Account Verification</option>
                <option value="payment_issue">Payment &amp; Accountability</option>
                <option value="technical_issue">Technical Support</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Subject</label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="fb-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Message</label>
              <textarea
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="fb-input"
              />
            </div>
            {error && <div className="text-xs text-[#DC2626]">{error}</div>}
            {sent && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-[#16A34A]">
                {sent}
              </div>
            )}
            <button
              type="submit"
              className="rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C] transition-colors"
            >
              Send Inquiry
            </button>
          </form>
        </div>
      </div>
    </PublicLayout>
  );
}

export function PrivacyPage() {
  return (
    <PublicLayout darkHeader>
      <PageHero eyebrow="Governance" title="Privacy Policy" />
      <div className="max-w-[820px] mx-auto px-4 py-12">
        <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
          <p>
            FleetBridge collects business profile details, vehicle compliance references, rental
            agreements, and verified payment records strictly to facilitate equipment rentals and
            enforce cross-owner payment accountability.
          </p>
          <p>
            Financial records are restricted to authorized transaction counterparties, company
            tenant administrators, and platform compliance personnel. Unverified accusations are
            never published as reliability ratings.
          </p>
        </div>
      </div>
    </PublicLayout>
  );
}

export function TermsPage() {
  return (
    <PublicLayout darkHeader>
      <PageHero eyebrow="Governance" title="Terms & Conditions" />
      <div className="max-w-[820px] mx-auto px-4 py-12">
        <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 space-y-4 text-sm text-slate-600 leading-relaxed">
          <p>
            <strong className="text-[#10243A]">1. Payment Accountability:</strong> Contractors with
            verified overdue invoices past the contractual grace period are restricted from
            initiating new bookings across FleetBridge until balances are verified paid, extended,
            or resolved through formal dispute review.
          </p>
          <p>
            <strong className="text-[#10243A]">2. Direct UPI Settlement:</strong> FleetBridge does
            not hold customer funds in an ordinary platform bank account. Direct UPI payments settle
            directly into the owner&apos;s registered account and require owner verification.
          </p>
          <p>
            <strong className="text-[#10243A]">3. Rental Agreements:</strong> Digital agreement
            PDFs are generated from configurable commercial templates and are not a substitute for
            jurisdiction-specific legal counsel.
          </p>
        </div>
      </div>
    </PublicLayout>
  );
}
