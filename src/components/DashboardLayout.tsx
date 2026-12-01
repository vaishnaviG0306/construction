import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertOctagon,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  ChevronDown,
  CreditCard,
  FileCheck2,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Truck,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { titleCase } from '../lib/format.ts';
import { FleetBridgeLogo } from './ui/DesignPrimitives.tsx';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export function DashboardLayout({
  title,
  breadcrumb,
  actions,
  children,
}: {
  title: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { user, unreadNotifications, restrictionBanner, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  if (!user) return null;

  const ownerNav: NavItem[] = [
    { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
    { to: '/dashboard/fleet', label: 'My Dumpers', icon: Truck },
    { to: '/dashboard/bookings', label: 'Bookings', icon: CalendarClock },
    { to: '/dashboard/agreements', label: 'Rental Agreements', icon: FileCheck2 },
    { to: '/dashboard/invoices', label: 'Invoices & Payments', icon: CreditCard },
    { to: '/dashboard/contractors', label: 'Contractor Records', icon: UserCheck },
    { to: '/dashboard/maintenance', label: 'Maintenance', icon: Wrench },
    { to: '/dashboard/disputes', label: 'Disputes & Extensions', icon: AlertOctagon },
    { to: '/dashboard/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { to: '/dashboard/profile', label: 'Business Profile', icon: Settings },
  ];

  const contractorNav: NavItem[] = [
    { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
    { to: '/marketplace', label: 'Find Dumpers', icon: Search },
    { to: '/dashboard/bookings', label: 'My Bookings', icon: CalendarClock },
    { to: '/dashboard/projects', label: 'My Projects', icon: FolderKanban },
    { to: '/dashboard/agreements', label: 'Rental Agreements', icon: FileCheck2 },
    { to: '/dashboard/invoices', label: 'Invoices & Payments', icon: FileText },
    { to: '/dashboard/contractors', label: 'Payment Reliability', icon: ShieldCheck },
    { to: '/dashboard/disputes', label: 'Disputes & Extensions', icon: AlertOctagon },
    { to: '/dashboard/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { to: '/dashboard/profile', label: 'Business Profile', icon: Settings },
  ];

  const companyNav: NavItem[] = [
    { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
    { to: '/dashboard/company', label: 'Company Workspace', icon: Building2 },
    { to: '/dashboard/fleet', label: 'Company Fleet', icon: Truck },
    { to: '/dashboard/projects', label: 'Projects', icon: FolderKanban },
    { to: '/dashboard/bookings', label: 'Bookings', icon: CalendarClock },
    { to: '/dashboard/agreements', label: 'Agreements', icon: FileCheck2 },
    { to: '/dashboard/invoices', label: 'Invoices & Payments', icon: CreditCard },
    { to: '/dashboard/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { to: '/dashboard/profile', label: 'Profile & Support', icon: Settings },
  ];

  const adminNav: NavItem[] = [
    { to: '/dashboard', label: 'Overview & Analytics', icon: BarChart3 },
    { to: '/dashboard/admin', label: 'Admin & Audit Desk', icon: ShieldCheck },
    { to: '/dashboard/fleet', label: 'Vehicle Listings', icon: Truck },
    { to: '/dashboard/bookings', label: 'All Bookings', icon: CalendarClock },
    { to: '/dashboard/agreements', label: 'Agreements', icon: FileCheck2 },
    { to: '/dashboard/invoices', label: 'Invoices & Payments', icon: CreditCard },
    { to: '/dashboard/contractors', label: 'Contractor Reliability', icon: UserCheck },
    { to: '/dashboard/disputes', label: 'Disputes & Extensions', icon: AlertOctagon },
    { to: '/dashboard/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { to: '/dashboard/profile', label: 'Support & Settings', icon: Settings },
  ];

  const navItems =
    user.role === 'admin'
      ? adminNav
      : user.role === 'dumper_owner'
      ? ownerNav
      : user.role === 'company_manager'
      ? companyNav
      : contractorNav;

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const initials = (user.name || 'FB')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0B1726] text-slate-200">
      <div className="flex items-center justify-between px-5 h-16 border-b border-white/10">
        <Link to="/" aria-label="FleetBridge Home">
          <FleetBridgeLogo dark size="sm" />
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded text-slate-400 hover:text-white"
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="px-4 py-4 border-b border-white/10">
        <div className="rounded-lg bg-white/5 border border-white/10 px-3.5 py-2.5">
          <div className="text-xs font-semibold text-white truncate">
            {user.businessName || user.name}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400 truncate">
            {titleCase(user.role)} · {titleCase(user.verificationStatus)}
          </div>
          {user.role === 'contractor' && restrictionBanner?.isRestricted && (
            <Link
              to="/dashboard/invoices"
              className="mt-2 flex items-center gap-1.5 rounded bg-red-500/15 border border-red-400/30 px-2 py-1 text-[11px] font-medium text-red-200 hover:bg-red-500/25"
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-300" />
              <span className="truncate">Booking Restricted</span>
            </Link>
          )}
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {navItems.map((item) => {
          const active = location.pathname === item.to;
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setSidebarOpen(false)}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'bg-[#EA580C] text-white shadow-sm'
                  : 'text-slate-300 hover:bg-white/8 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`ml-2 rounded px-1.5 py-0.5 text-[11px] font-mono tabular-nums ${
                    active ? 'bg-white/25 text-white' : 'bg-[#EA580C]/20 text-[#FB923C]'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10 space-y-1">
        <Link
          to="/marketplace"
          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/8 hover:text-white transition-colors"
        >
          <Search className="h-4 w-4" />
          <span>Public Marketplace</span>
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-red-950/60 hover:text-red-200 transition-colors"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F6F9] text-[#111827]">
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 shrink-0 h-full shadow-2xl">{sidebarContent}</div>
          <div className="flex-1 bg-[#0B1726]/60" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-500 truncate">
                {breadcrumb || `FleetBridge / ${titleCase(user.role)}`}
              </div>
              <h1 className="font-display text-base sm:text-lg font-bold text-[#10243A] truncate">
                {title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {actions}

            <Link
              to="/dashboard/notifications"
              className="relative p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-[#10243A] transition-colors"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 rounded bg-[#EA580C] px-1 text-[10px] font-mono font-bold text-white tabular-nums">
                  {unreadNotifications}
                </span>
              )}
            </Link>

            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#10243A] hover:bg-slate-50 transition-colors"
                aria-expanded={profileMenuOpen}
                aria-label="Account menu"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#10243A] font-mono text-[11px] font-bold text-white">
                  {initials}
                </span>
                <span className="hidden sm:inline max-w-[120px] truncate">{user.name}</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {profileMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setProfileMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg z-40 text-xs">
                    <div className="px-3 py-2 border-b border-slate-100">
                      <div className="font-semibold text-[#10243A] truncate">{user.name}</div>
                      <div className="text-slate-500 truncate">{user.email}</div>
                    </div>
                    <Link
                      to="/dashboard/profile"
                      onClick={() => setProfileMenuOpen(false)}
                      className="mt-1 flex items-center gap-2 rounded-lg px-3 py-2 text-slate-700 hover:bg-slate-100"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>Profile &amp; Settlement Settings</span>
                    </Link>
                    <Link
                      to="/marketplace"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-slate-700 hover:bg-slate-100"
                    >
                      <Search className="h-3.5 w-3.5" />
                      <span>Equipment Marketplace</span>
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-[#DC2626] hover:bg-red-50"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto space-y-6">
          {children}
        </main>
      </div>
    </div>
  );
}
