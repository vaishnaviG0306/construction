import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, XCircle } from 'lucide-react';
import { getStatusTone, titleCase } from '../lib/format.ts';

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone = getStatusTone(status);
  const text = label || titleCase(status);

  let Icon = Clock;
  if (
    ['available', 'approved', 'active', 'verified', 'paid', 'completed', 'valid', 'lifted', 'resolved', 'resolved_contractor', 'resolved_owner', 'closed', 'confirmed'].includes(
      status
    )
  ) {
    Icon = CheckCircle2;
  } else if (['overdue', 'restricted', 'expired', 'suspended', 'disputed', 'open'].includes(status)) {
    Icon = ShieldAlert;
  } else if (['rejected', 'cancelled', 'failed'].includes(status)) {
    Icon = XCircle;
  } else if (['expiring_soon', 'under_maintenance', 'due'].includes(status)) {
    Icon = AlertTriangle;
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone.bg} ${tone.text} ${tone.border}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}
