import React, { createContext, useCallback, useContext, useState } from 'react';
import type { AuthUser, RestrictionBannerInfo } from '../../shared/types.ts';
import { apiRequest, setAuthToken } from '../lib/api.ts';

interface AuthContextValue {
  user: AuthUser | null;
  restrictionBanner: RestrictionBannerInfo | null;
  unreadNotifications: number;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (payload: {
    name: string;
    email: string;
    phone: string;
    password: string;
    role: 'dumper_owner' | 'contractor' | 'company_manager';
    businessName: string;
    address: string;
    gstNumber?: string;
    consentAccepted: boolean;
  }) => Promise<AuthUser>;
  logout: () => void;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [restrictionBanner, setRestrictionBanner] = useState<RestrictionBannerInfo | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(false);

  const refreshMe = useCallback(async () => {
    try {
      const data = await apiRequest<{
        user: AuthUser;
        restrictionBanner: RestrictionBannerInfo | null;
        unreadNotifications: number;
      }>('/api/auth/me');
      setUser(data.user);
      setRestrictionBanner(data.restrictionBanner);
      setUnreadNotifications(data.unreadNotifications || 0);
    } catch {
      // Keep current state if unauthenticated
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setLoading(true);
    try {
      const data = await apiRequest<{
        token: string;
        user: AuthUser;
        restrictionBanner?: RestrictionBannerInfo | null;
      }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setAuthToken(data.token);
      setUser(data.user);
      setRestrictionBanner(data.restrictionBanner || null);
      try {
        const me = await apiRequest<{ unreadNotifications: number }>('/api/auth/me');
        setUnreadNotifications(me.unreadNotifications || 0);
      } catch {
        setUnreadNotifications(0);
      }
      return data.user;
    } finally {
      setLoading(false);
    }
  }, []);

  const register = useCallback(
    async (payload: {
      name: string;
      email: string;
      phone: string;
      password: string;
      role: 'dumper_owner' | 'contractor' | 'company_manager';
      businessName: string;
      address: string;
      gstNumber?: string;
      consentAccepted: boolean;
    }) => {
      setLoading(true);
      try {
        const data = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/register', {
          method: 'POST',
          body: payload,
        });
        setAuthToken(data.token);
        setUser(data.user);
        setRestrictionBanner(null);
        setUnreadNotifications(1);
        return data.user;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setRestrictionBanner(null);
    setUnreadNotifications(0);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        restrictionBanner,
        unreadNotifications,
        loading,
        login,
        register,
        logout,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
