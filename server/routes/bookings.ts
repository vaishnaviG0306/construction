import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import {
  type AuthedRequest,
  createRateLimiter,
  isValidIsoDate,
  logAudit,
  requireAuth,
  requireRole,
  safeText,
} from '../security.ts';
import {
  addDaysIso,
  assertContractorEligibleForBooking,
  checkVehicleAvailability,
  getPlatformSetting,
  notifyOnce,
  todayIsoDate,
} from '../services/accountability.ts';
import type { PricingModel } from '../../shared/types.ts';

function computeUnitRatePaise(vehicle: Record<string, unknown>, model: PricingModel): number {
  switch (model) {
    case 'monthly':
      return Number(vehicle.monthly_rate_paise);
    case 'hourly':
      return Number(vehicle.hourly_rate_paise);
    case 'per_trip':
      return Number(vehicle.trip_rate_paise);
    case 'per_km':
      return Number(vehicle.per_km_rate_paise);
    case 'daily':
    default:
      return Number(vehicle.daily_rate_paise);
  }
}

export function createBookingsRouter(db: DatabaseSync): Router {
  const router = Router();
  const bookingWriteLimiter = createRateLimiter(30, 60_000);

  // List bookings scoped strictly to caller's role & tenant
  router.get('/', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    let whereClause = '';
    const params: string[] = [];

    if (user.role === 'contractor') {
      whereClause = 'WHERE b.contractor_id = ?';
      params.push(user.id);
    } else if (user.role === 'dumper_owner') {
      whereClause = 'WHERE b.owner_id = ?';
      params.push(user.id);
    } else if (user.role === 'company_manager') {
      if (user.companyId) {
        whereClause = 'WHERE (b.company_id = ? OR b.contractor_id = ? OR b.owner_id = ?)';
        params.push(user.companyId, user.id, user.id);
      } else {
        whereClause = 'WHERE (b.contractor_id = ? OR b.owner_id = ?)';
        params.push(user.id, user.id);
      }
    }

    const rows = db
      .prepare(
        `SELECT b.*,
                c.name AS contractor_name, COALESCE(cp.business_name, c.business_name) AS contractor_business,
                o.name AS owner_name, COALESCE(op.business_name, o.business_name) AS owner_business,
                p.name AS project_name, p.site_location AS project_location,
                ra.id AS agreement_id, ra.agreement_number, ra.status AS agreement_status
         FROM bookings b
         JOIN users c ON c.id = b.contractor_id
         LEFT JOIN contractor_profiles cp ON cp.user_id = c.id
         JOIN users o ON o.id = b.owner_id
         LEFT JOIN owner_profiles op ON op.user_id = o.id
         LEFT JOIN projects p ON p.id = b.project_id
         LEFT JOIN rental_agreements ra ON ra.booking_id = b.id
         ${whereClause}
         ORDER BY b.created_at DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const bookings = rows.map((b) => {
      const items = db
        .prepare(
          `SELECT bi.*, v.registration_number, v.brand, v.model, v.dumper_type, v.location_city, v.image_url
           FROM booking_items bi
           JOIN vehicles v ON v.id = bi.vehicle_id
           WHERE bi.booking_id = ?`
        )
        .all(String(b.id));
      return { ...b, items };
    });

    res.json({ bookings });
  });

  // Create Booking Request (ENFORCES CROSS-OWNER PAYMENT RESTRICTION & OVERLAP LOCK)
  router.post(
    '/',
    bookingWriteLimiter,
    requireAuth(db),
    requireRole('contractor', 'company_manager', 'admin'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const eligibility = assertContractorEligibleForBooking(db, user.id);
      if (!eligibility.allowed) {
        res.status(403).json({
          error: eligibility.message,
          code: eligibility.code,
          restrictionBanner: eligibility.banner,
        });
        return;
      }

      const vehicleIds: string[] = Array.isArray(req.body?.vehicleIds)
        ? req.body.vehicleIds.map((v: unknown) => safeText(v, 64)).filter(Boolean)
        : req.body?.vehicleId
        ? [safeText(req.body.vehicleId, 64)]
        : [];
      const startDate = safeText(req.body?.startDate, 10);
      const endDate = safeText(req.body?.endDate, 10);
      const pricingModel = (safeText(req.body?.pricingModel, 20) || 'daily') as PricingModel;
      const quantity = Math.max(1, Math.min(3650, Math.floor(Number(req.body?.quantity || 1))));
      const additionalChargesPaise = Math.max(0, Math.round(Number(req.body?.additionalChargesInr || 0) * 100));
      const projectId = safeText(req.body?.projectId, 64) || null;
      const notes = safeText(req.body?.notes, 500);

      if (vehicleIds.length === 0) {
        res.status(400).json({ error: 'Select at least one dumper to request.' });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
        res.status(400).json({ error: 'Valid startDate and endDate (YYYY-MM-DD) are required.' });
        return;
      }
      if (!['daily', 'monthly', 'hourly', 'per_trip', 'per_km'].includes(pricingModel)) {
        res.status(400).json({ error: 'Invalid pricing model.' });
        return;
      }

      if (projectId) {
        const proj = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(projectId) as
          | Record<string, unknown>
          | undefined;
        if (!proj) {
          res.status(404).json({ error: 'Selected project not found.' });
          return;
        }
        const ownsProj =
          String(proj.contractor_id) === user.id ||
          (user.companyId && proj.company_id === user.companyId);
        if (!ownsProj && user.role !== 'admin') {
          res.status(403).json({ error: 'Cannot assign vehicles to another tenant project.' });
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const bookingId = `bkg_${crypto.randomUUID().slice(0, 10)}`;
      const bookingCode = `FB-${new Date().getUTCFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;

      db.exec('BEGIN IMMEDIATE');
      try {
        const uniqueVehicleIds = Array.from(new Set(vehicleIds));
        const vehicleRows: Array<Record<string, unknown>> = [];
        let ownerId: string | null = null;

        for (const vId of uniqueVehicleIds) {
          const vRow = db.prepare(`SELECT * FROM vehicles WHERE id = ?`).get(vId) as
            | Record<string, unknown>
            | undefined;
          if (!vRow) {
            db.exec('ROLLBACK');
            res.status(404).json({ error: `Vehicle ${vId} not found.` });
            return;
          }
          if (!ownerId) ownerId = String(vRow.owner_id);
          else if (String(vRow.owner_id) !== ownerId) {
            db.exec('ROLLBACK');
            res.status(400).json({
              error:
                'All dumpers inside a single booking request must belong to the same owner. Submit separate bookings per owner for the same project.',
            });
            return;
          }

          const avail = checkVehicleAvailability(db, vId, startDate, endDate);
          if (!avail.available) {
            db.exec('ROLLBACK');
            res.status(409).json({ error: avail.reason, code: 'VEHICLE_UNAVAILABLE' });
            return;
          }
          vehicleRows.push(vRow);
        }

        let subtotalSumPaise = 0;
        let firstRatePaise = 0;
        const itemRecords: Array<{ id: string; vehicleId: string; ratePaise: number; subtotalPaise: number }> = [];

        for (const vRow of vehicleRows) {
          const unitRate = computeUnitRatePaise(vRow, pricingModel);
          if (firstRatePaise === 0) firstRatePaise = unitRate;
          const itemSubtotal = unitRate * quantity;
          subtotalSumPaise += itemSubtotal;
          itemRecords.push({
            id: `bi_${crypto.randomUUID().slice(0, 10)}`,
            vehicleId: String(vRow.id),
            ratePaise: unitRate,
            subtotalPaise: itemSubtotal,
          });
        }

        const totalEstimatedPaise = subtotalSumPaise + additionalChargesPaise;

        db.prepare(
          `INSERT INTO bookings (
            id, booking_code, contractor_id, owner_id, company_id, project_id,
            start_date, end_date, pricing_model, quantity, base_rate_paise, additional_charges_paise,
            total_estimated_paise, status, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?)`
        ).run(
          bookingId,
          bookingCode,
          user.id,
          ownerId!,
          user.companyId,
          projectId,
          startDate,
          endDate,
          pricingModel,
          quantity,
          firstRatePaise,
          additionalChargesPaise,
          totalEstimatedPaise,
          notes,
          nowIso,
          nowIso
        );

        for (const item of itemRecords) {
          db.prepare(
            `INSERT INTO booking_items (id, booking_id, vehicle_id, rate_paise, subtotal_paise)
             VALUES (?, ?, ?, ?, ?)`
          ).run(item.id, bookingId, item.vehicleId, item.ratePaise, item.subtotalPaise);

          if (projectId) {
            db.prepare(
              `INSERT INTO project_assignments (id, project_id, vehicle_id, booking_id, assigned_at)
               VALUES (?, ?, ?, ?, ?)`
            ).run(`pa_${crypto.randomUUID().slice(0, 10)}`, projectId, item.vehicleId, bookingId, nowIso);
          }
        }

        notifyOnce(db, {
          userId: ownerId!,
          eventType: 'new_booking_request',
          eventKey: `bkg_req_${bookingId}`,
          title: `New Booking Request ${bookingCode}`,
          message: `${user.businessName || user.name} requested ${uniqueVehicleIds.length} dumper(s) from ${startDate} to ${endDate}.`,
          linkPath: '/dashboard/bookings',
        });

        logAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: 'BOOKING_REQUESTED',
          entityType: 'booking',
          entityId: bookingId,
          details: { bookingCode, ownerId, vehicleIds: uniqueVehicleIds, totalEstimatedPaise },
        });

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      res.status(201).json({
        message: 'Booking request submitted to dumper owner.',
        bookingId,
        bookingCode,
      });
    }
  );

  // Owner/Contractor booking status transitions
  router.patch('/:id/status', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const action = safeText(req.body?.action, 32);
    const negotiationNotes = safeText(req.body?.negotiationNotes, 400);
    const revisedTotalInr = req.body?.revisedTotalInr !== undefined ? Number(req.body.revisedTotalInr) : null;

    const booking = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const isOwner = String(booking.owner_id) === user.id;
    const isContractor =
      String(booking.contractor_id) === user.id ||
      (user.role === 'company_manager' && Boolean(user.companyId) && booking.company_id === user.companyId);
    const isAdmin = user.role === 'admin';

    if (!isOwner && !isContractor && !isAdmin) {
      res.status(403).json({ error: 'Not authorized for this booking.' });
      return;
    }

    const nowIso = new Date().toISOString();

    if (action === 'accept') {
      if (!isOwner && !isAdmin) {
        res.status(403).json({ error: 'Only the dumper owner can accept booking requests.' });
        return;
      }
      if (!['requested', 'under_negotiation'].includes(String(booking.status))) {
        res.status(400).json({ error: `Booking cannot be accepted from status ${booking.status}.` });
        return;
      }

      db.exec('BEGIN IMMEDIATE');
      try {
        const items = db
          .prepare(`SELECT vehicle_id FROM booking_items WHERE booking_id = ?`)
          .all(String(booking.id)) as Array<{ vehicle_id: string }>;

        for (const item of items) {
          const avail = checkVehicleAvailability(
            db,
            item.vehicle_id,
            String(booking.start_date),
            String(booking.end_date),
            String(booking.id)
          );
          if (!avail.available) {
            db.exec('ROLLBACK');
            res.status(409).json({ error: avail.reason });
            return;
          }
        }

        const totalPaise =
          revisedTotalInr && revisedTotalInr > 0
            ? Math.round(revisedTotalInr * 100)
            : Number(booking.total_estimated_paise);

        db.prepare(
          `UPDATE bookings SET status = 'agreement_pending', total_estimated_paise = ?, updated_at = ? WHERE id = ?`
        ).run(totalPaise, nowIso, String(booking.id));

        const existingAgr = db
          .prepare(`SELECT id FROM rental_agreements WHERE booking_id = ?`)
          .get(String(booking.id));

        if (!existingAgr) {
          const agrId = `agr_${crypto.randomUUID().slice(0, 10)}`;
          const agrNum = `AGR-${new Date().getUTCFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;
          const graceDays = Number(getPlatformSetting(db, 'default_grace_period_days', '3'));

          db.prepare(
            `INSERT INTO rental_agreements (
              id, agreement_number, booking_id, owner_id, contractor_id, version, template_name,
              payment_due_day, grace_period_days, late_fee_paise,
              driver_responsibility, fuel_responsibility, maintenance_responsibility, major_repair_responsibility,
              damage_terms, cancellation_terms, dispute_terms, status, created_at
            ) VALUES (?, ?, ?, ?, ?, 1, 'Standard Commercial Tipper Hire Template v1', 5, ?, 0,
              'Provided and salaried by Dumper Owner with valid Heavy Transport Vehicle license.',
              'Diesel fuel borne by Contractor during active site shift operations.',
              'Scheduled preventive upkeep by Dumper Owner.',
              'Major powertrain/hydraulic repair by Owner unless caused by contractor overload.',
              'Mandatory handover and return condition photographs acknowledged by both parties.',
              '48-hour advance written cancellation notice before dispatch.',
              'Disputes reviewed with supporting UTR, contract, and inspection logs.',
              'pending_acceptance', ?)`
          ).run(
            agrId,
            agrNum,
            String(booking.id),
            String(booking.owner_id),
            String(booking.contractor_id),
            graceDays,
            nowIso
          );

          db.prepare(
            `INSERT INTO agreement_versions (id, agreement_id, version, snapshot_json, amended_by, amendment_reason, created_at)
             VALUES (?, ?, 1, ?, ?, 'Generated upon owner acceptance', ?)`
          ).run(
            `agv_${crypto.randomUUID().slice(0, 10)}`,
            agrId,
            JSON.stringify({ agreementNumber: agrNum, totalPaise, graceDays }),
            user.id,
            nowIso
          );
        }

        notifyOnce(db, {
          userId: String(booking.contractor_id),
          eventType: 'agreement_ready',
          eventKey: `agr_ready_${String(booking.id)}`,
          title: `Booking ${String(booking.booking_code)} Accepted — Agreement Ready`,
          message: 'Please review and accept the digital rental agreement to confirm your booking.',
          linkPath: '/dashboard/agreements',
        });

        logAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: 'BOOKING_ACCEPTED',
          entityType: 'booking',
          entityId: String(booking.id),
        });

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      res.json({ message: 'Booking accepted and rental agreement generated.' });
      return;
    }

    if (action === 'reject') {
      if (!isOwner && !isAdmin) {
        res.status(403).json({ error: 'Only the owner can reject booking requests.' });
        return;
      }
      if (!['requested', 'under_negotiation'].includes(String(booking.status))) {
        res.status(400).json({ error: `Booking cannot be rejected from status ${booking.status}.` });
        return;
      }
      db.prepare(
        `UPDATE bookings SET status = 'rejected', negotiation_notes = ?, updated_at = ? WHERE id = ?`
      ).run(negotiationNotes || 'Rejected by owner', nowIso, String(booking.id));
      notifyOnce(db, {
        userId: String(booking.contractor_id),
        eventType: 'booking_rejected',
        eventKey: `bkg_rej_${String(booking.id)}`,
        title: `Booking ${String(booking.booking_code)} Rejected`,
        message: negotiationNotes || 'The dumper owner declined this booking request.',
        linkPath: '/dashboard/bookings',
      });
      res.json({ message: 'Booking rejected.' });
      return;
    }

    if (action === 'negotiate') {
      if (!['requested', 'under_negotiation'].includes(String(booking.status))) {
        res.status(400).json({ error: `Negotiation is not permitted in status ${booking.status}.` });
        return;
      }
      if (revisedTotalInr !== null && (!Number.isFinite(revisedTotalInr) || revisedTotalInr <= 0)) {
        res.status(400).json({ error: 'Revised total amount must be a positive number.' });
        return;
      }
      const updatedTotal =
        revisedTotalInr && revisedTotalInr > 0
          ? Math.round(revisedTotalInr * 100)
          : Number(booking.total_estimated_paise);
      db.prepare(
        `UPDATE bookings SET status = 'under_negotiation', total_estimated_paise = ?, negotiation_notes = ?, updated_at = ? WHERE id = ?`
      ).run(updatedTotal, negotiationNotes || 'Terms counter-proposed', nowIso, String(booking.id));
      res.json({ message: 'Booking updated for negotiation.' });
      return;
    }

    if (action === 'cancel') {
      if (!isContractor && !isAdmin) {
        res.status(403).json({ error: 'Only the contractor or admin can cancel this request.' });
        return;
      }
      if (!['draft', 'requested', 'under_negotiation', 'agreement_pending'].includes(String(booking.status))) {
        res.status(400).json({ error: 'Confirmed or active rentals require formal termination/dispute.' });
        return;
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`UPDATE bookings SET status = 'cancelled', updated_at = ? WHERE id = ?`).run(
          nowIso,
          String(booking.id)
        );
        db.prepare(
          `UPDATE rental_agreements SET status = 'expired'
           WHERE booking_id = ? AND status IN ('pending_acceptance','partially_accepted','amended')`
        ).run(String(booking.id));
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      res.json({ message: 'Booking cancelled.' });
      return;
    }

    if (action === 'start_rental') {
      if (!isOwner && !isAdmin) {
        res.status(403).json({ error: 'Only the owner can mark rental active.' });
        return;
      }
      if (booking.status !== 'confirmed') {
        res.status(400).json({ error: 'Rental can start only after agreement confirmation.' });
        return;
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`UPDATE bookings SET status = 'active', updated_at = ? WHERE id = ?`).run(
          nowIso,
          String(booking.id)
        );
        db.prepare(
          `UPDATE vehicles SET status = 'currently_rented'
           WHERE id IN (SELECT vehicle_id FROM booking_items WHERE booking_id = ?)`
        ).run(String(booking.id));
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      res.json({ message: 'Rental marked active.' });
      return;
    }

    if (action === 'complete_rental') {
      if (!isOwner && !isAdmin) {
        res.status(403).json({ error: 'Only the owner can complete the rental.' });
        return;
      }
      if (booking.status !== 'active') {
        res.status(400).json({ error: `Rental can only be completed from status active (current: ${booking.status}).` });
        return;
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`UPDATE bookings SET status = 'completed', updated_at = ? WHERE id = ?`).run(
          nowIso,
          String(booking.id)
        );
        db.prepare(
          `UPDATE vehicles SET status = 'available'
           WHERE id IN (SELECT vehicle_id FROM booking_items WHERE booking_id = ?) AND status != 'under_maintenance'`
        ).run(String(booking.id));
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      res.json({ message: 'Rental marked completed and dumpers returned to available pool.' });
      return;
    }

    res.status(400).json({ error: 'Unsupported booking action.' });
  });

  // Handover & Return condition acknowledgement
  router.post('/:id/handover', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const photoRef = safeText(req.body?.photoRef, 200);
    const booking = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    const isOwner = String(booking.owner_id) === user.id;
    const isContractor =
      String(booking.contractor_id) === user.id ||
      (user.role === 'company_manager' && Boolean(user.companyId) && booking.company_id === user.companyId);
    if (!isOwner && !isContractor) {
      res.status(403).json({ error: 'Not authorized.' });
      return;
    }
    if (!['confirmed', 'active'].includes(String(booking.status))) {
      res.status(400).json({ error: `Handover acknowledgement requires booking status confirmed or active (current: ${booking.status}).` });
      return;
    }

    const photos = JSON.parse(String(booking.handover_photos_json || '[]')) as string[];
    if (photoRef) photos.push(`${user.role}:${photoRef}`);

    if (isOwner) {
      db.prepare(
        `UPDATE bookings SET handover_acknowledged_owner = 1, handover_photos_json = ?, updated_at = ? WHERE id = ?`
      ).run(JSON.stringify(photos), new Date().toISOString(), String(booking.id));
    } else {
      db.prepare(
        `UPDATE bookings SET handover_acknowledged_contractor = 1, handover_photos_json = ?, updated_at = ? WHERE id = ?`
      ).run(JSON.stringify(photos), new Date().toISOString(), String(booking.id));
    }
    res.json({ message: 'Handover condition acknowledged.' });
  });

  router.post('/:id/return', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const photoRef = safeText(req.body?.photoRef, 200);
    const damageFound = Boolean(req.body?.damageFound);
    const damageDescription = safeText(req.body?.damageDescription, 400);
    const severity = safeText(req.body?.severity, 20) || 'minor';
    const estimatedRepairInr = Number(req.body?.estimatedRepairInr || 0);

    const booking = db.prepare(`SELECT * FROM bookings WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    const isOwner = String(booking.owner_id) === user.id;
    const isContractor =
      String(booking.contractor_id) === user.id ||
      (user.role === 'company_manager' && Boolean(user.companyId) && booking.company_id === user.companyId);
    if (!isOwner && !isContractor) {
      res.status(403).json({ error: 'Not authorized.' });
      return;
    }
    if (!['active', 'completed'].includes(String(booking.status))) {
      res.status(400).json({ error: `Return inspection requires rental to be active or completed (current: ${booking.status}).` });
      return;
    }

    const photos = JSON.parse(String(booking.return_photos_json || '[]')) as string[];
    if (photoRef) photos.push(`${user.role}:${photoRef}`);
    const nowIso = new Date().toISOString();

    if (isOwner) {
      db.prepare(
        `UPDATE bookings SET return_acknowledged_owner = 1, return_photos_json = ?, updated_at = ? WHERE id = ?`
      ).run(JSON.stringify(photos), nowIso, String(booking.id));
    } else {
      db.prepare(
        `UPDATE bookings SET return_acknowledged_contractor = 1, return_photos_json = ?, updated_at = ? WHERE id = ?`
      ).run(JSON.stringify(photos), nowIso, String(booking.id));
    }

    if (damageFound && damageDescription) {
      const firstItem = db
        .prepare(`SELECT vehicle_id FROM booking_items WHERE booking_id = ? LIMIT 1`)
        .get(String(booking.id)) as { vehicle_id: string } | undefined;
      if (firstItem) {
        db.prepare(
          `INSERT INTO damage_reports (id, booking_id, vehicle_id, reported_by, severity, description, estimated_repair_paise, photo_ref, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'reported', ?)`
        ).run(
          `dmg_${crypto.randomUUID().slice(0, 10)}`,
          String(booking.id),
          firstItem.vehicle_id,
          user.id,
          ['minor', 'moderate', 'major'].includes(severity) ? severity : 'minor',
          damageDescription,
          Math.max(0, Math.round(estimatedRepairInr * 100)),
          photoRef || null,
          nowIso
        );
      }
    }

    res.json({ message: 'Return inspection recorded.' });
  });

  // Rental Agreements
  router.get('/agreements/list', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    let where = '';
    const params: string[] = [];
    if (user.role === 'contractor') {
      where = 'WHERE ra.contractor_id = ?';
      params.push(user.id);
    } else if (user.role === 'dumper_owner') {
      where = 'WHERE ra.owner_id = ?';
      params.push(user.id);
    } else if (user.role === 'company_manager') {
      if (user.companyId) {
        where = 'WHERE (b.company_id = ? OR ra.contractor_id = ? OR ra.owner_id = ?)';
        params.push(user.companyId, user.id, user.id);
      } else {
        where = 'WHERE (ra.contractor_id = ? OR ra.owner_id = ?)';
        params.push(user.id, user.id);
      }
    }

    const rows = db
      .prepare(
        `SELECT ra.*, b.booking_code, b.company_id, b.start_date, b.end_date, b.pricing_model, b.total_estimated_paise,
                o.name AS owner_name, COALESCE(op.business_name, o.business_name) AS owner_business, o.address AS owner_address,
                c.name AS contractor_name, COALESCE(cp.business_name, c.business_name) AS contractor_business, c.address AS contractor_address
         FROM rental_agreements ra
         JOIN bookings b ON b.id = ra.booking_id
         JOIN users o ON o.id = ra.owner_id
         LEFT JOIN owner_profiles op ON op.user_id = o.id
         JOIN users c ON c.id = ra.contractor_id
         LEFT JOIN contractor_profiles cp ON cp.user_id = c.id
         ${where}
         ORDER BY ra.created_at DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const agreements = rows.map((r) => {
      const vehicles = db
        .prepare(
          `SELECT v.registration_number, v.brand, v.model, v.capacity_tonnes
           FROM booking_items bi JOIN vehicles v ON v.id = bi.vehicle_id WHERE bi.booking_id = ?`
        )
        .all(String(r.booking_id));
      const versions = db
        .prepare(`SELECT * FROM agreement_versions WHERE agreement_id = ? ORDER BY version DESC`)
        .all(String(r.id));
      return { ...r, vehicles, versions };
    });

    res.json({ agreements });
  });

  router.post('/agreements/:id/accept', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const agr = db
      .prepare(
        `SELECT ra.*, b.company_id AS booking_company_id
         FROM rental_agreements ra
         JOIN bookings b ON b.id = ra.booking_id
         WHERE ra.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!agr) {
      res.status(404).json({ error: 'Agreement not found.' });
      return;
    }

    const isOwner = String(agr.owner_id) === user.id;
    const isContractor =
      String(agr.contractor_id) === user.id ||
      (user.role === 'company_manager' && Boolean(user.companyId) && agr.booking_company_id === user.companyId);
    if (!isOwner && !isContractor && user.role !== 'admin') {
      res.status(403).json({ error: 'Not authorized to accept this agreement.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const ownerAcc = isOwner ? nowIso : (agr.owner_accepted_at as string | null);
    const contractorAcc = isContractor ? nowIso : (agr.contractor_accepted_at as string | null);
    const bothAccepted = Boolean(ownerAcc && contractorAcc);

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE rental_agreements
         SET owner_accepted_at = ?, contractor_accepted_at = ?, status = ?
         WHERE id = ?`
      ).run(ownerAcc, contractorAcc, bothAccepted ? 'active' : 'partially_accepted', String(agr.id));

      if (bothAccepted) {
        const booking = db
          .prepare(`SELECT * FROM bookings WHERE id = ?`)
          .get(String(agr.booking_id)) as Record<string, unknown>;

        db.prepare(`UPDATE bookings SET status = 'confirmed', updated_at = ? WHERE id = ?`).run(
          nowIso,
          String(agr.booking_id)
        );
        db.prepare(
          `UPDATE vehicles SET status = 'booked'
           WHERE id IN (SELECT vehicle_id FROM booking_items WHERE booking_id = ?) AND status = 'available'`
        ).run(String(agr.booking_id));

        // Generate invoice automatically upon mutual confirmation if none exists yet
        const existingInv = db
          .prepare(`SELECT id FROM invoices WHERE booking_id = ?`)
          .get(String(agr.booking_id));
        if (!existingInv) {
          const invId = `inv_${crypto.randomUUID().slice(0, 10)}`;
          const invNum = `INV-${new Date().getUTCFullYear()}-${Math.floor(100 + Math.random() * 899)}`;
          const dueDate = addDaysIso(todayIsoDate(), 7);
          const graceDays = Number(agr.grace_period_days || 3);
          const graceEnd = addDaysIso(dueDate, graceDays);

          db.prepare(
            `INSERT INTO invoices (
              id, invoice_number, booking_id, agreement_id, owner_id, contractor_id, company_id, project_id,
              amount_paise, paid_paise, late_fee_paise, due_date, grace_period_days, grace_end_date, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 'pending', ?, ?)`
          ).run(
            invId,
            invNum,
            String(booking.id),
            String(agr.id),
            String(booking.owner_id),
            String(booking.contractor_id),
            booking.company_id ? String(booking.company_id) : null,
            booking.project_id ? String(booking.project_id) : null,
            Number(booking.total_estimated_paise),
            dueDate,
            graceDays,
            graceEnd,
            nowIso,
            nowIso
          );

          db.prepare(
            `INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price_paise, total_paise)
             VALUES (?, ?, ?, 1, ?, ?)`
          ).run(
            `ii_${crypto.randomUUID().slice(0, 10)}`,
            invId,
            `Rental Booking ${String(booking.booking_code)} (${String(booking.start_date)} to ${String(booking.end_date)})`,
            Number(booking.total_estimated_paise),
            Number(booking.total_estimated_paise)
          );

          notifyOnce(db, {
            userId: String(booking.contractor_id),
            eventType: 'invoice_created',
            eventKey: `inv_created_${invId}`,
            title: `Invoice ${invNum} Generated`,
            message: `Booking ${String(booking.booking_code)} is confirmed. Invoice ${invNum} is due on ${dueDate}.`,
            linkPath: '/dashboard/invoices',
          });
        }

        notifyOnce(db, {
          userId: String(agr.owner_id),
          eventType: 'agreement_accepted',
          eventKey: `agr_active_owner_${String(agr.id)}`,
          title: `Agreement ${String(agr.agreement_number)} Confirmed`,
          message: 'Both parties accepted the rental agreement. Booking is confirmed.',
          linkPath: '/dashboard/agreements',
        });
      }

      logAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'AGREEMENT_ACCEPTED',
        entityType: 'rental_agreement',
        entityId: String(agr.id),
        details: { bothAccepted },
      });

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json({
      message: bothAccepted
        ? 'Agreement confirmed by both parties and invoice issued.'
        : 'Your acceptance is recorded. Awaiting counterparty acceptance.',
      bothAccepted,
    });
  });

  router.post('/agreements/:id/amend', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const amendmentReason = safeText(req.body?.amendmentReason, 300);
    const gracePeriodDays = Number(req.body?.gracePeriodDays || 0);
    const damageTerms = safeText(req.body?.damageTerms, 400);

    if (!amendmentReason) {
      res.status(400).json({ error: 'Amendment reason is required.' });
      return;
    }

    const agr = db
      .prepare(
        `SELECT ra.*, b.company_id AS booking_company_id
         FROM rental_agreements ra
         JOIN bookings b ON b.id = ra.booking_id
         WHERE ra.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!agr) {
      res.status(404).json({ error: 'Agreement not found.' });
      return;
    }
    const isContractorTenant =
      String(agr.contractor_id) === user.id ||
      (user.role === 'company_manager' && Boolean(user.companyId) && agr.booking_company_id === user.companyId);
    if (String(agr.owner_id) !== user.id && !isContractorTenant && user.role !== 'admin') {
      res.status(403).json({ error: 'Not authorized to amend this agreement.' });
      return;
    }

    const agrBooking = db
      .prepare(`SELECT status FROM bookings WHERE id = ?`)
      .get(String(agr.booking_id)) as { status: string } | undefined;
    if (
      agrBooking &&
      ['confirmed', 'active', 'completed', 'cancelled', 'rejected'].includes(agrBooking.status)
    ) {
      res.status(400).json({
        error: `Agreement cannot be amended once booking is ${agrBooking.status}.`,
      });
      return;
    }
    const existingInvoice = db
      .prepare(`SELECT id FROM invoices WHERE booking_id = ? LIMIT 1`)
      .get(String(agr.booking_id));
    if (existingInvoice) {
      res.status(400).json({
        error: 'Agreement cannot be amended after an invoice has already been issued.',
      });
      return;
    }

    const nextVersion = Number(agr.version) + 1;
    const nextGrace = [1, 3, 5, 7].includes(gracePeriodDays)
      ? gracePeriodDays
      : Number(agr.grace_period_days);
    const nextDamageTerms = damageTerms || String(agr.damage_terms);
    const nowIso = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE rental_agreements
         SET version = ?, grace_period_days = ?, damage_terms = ?,
             owner_accepted_at = NULL, contractor_accepted_at = NULL, status = 'amended'
         WHERE id = ?`
      ).run(nextVersion, nextGrace, nextDamageTerms, String(agr.id));

      db.prepare(
        `INSERT INTO agreement_versions (id, agreement_id, version, snapshot_json, amended_by, amendment_reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `agv_${crypto.randomUUID().slice(0, 10)}`,
        String(agr.id),
        nextVersion,
        JSON.stringify({ version: nextVersion, gracePeriodDays: nextGrace, damageTerms: nextDamageTerms }),
        user.id,
        amendmentReason,
        nowIso
      );

      logAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'AGREEMENT_AMENDED',
        entityType: 'rental_agreement',
        entityId: String(agr.id),
        details: { nextVersion, amendmentReason },
      });

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json({ message: `Agreement amended to version ${nextVersion}. Renewed acceptance by both parties is required.` });
  });

  // Projects (Project-Based Rental Management with strict tenant isolation)
  router.get('/projects/list', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    let rows: Array<Record<string, unknown>>;
    if (user.role === 'admin') {
      rows = db.prepare(`SELECT * FROM projects ORDER BY created_at DESC`).all() as Array<Record<string, unknown>>;
    } else if (user.role === 'company_manager' && user.companyId) {
      rows = db
        .prepare(`SELECT * FROM projects WHERE company_id = ? OR contractor_id = ? ORDER BY created_at DESC`)
        .all(user.companyId, user.id) as Array<Record<string, unknown>>;
    } else {
      rows = db
        .prepare(`SELECT * FROM projects WHERE contractor_id = ? ORDER BY created_at DESC`)
        .all(user.id) as Array<Record<string, unknown>>;
    }

    const projects = rows.map((p) => {
      const pid = String(p.id);
      const assignments = db
        .prepare(
          `SELECT pa.id, pa.vehicle_id, pa.booking_id, v.registration_number, v.brand, v.model,
                  COALESCE(op.business_name, u.business_name, u.name) AS owner_business,
                  b.status AS booking_status, b.start_date, b.end_date
           FROM project_assignments pa
           JOIN vehicles v ON v.id = pa.vehicle_id
           JOIN users u ON u.id = v.owner_id
           LEFT JOIN owner_profiles op ON op.user_id = u.id
           LEFT JOIN bookings b ON b.id = pa.booking_id
           WHERE pa.project_id = ?`
        )
        .all(pid);

      const invStats = db
        .prepare(
          `SELECT COALESCE(SUM(amount_paise + late_fee_paise), 0) AS total_billed,
                  COALESCE(SUM(paid_paise), 0) AS total_paid,
                  COALESCE(SUM(CASE WHEN status = 'overdue' THEN (amount_paise + late_fee_paise - paid_paise) ELSE 0 END), 0) AS overdue_paise
           FROM invoices WHERE project_id = ?`
        )
        .get(pid) as { total_billed: number; total_paid: number; overdue_paise: number };

      return {
        ...p,
        assignments,
        totalBilledPaise: Number(invStats.total_billed),
        totalPaidPaise: Number(invStats.total_paid),
        pendingPaise: Math.max(0, Number(invStats.total_billed) - Number(invStats.total_paid)),
        overduePaise: Number(invStats.overdue_paise),
      };
    });

    res.json({ projects });
  });

  router.post(
    '/projects',
    requireAuth(db),
    requireRole('contractor', 'company_manager', 'admin'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const name = safeText(req.body?.name, 140);
      const siteLocation = safeText(req.body?.siteLocation, 200);
      const startDate = safeText(req.body?.startDate, 10) || todayIsoDate();
      const expectedCompletionDate =
        safeText(req.body?.expectedCompletionDate, 10) || addDaysIso(todayIsoDate(), 90);
      const managerName = safeText(req.body?.managerName, 100) || user.name;
      const rawBudget = Number(req.body?.budgetInr || 0);
      const budgetPaise = Math.max(0, Math.round(rawBudget * 100));

      if (!name || !siteLocation) {
        res.status(400).json({ error: 'Project name and site location are required.' });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(expectedCompletionDate) || expectedCompletionDate < startDate) {
        res.status(400).json({ error: 'Valid project start and completion dates (YYYY-MM-DD) are required.' });
        return;
      }
      if (!Number.isFinite(rawBudget) || rawBudget < 0) {
        res.status(400).json({ error: 'Project budget must be a valid non-negative number.' });
        return;
      }

      const id = `proj_${crypto.randomUUID().slice(0, 10)}`;
      db.prepare(
        `INSERT INTO projects (id, contractor_id, company_id, name, site_location, start_date, expected_completion_date, manager_name, status, budget_paise, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
      ).run(
        id,
        user.id,
        user.companyId,
        name,
        siteLocation,
        startDate,
        expectedCompletionDate,
        managerName,
        budgetPaise,
        new Date().toISOString()
      );

      logAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'PROJECT_CREATED',
        entityType: 'project',
        entityId: id,
        details: { name, siteLocation },
      });

      res.status(201).json({ id, message: 'Construction project created.' });
    }
  );

  return router;
}
