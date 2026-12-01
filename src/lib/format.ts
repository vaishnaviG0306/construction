export function formatInr(paise: number | undefined | null): string {
  const amount = Number(paise || 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function titleCase(str: string): string {
  return str
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getStatusTone(status: string): {
  bg: string;
  text: string;
  border: string;
} {
  switch (status) {
    case 'available':
    case 'approved':
    case 'active':
    case 'verified':
    case 'paid':
    case 'completed':
    case 'valid':
    case 'lifted':
    case 'resolved':
    case 'resolved_contractor':
    case 'resolved_owner':
    case 'closed':
      return {
        bg: 'bg-emerald-50',
        text: 'text-[#16A34A]',
        border: 'border-emerald-200',
      };
    case 'pending_verification':
    case 'pending':
    case 'due':
    case 'partially_paid':
    case 'submitted':
    case 'requested':
    case 'under_negotiation':
    case 'agreement_pending':
    case 'partially_accepted':
    case 'expiring_soon':
    case 'under_maintenance':
    case 'under_review':
    case 'in_progress':
    case 'booked':
      return {
        bg: 'bg-amber-50',
        text: 'text-[#D97706]',
        border: 'border-amber-200',
      };
    case 'overdue':
    case 'restricted':
    case 'rejected':
    case 'disputed':
    case 'expired':
    case 'suspended':
    case 'cancelled':
    case 'open':
      return {
        bg: 'bg-red-50',
        text: 'text-[#DC2626]',
        border: 'border-red-200',
      };
    case 'confirmed':
    case 'currently_rented':
    case 'overridden':
      return {
        bg: 'bg-blue-50',
        text: 'text-[#2563EB]',
        border: 'border-blue-200',
      };
    default:
      return {
        bg: 'bg-slate-100',
        text: 'text-slate-700',
        border: 'border-slate-200',
      };
  }
}
