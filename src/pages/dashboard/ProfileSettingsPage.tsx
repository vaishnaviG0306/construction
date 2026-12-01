import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { DashboardLayout } from '../../components/DashboardLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';

export function ProfileSettingsPage() {
  const { user, refreshMe } = useAuth();
  const { pushToast } = useToast();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [businessName, setBusinessName] = useState(user?.businessName || '');
  const [address, setAddress] = useState(user?.address || '');
  const [upiId, setUpiId] = useState('');
  const [upiDisplayName, setUpiDisplayName] = useState('');
  const [bankLast4, setBankLast4] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [error, setError] = useState('');

  // Support tickets
  const [tickets, setTickets] = useState<Array<Record<string, unknown>>>([]);
  const [ticketCat, setTicketCat] = useState('payment_issue');
  const [ticketSubj, setTicketSubj] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');

  const loadProfileAndTickets = useCallback(async () => {
    try {
      const [me, tkt] = await Promise.all([
        apiRequest<{
          ownerProfile: Record<string, unknown> | null;
          contractorProfile: Record<string, unknown> | null;
        }>('/api/auth/me'),
        apiRequest<{ tickets: Array<Record<string, unknown>> }>('/api/support-tickets'),
      ]);
      if (me.ownerProfile) {
        setUpiId(String(me.ownerProfile.upi_id || ''));
        setUpiDisplayName(String(me.ownerProfile.upi_display_name || ''));
        setBankLast4(String(me.ownerProfile.bank_last4 || ''));
        setGstNumber(String(me.ownerProfile.gst_number || ''));
      } else if (me.contractorProfile) {
        setGstNumber(String(me.contractorProfile.gst_number || ''));
      }
      setTickets(tkt.tickets || []);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    loadProfileAndTickets();
  }, [loadProfileAndTickets]);

  const saveProfile = async (submitForVerification: boolean) => {
    setError('');
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PATCH',
        body: {
          name,
          phone,
          businessName,
          address,
          gstNumber,
          upiId,
          upiDisplayName,
          bankLast4,
          submitForVerification,
        },
      });
      await refreshMe();
      pushToast({
        tone: 'success',
        title: submitForVerification ? 'Verification submitted' : 'Profile updated',
        description: submitForVerification
          ? 'Your business verification package is queued for review.'
          : 'Business identity & settlement settings saved.',
      });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const submitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/support-tickets', {
        method: 'POST',
        body: { category: ticketCat, subject: ticketSubj, description: ticketDesc },
      });
      setTicketSubj('');
      setTicketDesc('');
      pushToast({ tone: 'success', title: 'Support ticket submitted' });
      await loadProfileAndTickets();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const isOwner = user?.role === 'dumper_owner' || user?.role === 'company_manager';

  return (
    <DashboardLayout
      title="Business Profile, UPI Settings & Support"
      breadcrumb="Account Settings"
    >
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {/* Completion Bar */}
      {user && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#10243A]">
              <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
              <span>
                Profile Completion:{' '}
                <span className="font-mono tabular-nums">{user.profileCompletion}%</span>
              </span>
            </div>
            <div className="w-64 h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-[#EA580C] rounded-full transition-all"
                style={{ width: `${user.profileCompletion}%` }}
              />
            </div>
          </div>
          <StatusBadge status={user.verificationStatus} />
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
        <h2 className="font-display text-lg font-bold text-[#10243A]">
          Business Identity &amp; Settlement Details
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="fb-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Phone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="fb-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Business Name
            </label>
            <input
              type="text"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="fb-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">GSTIN</label>
            <input
              type="text"
              value={gstNumber}
              onChange={(e) => setGstNumber(e.target.value)}
              className="fb-input font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Registered Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="fb-input"
            />
          </div>
        </div>

        {isOwner && (
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="text-sm font-bold text-[#10243A]">
              Direct UPI Receiving Configuration
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Owner UPI ID
                </label>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="yourfleet@okaxis"
                  className="fb-input font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Account Holder Display Name
                </label>
                <input
                  type="text"
                  value={upiDisplayName}
                  onChange={(e) => setUpiDisplayName(e.target.value)}
                  className="fb-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Settlement Bank Last 4 Digits
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={bankLast4}
                  onChange={(e) => setBankLast4(e.target.value)}
                  className="fb-input font-mono"
                />
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => saveProfile(false)}
            className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors"
          >
            Save Profile Changes
          </button>
          {user && user.verificationStatus !== 'approved' && user.role !== 'admin' && (
            <button
              type="button"
              onClick={() => saveProfile(true)}
              className="rounded-lg bg-[#0B1726] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162C46] transition-colors"
            >
              Submit for Verification Review
            </button>
          )}
        </div>
      </div>

      {/* Support Tickets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={submitTicket}
          className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 space-y-3"
        >
          <h2 className="font-display text-base font-bold text-[#10243A]">Open Support Ticket</h2>
          <select
            value={ticketCat}
            onChange={(e) => setTicketCat(e.target.value)}
            className="fb-input bg-white"
          >
            <option value="payment_issue">Payment Issue</option>
            <option value="booking_issue">Booking Issue</option>
            <option value="vehicle_damage">Vehicle Damage</option>
            <option value="agreement_issue">Agreement Issue</option>
            <option value="account_verification">Account Verification</option>
            <option value="technical_issue">Technical Issue</option>
            <option value="other">Other</option>
          </select>
          <input
            type="text"
            required
            placeholder="Ticket Subject"
            value={ticketSubj}
            onChange={(e) => setTicketSubj(e.target.value)}
            className="fb-input"
          />
          <textarea
            rows={3}
            required
            placeholder="Describe your issue..."
            value={ticketDesc}
            onChange={(e) => setTicketDesc(e.target.value)}
            className="fb-input"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#0B1726] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162C46] transition-colors"
          >
            Submit Support Ticket
          </button>
        </form>

        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6">
          <h2 className="font-display text-base font-bold text-[#10243A] mb-3">
            Support Ticket History
          </h2>
          {tickets.length === 0 ? (
            <p className="text-sm text-slate-600">No support tickets submitted.</p>
          ) : (
            <div className="space-y-3">
              {tickets.map((t) => (
                <div
                  key={String(t.id)}
                  className="rounded-lg border border-slate-200 p-3.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#10243A]">{String(t.subject)}</span>
                    <StatusBadge status={String(t.status)} />
                  </div>
                  <p className="text-slate-600">{String(t.description)}</p>
                  {Boolean(t.admin_response) && (
                    <div className="text-[#0F766E] font-medium pt-1">
                      Admin Response: {String(t.admin_response)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
