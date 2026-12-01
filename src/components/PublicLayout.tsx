import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { FleetBridgeLogo } from './ui/DesignPrimitives.tsx';

export function PublicLayout({
  children,
  darkHeader = false,
}: {
  children: React.ReactNode;
  darkHeader?: boolean;
}) {
  const { user } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const navLinks = [
    { to: '/marketplace', label: 'Marketplace' },
    { to: '/how-it-works', label: 'How It Works' },
    { to: '/#owners', label: 'For Owners' },
    { to: '/#contractors', label: 'For Contractors' },
    { to: '/pricing', label: 'Pricing' },
  ];

  const headerBg = darkHeader && !scrolled
    ? 'bg-[#0B1726]/95 border-white/10 text-white'
    : 'bg-white/95 border-slate-200 text-[#10243A]';

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-[#111827]">
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-md transition-colors duration-200 ${headerBg} ${
          scrolled ? 'shadow-sm' : ''
        }`}
      >
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <Link to="/" aria-label="FleetBridge Home" className="shrink-0">
            <FleetBridgeLogo dark={darkHeader && !scrolled} />
          </Link>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium">
            {navLinks.map((item) => {
              const isHash = item.to.includes('#');
              const active = !isHash && location.pathname === item.to;
              const linkStyle =
                darkHeader && !scrolled
                  ? active
                    ? 'text-[#FB923C] font-semibold'
                    : 'text-slate-300 hover:text-white'
                  : active
                  ? 'text-[#EA580C] font-semibold'
                  : 'text-slate-600 hover:text-[#10243A]';

              return isHash ? (
                <a
                  key={item.to}
                  href={item.to}
                  className={`whitespace-nowrap shrink-0 transition-colors ${linkStyle}`}
                >
                  {item.label}
                </a>
              ) : (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`whitespace-nowrap shrink-0 transition-colors ${linkStyle}`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {!user && (
              <Link
                to="/login"
                className={`hidden sm:inline-flex items-center px-3 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  darkHeader && !scrolled
                    ? 'text-slate-200 hover:text-white'
                    : 'text-slate-700 hover:text-[#10243A]'
                }`}
              >
                Sign In
              </Link>
            )}
            <Link
              to={user ? '/dashboard' : '/register'}
              className="hidden sm:inline-flex items-center justify-center rounded-lg bg-[#EA580C] px-4 py-2 text-sm font-semibold text-white hover:bg-[#C2410C] transition-colors whitespace-nowrap shrink-0 shadow-sm"
            >
              {user ? 'Open Dashboard' : 'Get Started'}
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className={`lg:hidden inline-flex items-center justify-center p-2 rounded-lg transition-colors ${
                darkHeader && !scrolled
                  ? 'text-slate-200 hover:bg-white/10'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white text-[#10243A] px-4 py-4 space-y-1.5 shadow-lg">
            {navLinks.map((item) =>
              item.to.includes('#') ? (
                <a
                  key={item.to}
                  href={item.to}
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  {item.label}
                </a>
              ) : (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  {item.label}
                </Link>
              )
            )}
            <div className="pt-2 border-t border-slate-200 flex flex-col gap-2">
              {!user && (
                <Link
                  to="/login"
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-lg border border-slate-300 px-3 py-2.5 text-center text-sm font-semibold text-[#10243A]"
                >
                  Sign In
                </Link>
              )}
              <Link
                to={user ? '/dashboard' : '/register'}
                onClick={() => setMobileOpen(false)}
                className="block rounded-lg bg-[#EA580C] px-3 py-2.5 text-center text-sm font-semibold text-white"
              >
                {user ? 'Open Dashboard' : 'Get Started'}
              </Link>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="bg-[#0B1726] text-slate-300 border-t border-slate-800">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-14">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
            <div className="md:col-span-5">
              <FleetBridgeLogo dark />
              <p className="mt-4 text-sm text-slate-400 max-w-md leading-relaxed">
                One intelligent platform connecting equipment owners, contractors, and construction
                companies with compliance-locked bookings, mutual digital agreements, and
                cross-owner payment accountability.
              </p>
            </div>
            <div className="md:col-span-2">
              <div className="text-xs font-semibold tracking-wide text-white mb-3">Platform</div>
              <ul className="space-y-2.5 text-sm text-slate-400">
                <li>
                  <Link to="/marketplace" className="hover:text-white transition-colors">
                    Equipment Marketplace
                  </Link>
                </li>
                <li>
                  <Link to="/how-it-works" className="hover:text-white transition-colors">
                    How It Works
                  </Link>
                </li>
                <li>
                  <Link to="/pricing" className="hover:text-white transition-colors">
                    Plans &amp; Pricing
                  </Link>
                </li>
                <li>
                  <Link to="/login" className="hover:text-white transition-colors">
                    Workspace Login
                  </Link>
                </li>
              </ul>
            </div>
            <div className="md:col-span-2">
              <div className="text-xs font-semibold tracking-wide text-white mb-3">Solutions</div>
              <ul className="space-y-2.5 text-sm text-slate-400">
                <li>
                  <Link to="/register?role=dumper_owner" className="hover:text-white transition-colors">
                    For Dumper Owners
                  </Link>
                </li>
                <li>
                  <Link to="/register?role=contractor" className="hover:text-white transition-colors">
                    For Contractors
                  </Link>
                </li>
                <li>
                  <Link to="/register?role=company_manager" className="hover:text-white transition-colors">
                    For Fleet Companies
                  </Link>
                </li>
              </ul>
            </div>
            <div className="md:col-span-3">
              <div className="text-xs font-semibold tracking-wide text-white mb-3">Company &amp; Legal</div>
              <ul className="space-y-2.5 text-sm text-slate-400">
                <li>
                  <Link to="/about" className="hover:text-white transition-colors">
                    About FleetBridge
                  </Link>
                </li>
                <li>
                  <Link to="/contact" className="hover:text-white transition-colors">
                    Contact Operations Desk
                  </Link>
                </li>
                <li>
                  <Link to="/privacy" className="hover:text-white transition-colors">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link to="/terms" className="hover:text-white transition-colors">
                    Terms &amp; Accountability Rules
                  </Link>
                </li>
              </ul>
            </div>
          </div>
          <div className="mt-12 pt-6 border-t border-slate-800/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
            <span>© {new Date().getFullYear()} FleetBridge Technologies. All rights reserved.</span>
            <span>
              Automated agreement templates require jurisdiction-specific legal review before
              commercial enforcement.
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
