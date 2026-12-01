import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ContractorReliabilityDTO,
  InvoiceStatus,
  RestrictionBannerInfo,
  VerificationStatus,
} from '../../shared/types.ts';

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIso(dateStr: string, days: number): string {
  const dt = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function notifyOnce(
  db: DatabaseSync,
  params: {
    userId: string;
    eventType: string;
    eventKey: string;
    title: string;
    message: string;
    linkPath?: string;
    channel?: 'in_app' | 'email_queued' | 'sms_queued';
  }
): void {
  const id = `ntf_${crypto.randomUUID().slice(0, 12)}`;
  db.prepare(
    `INSERT OR IGNORE INTO notifications (id, user_id, event_type, event_key, title, message, link_path, is_read, channel, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    id,
    params.userId,
    params.eventType,
    params.eventKey,
    params.title,
    params.message,
    params.linkPath || '/dashboard',
    params.channel || 'in_app',
    new Date().toISOString()
  );
}

export function getPlatformSetting(db: DatabaseSync, key: string, fallback: string): string {
  const row = db.prepare(`SELECT value FROM platform_settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

export function reconcileInvoiceAndRestrictions(
  db: DatabaseSync,
  targetContractorId?: string,
  asOfDate?: string
): void {
  const today = asOfDate || todayIsoDate();
  const nowIso = new Date().toISOString();

  const invoices = (
    targetContractorId
      ? db.prepare(`SELECT * FROM invoices WHERE contractor_id = ?`).all(targetContractorId)
      : db.prepare(`SELECT * FROM invoices`).all()
  ) as Array<Record<string, unknown>>;

  const contractorIds = new Set<string>();
  if (targetContractorId) contractorIds.add(targetContractorId);

  for (const inv of invoices) {
    const contractorId = String(inv.contractor_id);
    contractorIds.add(contractorId);

    const invoiceId = String(inv.id);
    const totalDue = Number(inv.amount_paise) + Number(inv.late_fee_paise || 0);
    const paid = Number(inv.paid_paise || 0);
    const dueDate = String(inv.due_date).slice(0, 10);
    const graceDays = Number(inv.grace_period_days ?? 3);
    const graceEndDate = addDaysIso(dueDate, graceDays);

    const activeDispute = db
      .prepare(
        `SELECT id FROM payment_disputes WHERE invoice_id = ? AND status IN ('open','under_review') LIMIT 1`
      )
      .get(invoiceId) as { id: string } | undefined;

    let nextStatus: InvoiceStatus;
    if (paid >= totalDue) {
      nextStatus = 'paid';
    } else if (activeDispute) {
      nextStatus = 'disputed';
    } else if (today > graceEndDate) {
      nextStatus = 'overdue';
    } else if (today >= dueDate) {
      nextStatus = 'due';
    } else if (paid > 0) {
      nextStatus = 'partially_paid';
    } else {
      nextStatus = 'pending';
    }

    if (nextStatus !== inv.status || graceEndDate !== inv.grace_end_date) {
      db.prepare(
        `UPDATE invoices SET status = ?, grace_end_date = ?, updated_at = ? WHERE id = ?`
      ).run(nextStatus, graceEndDate, nowIso, invoiceId);
    }

    if (nextStatus === 'due') {
      notifyOnce(db, {
        userId: contractorId,
        eventType: 'payment_due',
        eventKey: `payment_due_${invoiceId}`,
        title: `Invoice ${String(inv.invoice_number)} is due`,
        message: `Payment of ₹${((totalDue - paid) / 100).toLocaleString('en-IN')} is due on ${dueDate}. Grace period ends ${graceEndDate}.`,
        linkPath: '/dashboard/invoices',
      });
    } else if (nextStatus === 'overdue') {
      notifyOnce(db, {
        userId: contractorId,
        eventType: 'final_overdue_reminder',
        eventKey: `overdue_${invoiceId}`,
        title: `Invoice ${String(inv.invoice_number)} is overdue`,
        message: `Grace period ended on ${graceEndDate}. Outstanding dues restrict new dumper bookings across FleetBridge until verified.`,
        linkPath: '/dashboard/invoices',
      });
    }
  }

  for (const cId of contractorIds) {
    const overdueRows = db
      .prepare(
        `SELECT i.id, i.invoice_number, i.amount_paise, i.late_fee_paise, i.paid_paise, i.due_date, i.grace_end_date,
                u.name AS owner_name, COALESCE(op.business_name, u.business_name, u.name) AS owner_business
         FROM invoices i
         JOIN users u ON u.id = i.owner_id
         LEFT JOIN owner_profiles op ON op.user_id = u.id
         WHERE i.contractor_id = ? AND i.status = 'overdue'`
      )
      .all(cId) as Array<Record<string, unknown>>;

    // Only enforce if there is at least one qualifying overdue invoice not covered by a post-invoice override
    const qualifyingOverdue = overdueRows.filter((row) => {
      const invId = String(row.id);
      const overriddenForInvoice = db
        .prepare(
          `SELECT id FROM account_restrictions
           WHERE contractor_id = ? AND triggered_by_invoice_id = ? AND status = 'overridden' LIMIT 1`
        )
        .get(cId, invId);
      return !overriddenForInvoice;
    });

    if (qualifyingOverdue.length > 0) {
      const primary = qualifyingOverdue[0];
      const totalOverduePaise = qualifyingOverdue.reduce(
        (sum, r) => sum + (Number(r.amount_paise) + Number(r.late_fee_paise || 0) - Number(r.paid_paise || 0)),
        0
      );
      const reason = `Overdue invoice ${String(primary.invoice_number)} with ${String(
        primary.owner_business
      )} (Total overdue: ₹${(totalOverduePaise / 100).toLocaleString('en-IN')})`;

      const existingActive = db
        .prepare(
          `SELECT id FROM account_restrictions WHERE contractor_id = ? AND status = 'active' LIMIT 1`
        )
        .get(cId) as { id: string } | undefined;

      if (!existingActive) {
        db.prepare(
          `INSERT INTO account_restrictions (id, contractor_id, triggered_by_invoice_id, reason, status, activated_at)
           VALUES (?, ?, ?, ?, 'active', ?)`
        ).run(`rst_${crypto.randomUUID().slice(0, 12)}`, cId, String(primary.id), reason, nowIso);
      } else {
        db.prepare(
          `UPDATE account_restrictions SET reason = ?, triggered_by_invoice_id = ? WHERE id = ?`
        ).run(reason, String(primary.id), existingActive.id);
      }

      db.prepare(
        `UPDATE contractor_profiles SET is_restricted = 1, restriction_reason = ? WHERE user_id = ?`
      ).run(reason, cId);

      notifyOnce(db, {
        userId: cId,
        eventType: 'booking_restriction_activated',
        eventKey: `restriction_active_${String(primary.id)}`,
        title: 'New Booking Access Restricted',
        message: `${reason}. Existing contracts remain accessible, but new bookings across all owners are paused until payment is verified.`,
        linkPath: '/dashboard/invoices',
      });
    } else if (qualifyingOverdue.length === 0) {
      const activeInvoiceRows = db
        .prepare(
          `SELECT id FROM account_restrictions WHERE contractor_id = ? AND status = 'active' AND triggered_by_invoice_id IS NOT NULL`
        )
        .all(cId) as Array<{ id: string }>;

      if (activeInvoiceRows.length > 0) {
        db.prepare(
          `UPDATE account_restrictions SET status = 'lifted', lifted_at = ?
           WHERE contractor_id = ? AND status = 'active' AND triggered_by_invoice_id IS NOT NULL`
        ).run(nowIso, cId);
      }

      const remainingManualHold = db
        .prepare(
          `SELECT id, reason FROM account_restrictions WHERE contractor_id = ? AND status = 'active' ORDER BY activated_at DESC LIMIT 1`
        )
        .get(cId) as { id: string; reason: string } | undefined;

      if (remainingManualHold) {
        db.prepare(
          `UPDATE contractor_profiles SET is_restricted = 1, restriction_reason = ? WHERE user_id = ?`
        ).run(remainingManualHold.reason, cId);
      } else {
        db.prepare(
          `UPDATE contractor_profiles SET is_restricted = 0, restriction_reason = NULL WHERE user_id = ?`
        ).run(cId);

        if (activeInvoiceRows.length > 0) {
          notifyOnce(db, {
            userId: cId,
            eventType: 'restriction_lifted',
            eventKey: `restriction_lifted_${nowIso.slice(0, 10)}_${activeInvoiceRows[0].id}`,
            title: 'Booking Access Restored',
            message: 'All qualifying overdue balances have been verified. You can now request dumpers across FleetBridge.',
            linkPath: '/marketplace',
          });
        }
      }
    }
  }
}

export function getContractorRestrictionBanner(
  db: DatabaseSync,
  contractorId: string
): RestrictionBannerInfo {
  reconcileInvoiceAndRestrictions(db, contractorId);

  const profile = db
    .prepare(`SELECT is_restricted, restriction_reason FROM contractor_profiles WHERE user_id = ?`)
    .get(contractorId) as { is_restricted: number; restriction_reason: string | null } | undefined;

  const activeRestriction = db
    .prepare(
      `SELECT reason FROM account_restrictions WHERE contractor_id = ? AND status = 'active' ORDER BY activated_at DESC LIMIT 1`
    )
    .get(contractorId) as { reason: string } | undefined;

  const overdueRows = db
    .prepare(
      `SELECT i.id, i.invoice_number, i.amount_paise, i.late_fee_paise, i.paid_paise, i.due_date, i.grace_end_date, i.status,
              u.name AS owner_name, COALESCE(op.business_name, u.business_name, u.name) AS owner_business_name
       FROM invoices i
       JOIN users u ON u.id = i.owner_id
       LEFT JOIN owner_profiles op ON op.user_id = u.id
       WHERE i.contractor_id = ? AND i.status = 'overdue'
       ORDER BY i.due_date ASC`
    )
    .all(contractorId) as Array<Record<string, unknown>>;

  const overdueInvoices = overdueRows.map((r) => ({
    id: String(r.id),
    invoiceNumber: String(r.invoice_number),
    ownerName: String(r.owner_name),
    ownerBusinessName: String(r.owner_business_name),
    outstandingPaise:
      Number(r.amount_paise) + Number(r.late_fee_paise || 0) - Number(r.paid_paise || 0),
    dueDate: String(r.due_date),
    graceEndDate: String(r.grace_end_date),
    status: r.status as InvoiceStatus,
  }));

  const totalOverduePaise = overdueInvoices.reduce((s, x) => s + x.outstandingPaise, 0);
  const isRestricted = Boolean(activeRestriction) || Number(profile?.is_restricted || 0) === 1;

  return {
    isRestricted,
    reason: activeRestriction?.reason || profile?.restriction_reason || null,
    overdueInvoices,
    totalOverduePaise,
    stepsToResolve: isRestricted
      ? [
          'Review each overdue invoice listed below and settle the full outstanding balance directly via UPI or approved payment gateway.',
          'Submit your UTR/transaction reference and supporting receipt on the Invoices page.',
          'Once the dumper owner verifies receipt in their bank/UPI account (or an admin resolves a dispute/extension), booking access is automatically restored across all owners.',
        ]
      : [],
  };
}

export function assertContractorEligibleForBooking(
  db: DatabaseSync,
  contractorId: string
): { allowed: true } | { allowed: false; code: string; message: string; banner: RestrictionBannerInfo } {
  const user = db
    .prepare(`SELECT id, phone, verification_status, status FROM users WHERE id = ?`)
    .get(contractorId) as
    | { id: string; phone: string; verification_status: string; status: string }
    | undefined;

  if (!user) {
    return {
      allowed: false,
      code: 'USER_NOT_FOUND',
      message: 'Contractor account not found.',
      banner: { isRestricted: false, reason: null, overdueInvoices: [], totalOverduePaise: 0, stepsToResolve: [] },
    };
  }

  if (user.status === 'suspended') {
    return {
      allowed: false,
      code: 'ACCOUNT_SUSPENDED',
      message: 'Account is suspended.',
      banner: { isRestricted: true, reason: 'Account suspended', overdueInvoices: [], totalOverduePaise: 0, stepsToResolve: [] },
    };
  }

  if (user.verification_status !== 'approved') {
    return {
      allowed: false,
      code: 'VERIFICATION_REQUIRED',
      message: 'Business verification must be approved before creating rental bookings.',
      banner: { isRestricted: false, reason: null, overdueInvoices: [], totalOverduePaise: 0, stepsToResolve: [] },
    };
  }

  const banner = getContractorRestrictionBanner(db, contractorId);
  if (banner.isRestricted) {
    return {
      allowed: false,
      code: 'PAYMENT_RESTRICTION_ACTIVE',
      message:
        banner.reason ||
        'Booking access is restricted across FleetBridge due to an unresolved overdue invoice.',
      banner,
    };
  }

  // Anti-duplicate-account safeguard: check if another contractor account with same phone or GSTIN is actively restricted
  const contractorProfile = db
    .prepare(`SELECT gst_number FROM contractor_profiles WHERE user_id = ?`)
    .get(contractorId) as { gst_number: string | null } | undefined;

  const linkedRestricted = db
    .prepare(
      `SELECT u.id, cp.restriction_reason
       FROM users u
       JOIN contractor_profiles cp ON cp.user_id = u.id
       WHERE u.id != ? AND cp.is_restricted = 1
         AND (u.phone = ? OR (? IS NOT NULL AND ? != '' AND cp.gst_number = ?))
       LIMIT 1`
    )
    .get(
      contractorId,
      user.phone,
      contractorProfile?.gst_number || null,
      contractorProfile?.gst_number || null,
      contractorProfile?.gst_number || null
    ) as { id: string; restriction_reason: string | null } | undefined;

  if (linkedRestricted) {
    return {
      allowed: false,
      code: 'PAYMENT_RESTRICTION_LINKED_ACCOUNT',
      message:
        'A linked contractor entity sharing verified business identifiers has an active overdue payment restriction.',
      banner: {
        isRestricted: true,
        reason: linkedRestricted.restriction_reason || 'Linked business entity has unresolved overdue invoices.',
        overdueInvoices: [],
        totalOverduePaise: 0,
        stepsToResolve: ['Clear overdue balances on the linked business account or contact FleetBridge Support.'],
      },
    };
  }

  return { allowed: true };
}

export function checkVehicleAvailability(
  db: DatabaseSync,
  vehicleId: string,
  startDate: string,
  endDate: string,
  excludeBookingId?: string
): { available: boolean; reason?: string } {
  const vehicle = db
    .prepare(`SELECT id, registration_number, status, listing_verified FROM vehicles WHERE id = ?`)
    .get(vehicleId) as
    | { id: string; registration_number: string; status: string; listing_verified: number }
    | undefined;

  if (!vehicle) {
    return { available: false, reason: 'Vehicle not found.' };
  }
  if (
    vehicle.status === 'under_maintenance' ||
    vehicle.status === 'temporarily_unavailable' ||
    vehicle.status === 'suspended'
  ) {
    return {
      available: false,
      reason: `Vehicle ${vehicle.registration_number} is currently ${vehicle.status.replace(/_/g, ' ')}.`,
    };
  }

  // Check expired mandatory documents (RC, insurance, fitness)
  const today = todayIsoDate();
  const expiredDoc = db
    .prepare(
      `SELECT doc_type, expiry_date FROM vehicle_documents
       WHERE vehicle_id = ? AND doc_type IN ('rc','insurance','fitness') AND (status = 'expired' OR expiry_date < ?)
       LIMIT 1`
    )
    .get(vehicleId, today) as { doc_type: string; expiry_date: string } | undefined;

  if (expiredDoc) {
    return {
      available: false,
      reason: `Vehicle ${vehicle.registration_number} has an expired ${expiredDoc.doc_type.toUpperCase()} document (expired ${expiredDoc.expiry_date}).`,
    };
  }

  // Check overlapping confirmed/active/accepted/agreement_pending bookings
  const overlapQuery = excludeBookingId
    ? `SELECT b.booking_code, b.start_date, b.end_date
       FROM booking_items bi
       JOIN bookings b ON b.id = bi.booking_id
       WHERE bi.vehicle_id = ?
         AND b.id != ?
         AND b.status IN ('accepted','agreement_pending','confirmed','active')
         AND NOT (b.end_date < ? OR b.start_date > ?)
       LIMIT 1`
    : `SELECT b.booking_code, b.start_date, b.end_date
       FROM booking_items bi
       JOIN bookings b ON b.id = bi.booking_id
       WHERE bi.vehicle_id = ?
         AND b.status IN ('accepted','agreement_pending','confirmed','active')
         AND NOT (b.end_date < ? OR b.start_date > ?)
       LIMIT 1`;

  const conflict = (
    excludeBookingId
      ? db.prepare(overlapQuery).get(vehicleId, excludeBookingId, startDate, endDate)
      : db.prepare(overlapQuery).get(vehicleId, startDate, endDate)
  ) as { booking_code: string; start_date: string; end_date: string } | undefined;

  if (conflict) {
    return {
      available: false,
      reason: `Vehicle ${vehicle.registration_number} already has booking ${conflict.booking_code} from ${conflict.start_date} to ${conflict.end_date}.`,
    };
  }

  return { available: true };
}

export function computeContractorReliability(
  db: DatabaseSync,
  contractorId: string
): ContractorReliabilityDTO | null {
  reconcileInvoiceAndRestrictions(db, contractorId);

  const row = db
    .prepare(
      `SELECT u.id, u.name, COALESCE(cp.business_name, u.business_name) AS business_name,
              u.verification_status, COALESCE(cp.is_restricted, 0) AS is_restricted, cp.restriction_reason
       FROM users u
       LEFT JOIN contractor_profiles cp ON cp.user_id = u.id
       WHERE u.id = ?`
    )
    .get(contractorId) as Record<string, unknown> | undefined;

  if (!row) return null;

  const completedRentals = Number(
    (
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM bookings WHERE contractor_id = ? AND status = 'completed'`)
        .get(contractorId) as { cnt: number }
    ).cnt
  );

  const invoices = db
    .prepare(`SELECT * FROM invoices WHERE contractor_id = ?`)
    .all(contractorId) as Array<Record<string, unknown>>;

  let verifiedInvoices = 0;
  let onTimePayments = 0;
  let delayedPayments = 0;
  let outstandingBalancePaise = 0;
  let overdueBalancePaise = 0;

  for (const inv of invoices) {
    const totalDue = Number(inv.amount_paise) + Number(inv.late_fee_paise || 0);
    const paid = Number(inv.paid_paise || 0);
    const remaining = Math.max(0, totalDue - paid);
    outstandingBalancePaise += remaining;

    if (inv.status === 'overdue') {
      overdueBalancePaise += remaining;
      delayedPayments += 1;
    } else if (inv.status === 'paid') {
      verifiedInvoices += 1;
      const verifiedPayment = db
        .prepare(
          `SELECT verified_at FROM payments WHERE invoice_id = ? AND status IN ('verified','paid') ORDER BY verified_at DESC LIMIT 1`
        )
        .get(String(inv.id)) as { verified_at: string | null } | undefined;
      const paidDate = verifiedPayment?.verified_at
        ? verifiedPayment.verified_at.slice(0, 10)
        : String(inv.updated_at).slice(0, 10);
      if (paidDate <= String(inv.grace_end_date)) {
        onTimePayments += 1;
      } else {
        delayedPayments += 1;
      }
    }
  }

  const activeRestrictionsCount = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM account_restrictions WHERE contractor_id = ? AND status = 'active'`
        )
        .get(contractorId) as { cnt: number }
    ).cnt
  );

  const resolvedDisputesCount = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM payment_disputes WHERE (raised_by = ? OR against_user_id = ?) AND status IN ('resolved_contractor','resolved_owner','closed')`
        )
        .get(contractorId, contractorId) as { cnt: number }
    ).cnt
  );

  const openDisputesCount = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM payment_disputes WHERE (raised_by = ? OR against_user_id = ?) AND status IN ('open','under_review')`
        )
        .get(contractorId, contractorId) as { cnt: number }
    ).cnt
  );

  const isRestricted = Number(row.is_restricted) === 1 || activeRestrictionsCount > 0;
  let reliabilityTier: ContractorReliabilityDTO['reliabilityTier'] = 'New Account';
  if (isRestricted) {
    reliabilityTier = 'Restricted — Overdue Dues';
  } else if (verifiedInvoices >= 1 && delayedPayments === 0) {
    reliabilityTier = 'Verified Strong';
  } else if (verifiedInvoices >= 1 || delayedPayments > 0) {
    reliabilityTier = 'Moderate / Watch';
  }

  return {
    contractorId: String(row.id),
    contractorName: String(row.name),
    businessName: String(row.business_name || row.name),
    verificationStatus: row.verification_status as VerificationStatus,
    totalCompletedRentals: completedRentals,
    totalVerifiedInvoices: verifiedInvoices,
    onTimePayments,
    delayedPayments,
    outstandingBalancePaise,
    overdueBalancePaise,
    activeRestrictionsCount,
    isRestricted,
    restrictionReason: row.restriction_reason ? String(row.restriction_reason) : null,
    resolvedDisputesCount,
    openDisputesCount,
    reliabilityTier,
  };
}
