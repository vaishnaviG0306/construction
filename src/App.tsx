import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ToastProvider } from './context/ToastContext.tsx';
import { LandingPage } from './pages/public/LandingPage.tsx';
import { MarketplacePage } from './pages/public/MarketplacePage.tsx';
import { VehicleDetailPage } from './pages/public/VehicleDetailPage.tsx';
import { ForgotPasswordPage, LoginPage, RegisterPage } from './pages/public/AuthPages.tsx';
import {
  AboutPage,
  ContactPage,
  HowItWorksPage,
  PricingPage,
  PrivacyPage,
  TermsPage,
} from './pages/public/StaticPublicPages.tsx';
import { DashboardOverviewPage } from './pages/dashboard/DashboardOverviewPage.tsx';
import { OwnerFleetPage } from './pages/dashboard/OwnerFleetPage.tsx';
import { BookingsPage } from './pages/dashboard/BookingsPage.tsx';
import { ProjectsPage } from './pages/dashboard/ProjectsPage.tsx';
import { AgreementsPage } from './pages/dashboard/AgreementsPage.tsx';
import { InvoicesPaymentsPage } from './pages/dashboard/InvoicesPaymentsPage.tsx';
import { ContractorReliabilityPage } from './pages/dashboard/ContractorReliabilityPage.tsx';
import { MaintenancePage } from './pages/dashboard/MaintenancePage.tsx';
import { DisputesExtensionsPage } from './pages/dashboard/DisputesExtensionsPage.tsx';
import { NotificationsPage } from './pages/dashboard/NotificationsPage.tsx';
import { ProfileSettingsPage } from './pages/dashboard/ProfileSettingsPage.tsx';
import { CompanyWorkspacePage } from './pages/dashboard/CompanyWorkspacePage.tsx';
import { AdminPanelPage } from './pages/dashboard/AdminPanelPage.tsx';

function ProtectedRoute({
  children,
  roles,
}: {
  children: React.ReactNode;
  roles?: string[];
}) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
          {/* Public Pages */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/marketplace" element={<MarketplacePage />} />
          <Route path="/marketplace/:id" element={<VehicleDetailPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />

          {/* Protected Role Dashboards */}
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardOverviewPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/fleet"
            element={
              <ProtectedRoute roles={['dumper_owner', 'company_manager', 'admin']}>
                <OwnerFleetPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/bookings"
            element={
              <ProtectedRoute>
                <BookingsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/projects"
            element={
              <ProtectedRoute roles={['contractor', 'company_manager', 'admin']}>
                <ProjectsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/agreements"
            element={
              <ProtectedRoute>
                <AgreementsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/invoices"
            element={
              <ProtectedRoute>
                <InvoicesPaymentsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/contractors"
            element={
              <ProtectedRoute>
                <ContractorReliabilityPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/maintenance"
            element={
              <ProtectedRoute roles={['dumper_owner', 'company_manager', 'admin']}>
                <MaintenancePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/disputes"
            element={
              <ProtectedRoute>
                <DisputesExtensionsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/notifications"
            element={
              <ProtectedRoute>
                <NotificationsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/profile"
            element={
              <ProtectedRoute>
                <ProfileSettingsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/company"
            element={
              <ProtectedRoute roles={['company_manager', 'admin']}>
                <CompanyWorkspacePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/admin"
            element={
              <ProtectedRoute roles={['admin']}>
                <AdminPanelPage />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
    </ToastProvider>
  );
}
