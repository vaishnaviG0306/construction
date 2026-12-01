import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import {
  type AuthedRequest,
  createRateLimiter,
  isValidEmail,
  isValidIsoDate,
  logAudit,
  optionalAuth,
  requireAuth,
  requireRole,
  safeText,
} from '../security.ts';
import {
  computeContractorReliability,
  getContractorRestrictionBanner,
  notifyOnce,
  reconcileInvoiceAndRestrictions,
  todayIsoDate,
} from '../services/accountability.ts';

export function createOperationsRouter(db: DatabaseSync): Router {
  const router = Router();
  const supportLimiter = createRateLimiter(15, 60_000);

  // Public non-sensitive platform aggregate counts for landing & marketplace
  router.get('/public/stats', (_req, res) => {
    const listedVehicles = Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM vehicles WHERE status != 'suspended'`).get() as { cnt: number }).cnt
    );
    const availableVehicles = Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM vehicles WHERE status = 'available'`).get() as { cnt: number }).cnt
    );
    const registeredOwners = Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role IN ('dumper_owner','company_manager')`).get() as { cnt: number }).cnt
    );
    const registeredContractors = Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'contractor'`).get() as { cnt: number }).cnt
    );
    const completedRentals = Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM bookings WHERE status = 'completed'`).get() as { cnt: number }).cnt
    );
    const activeRentals = Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM bookings WHERE status IN ('active','confirmed')`).get() as { cnt: number }).cnt
    );
    const citiesCount = Number(
      (db.prepare(`SELECT COUNT(DISTINCT location_city) AS cnt FROM vehicles WHERE status != 'suspended'`).get() as { cnt: number }).cnt
    );

    res.json({
      listedVehicles,
      availableVehicles,
      registeredOwners,
      registeredContractors,
      completedRentals,
      activeRentals,
      citiesCount,
    });
  });

  // Dashboard Summary KPIs per role (live DB data)
  router.get('/dashboard/summary', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    reconcileInvoiceAndRestrictions(db, user.role === 'contractor' ? user.id : undefined);

    if (user.role === 'dumper_owner') {
      const fleet = db
        .prepare(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS available,
                  SUM(CASE WHEN status = 'currently_rented' THEN 1 ELSE 0 END) AS active_rentals,
                  SUM(CASE WHEN status = 'under_maintenance' THEN 1 ELSE 0 END) AS maintenance_count
           FROM vehicles WHERE owner_id = ?`
        )
        .get(user.id) as Record<string, number>;

      const financials = db
        .prepare(
          `SELECT COALESCE(SUM(paid_paise), 0) AS earned_paise,
                  COALESCE(SUM(CASE WHEN status IN ('pending','due','partially_paid') THEN (amount_paise + late_fee_paise - paid_paise) ELSE 0 END), 0) AS pending_paise,
                  COALESCE(SUM(CASE WHEN status = 'overdue' THEN (amount_paise + late_fee_paise - paid_paise) ELSE 0 END), 0) AS overdue_paise
           FROM invoices WHERE owner_id = ?`
        )
        .get(user.id) as Record<string, number>;

      const pendingVerifications = Number(
        (
          db
            .prepare(`SELECT COUNT(*) AS cnt FROM payments WHERE owner_id = ? AND status = 'submitted'`)
            .get(user.id) as { cnt: number }
        ).cnt
      );

      const activeBookingsCount = Number(
        (
          db
            .prepare(`SELECT COUNT(*) AS cnt FROM bookings WHERE owner_id = ? AND status IN ('requested','under_negotiation','agreement_pending','confirmed','active')`)
            .get(user.id) as { cnt: number }
        ).cnt
      );

      const expiringDocs = db
        .prepare(
          `SELECT vd.id, vd.doc_type, vd.expiry_date, vd.status, v.registration_number
           FROM vehicle_documents vd
           JOIN vehicles v ON v.id = vd.vehicle_id
           WHERE v.owner_id = ? AND vd.status IN ('expiring_soon','expired')`
        )
        .all(user.id);

      const recentBookings = db
        .prepare(
          `SELECT b.id, b.booking_code, b.start_date, b.end_date, b.status, b.total_estimated_paise,
                  u.business_name AS contractor_business
           FROM bookings b
           JOIN users u ON u.id = b.contractor_id
           WHERE b.owner_id = ?
           ORDER BY b.start_date DESC LIMIT 6`
        )
        .all(user.id);

      const invoicesByStatus = db
        .prepare(
          `SELECT status, COUNT(*) AS count, COALESCE(SUM(amount_paise + late_fee_paise), 0) AS total_paise
           FROM invoices WHERE owner_id = ? GROUP BY status`
        )
        .all(user.id);

      const vehiclePerformance = db
        .prepare(
          `SELECT v.registration_number, v.brand, v.model, v.status, v.daily_rate_paise,
                  COUNT(DISTINCT bi.booking_id) AS bookings_count
           FROM vehicles v
           LEFT JOIN booking_items bi ON bi.vehicle_id = v.id
           WHERE v.owner_id = ?
           GROUP BY v.id
           ORDER BY bookings_count DESC, v.created_at DESC LIMIT 6`
        )
        .all(user.id);

      const maintenanceAlerts = db
        .prepare(
          `SELECT m.id, m.service_type, m.service_date, m.next_due_date, m.cost_paise, m.status, v.registration_number
           FROM maintenance_records m
           JOIN vehicles v ON v.id = m.vehicle_id
           WHERE m.owner_id = ?
           ORDER BY m.service_date DESC LIMIT 5`
        )
        .all(user.id);

      res.json({
        role: user.role,
        kpis: {
          totalDumpers: Number(fleet.total || 0),
          availableDumpers: Number(fleet.available || 0),
          activeRentals: Number(fleet.active_rentals || 0),
          activeBookings: activeBookingsCount,
          maintenanceUnits: Number(fleet.maintenance_count || 0),
          monthlyEarningsPaise: Number(financials.earned_paise || 0),
          pendingPaymentsPaise: Number(financials.pending_paise || 0),
          overduePaymentsPaise: Number(financials.overdue_paise || 0),
          pendingUpiVerifications: pendingVerifications,
        },
        expiringDocs,
        recentBookings,
        invoicesByStatus,
        vehiclePerformance,
        maintenanceAlerts,
      });
      return;
    }

    if (user.role === 'contractor') {
      const bookingStats = db
        .prepare(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN status IN ('active','confirmed') THEN 1 ELSE 0 END) AS active_rentals,
                  SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_rentals
           FROM bookings WHERE contractor_id = ?`
        )
        .get(user.id) as Record<string, number>;

      const invStats = db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN status IN ('pending','due','partially_paid') THEN (amount_paise + late_fee_paise - paid_paise) ELSE 0 END), 0) AS pending_paise,
                  COALESCE(SUM(CASE WHEN status = 'overdue' THEN (amount_paise + late_fee_paise - paid_paise) ELSE 0 END), 0) AS overdue_paise,
                  COALESCE(SUM(paid_paise), 0) AS paid_paise
           FROM invoices WHERE contractor_id = ?`
        )
        .get(user.id) as Record<string, number>;

      const upcomingDue = db
        .prepare(
          `SELECT id, invoice_number, due_date, (amount_paise + late_fee_paise - paid_paise) AS remaining_paise, status
           FROM invoices
           WHERE contractor_id = ? AND status IN ('pending','due','partially_paid','overdue')
           ORDER BY due_date ASC LIMIT 4`
        )
        .all(user.id);

      const recentBookings = db
        .prepare(
          `SELECT b.id, b.booking_code, b.start_date, b.end_date, b.status, b.total_estimated_paise,
                  u.business_name AS owner_business
           FROM bookings b
           JOIN users u ON u.id = b.owner_id
           WHERE b.contractor_id = ?
           ORDER BY b.created_at DESC LIMIT 5`
        )
        .all(user.id);

      const agreementsCount = Number(
        (
          db
            .prepare(`SELECT COUNT(*) AS cnt FROM rental_agreements WHERE contractor_id = ?`)
            .get(user.id) as { cnt: number }
        ).cnt
      );

      const projectsCount = Number(
        (
          db
            .prepare(`SELECT COUNT(*) AS cnt FROM projects WHERE contractor_id = ?`)
            .get(user.id) as { cnt: number }
        ).cnt
      );

      res.json({
        role: user.role,
        kpis: {
          activeRentals: Number(bookingStats.active_rentals || 0),
          totalBookings: Number(bookingStats.total || 0),
          completedRentals: Number(bookingStats.completed_rentals || 0),
          pendingPaymentsPaise: Number(invStats.pending_paise || 0),
          overduePaymentsPaise: Number(invStats.overdue_paise || 0),
          paidPaise: Number(invStats.paid_paise || 0),
          upcomingDueCount: upcomingDue.length,
          agreementsCount,
          projectsCount,
        },
        upcomingDue,
        recentBookings,
        reliability: computeContractorReliability(db, user.id),
        restrictionBanner: getContractorRestrictionBanner(db, user.id),
      });
      return;
    }

    if (user.role === 'company_manager') {
      const companyId = user.companyId;
      const fleetCount = Number(
        (
          db
            .prepare(`SELECT COUNT(*) AS cnt FROM vehicles WHERE company_id = ? OR owner_id = ?`)
            .get(companyId || '', user.id) as { cnt: number }
        ).cnt
      );
      const projCount = Number(
        (
          db
            .prepare(`SELECT COUNT(*) AS cnt FROM projects WHERE company_id = ? OR contractor_id = ?`)
            .get(companyId || '', user.id) as { cnt: number }
        ).cnt
      );
      const invStats = db
        .prepare(
          `SELECT COALESCE(SUM(amount_paise + late_fee_paise), 0) AS total_paise,
                  COALESCE(SUM(paid_paise), 0) AS paid_paise
           FROM invoices WHERE company_id = ? OR contractor_id = ? OR owner_id = ?`
        )
        .get(companyId || '', user.id, user.id) as Record<string, number>;

      const fleetByStatus = db
        .prepare(
          `SELECT status, COUNT(*) AS count FROM vehicles WHERE company_id = ? OR owner_id = ? GROUP BY status`
        )
        .all(companyId || '', user.id);

      const projectExpenditure = db
        .prepare(
          `SELECT p.id, p.name, p.site_location, p.budget_paise, p.status,
                  COALESCE(SUM(i.amount_paise + i.late_fee_paise), 0) AS billed_paise,
                  COALESCE(SUM(i.paid_paise), 0) AS paid_paise
           FROM projects p
           LEFT JOIN bookings b ON b.project_id = p.id
           LEFT JOIN invoices i ON i.booking_id = b.id
           WHERE p.company_id = ? OR p.contractor_id = ?
           GROUP BY p.id`
        )
        .all(companyId || '', user.id);

      res.json({
        role: user.role,
        kpis: {
          companyVehicles: fleetCount,
          activeProjects: projCount,
          totalSpendPaise: Number(invStats.total_paise || 0),
          paidPaise: Number(invStats.paid_paise || 0),
        },
        fleetByStatus,
        projectExpenditure,
      });
      return;
    }

    // Admin overview KPIs
    const usersCount = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as { cnt: number }).cnt);
    const ownersCount = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'dumper_owner'`).get() as { cnt: number }).cnt);
    const contractorsCount = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'contractor'`).get() as { cnt: number }).cnt);
    const companiesCount = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM companies`).get() as { cnt: number }).cnt);
    const vehiclesCount = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM vehicles`).get() as { cnt: number }).cnt);
    const availableVehicles = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM vehicles WHERE status = 'available'`).get() as { cnt: number }).cnt);
    const activeRentals = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM bookings WHERE status IN ('active','confirmed')`).get() as { cnt: number }).cnt);
    const completedRentals = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM bookings WHERE status = 'completed'`).get() as { cnt: number }).cnt);
    const pendingBookings = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM bookings WHERE status IN ('requested','under_negotiation','agreement_pending')`).get() as { cnt: number }).cnt);
    const restrictedContractors = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM contractor_profiles WHERE is_restricted = 1`).get() as { cnt: number }).cnt);
    const openDisputes = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM payment_disputes WHERE status IN ('open','under_review')`).get() as { cnt: number }).cnt);
    const pendingVerifications = Number((db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE verification_status IN ('pending_verification','additional_info_required')`).get() as { cnt: number }).cnt);
    const invSummary = db
      .prepare(
        `SELECT COUNT(*) AS total_invoices,
                COALESCE(SUM(paid_paise), 0) AS verified_paid_paise,
                COALESCE(SUM(CASE WHEN status IN ('pending','due','partially_paid') THEN (amount_paise + late_fee_paise - paid_paise) ELSE 0 END), 0) AS pending_paise,
                COALESCE(SUM(CASE WHEN status = 'overdue' THEN (amount_paise + late_fee_paise - paid_paise) ELSE 0 END), 0) AS overdue_paise
         FROM invoices`
      )
      .get() as Record<string, number>;

    const recentAuditLogs = db
      .prepare(
        `SELECT al.id, al.action, al.entity_type, al.entity_id, al.actor_role, al.created_at, u.name AS actor_name
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_id
         ORDER BY al.created_at DESC LIMIT 8`
      )
      .all();

    res.json({
      role: 'admin',
      kpis: {
        usersCount,
        ownersCount,
        contractorsCount,
        companiesCount,
        vehiclesCount,
        availableVehicles,
        activeRentals,
        completedRentals,
        pendingBookings,
        totalInvoices: Number(invSummary.total_invoices || 0),
        verifiedPaidPaise: Number(invSummary.verified_paid_paise || 0),
        pendingPaise: Number(invSummary.pending_paise || 0),
        overduePaise: Number(invSummary.overdue_paise || 0),
        restrictedContractors,
        openDisputes,
        pendingVerifications,
      },
      recentAuditLogs,
    });
  });

  // Notifications
  router.get('/notifications', requireAuth(db), (req: AuthedRequest, res) => {
    const rows = db
      .prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(req.authUser!.id);
    res.json({ notifications: rows });
  });

  router.patch('/notifications/:id/read', requireAuth(db), (req: AuthedRequest, res) => {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(
      req.params.id,
      req.authUser!.id
    );
    res.json({ ok: true });
  });

  router.post('/notifications/read-all', requireAuth(db), (req: AuthedRequest, res) => {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.authUser!.id);
    res.json({ ok: true });
  });

  // Maintenance & Damage Records (Owner, Company Manager, Admin only)
  router.get(
    '/maintenance',
    requireAuth(db),
    requireRole('dumper_owner', 'company_manager', 'admin'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      let where = 'WHERE 1 = 0';
      const params: string[] = [];
      if (user.role === 'admin') {
        where = '';
      } else if (user.role === 'company_manager' && user.companyId) {
        where = 'WHERE (v.company_id = ? OR m.owner_id = ?)';
        params.push(user.companyId, user.id);
      } else {
        where = 'WHERE m.owner_id = ?';
        params.push(user.id);
      }

      const records = db
        .prepare(
          `SELECT m.*, v.registration_number, v.brand, v.model
           FROM maintenance_records m
           JOIN vehicles v ON v.id = m.vehicle_id
           ${where}
           ORDER BY m.service_date DESC`
        )
        .all(...params);

      let dmgWhere = 'WHERE (b.owner_id = ? OR b.contractor_id = ?)';
      let dmgParams: string[] = [user.id, user.id];
      if (user.role === 'admin') {
        dmgWhere = '';
        dmgParams = [];
      } else if (user.role === 'company_manager' && user.companyId) {
        dmgWhere = 'WHERE (b.company_id = ? OR b.owner_id = ? OR b.contractor_id = ?)';
        dmgParams = [user.companyId, user.id, user.id];
      }

      const damageReports = db
        .prepare(
          `SELECT d.*, v.registration_number, b.booking_code, u.name AS reported_by_name
           FROM damage_reports d
           JOIN vehicles v ON v.id = d.vehicle_id
           JOIN bookings b ON b.id = d.booking_id
           JOIN users u ON u.id = d.reported_by
           ${dmgWhere}
           ORDER BY d.created_at DESC`
        )
        .all(...dmgParams);

      res.json({ maintenanceRecords: records, damageReports });
    }
  );

  router.post(
    '/maintenance',
    requireAuth(db),
    requireRole('dumper_owner', 'company_manager', 'admin'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const vehicleId = safeText(req.body?.vehicleId, 64);
      const serviceType = safeText(req.body?.serviceType, 120);
      const description = safeText(req.body?.description, 400);
      const rawCostInr = Number(req.body?.costInr || 0);
      const rawDowntimeDays = Number(req.body?.downtimeDays || 0);
      const costPaise = Math.max(0, Math.round(rawCostInr * 100));
      const serviceDate = safeText(req.body?.serviceDate, 10) || todayIsoDate();
      const nextDueDate = safeText(req.body?.nextDueDate, 10) || null;
      const downtimeDays = Math.max(0, Math.floor(rawDowntimeDays));
      const setVehicleUnderMaintenance = Boolean(req.body?.setVehicleUnderMaintenance);

      if (!vehicleId || !serviceType || !description) {
        res.status(400).json({ error: 'Vehicle, service type, and description are required.' });
        return;
      }
      if (!isValidIsoDate(serviceDate) || (nextDueDate && !isValidIsoDate(nextDueDate))) {
        res.status(400).json({ error: 'Service dates must use valid YYYY-MM-DD format.' });
        return;
      }
      if (!Number.isFinite(rawCostInr) || rawCostInr < 0 || !Number.isFinite(rawDowntimeDays) || rawDowntimeDays < 0) {
        res.status(400).json({ error: 'Cost and downtime days must be valid non-negative numbers.' });
        return;
      }

      const v = db.prepare(`SELECT * FROM vehicles WHERE id = ?`).get(vehicleId) as
        | Record<string, unknown>
        | undefined;
      if (!v) {
        res.status(404).json({ error: 'Vehicle not found.' });
        return;
      }
      const sameOwner = String(v.owner_id) === user.id;
      const sameCompany =
        user.role === 'company_manager' && Boolean(user.companyId) && v.company_id === user.companyId;
      if (user.role !== 'admin' && !sameOwner && !sameCompany) {
        res.status(403).json({ error: 'Not authorized to log maintenance on this vehicle.' });
        return;
      }

      const id = `mnt_${crypto.randomUUID().slice(0, 10)}`;
      db.prepare(
        `INSERT INTO maintenance_records (id, vehicle_id, owner_id, service_type, description, cost_paise, service_date, next_due_date, downtime_days, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        vehicleId,
        String(v.owner_id),
        serviceType,
        description,
        costPaise,
        serviceDate,
        nextDueDate,
        downtimeDays,
        setVehicleUnderMaintenance ? 'in_progress' : 'completed',
        new Date().toISOString()
      );

      if (setVehicleUnderMaintenance) {
        db.prepare(`UPDATE vehicles SET status = 'under_maintenance' WHERE id = ?`).run(vehicleId);
      }

      res.status(201).json({ id, message: 'Maintenance record saved.' });
    }
  );

  // Support Tickets (Authenticated + Public Contact inquiry)
  router.get('/support-tickets', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const rows =
      user.role === 'admin'
        ? db
            .prepare(
              `SELECT t.*, u.name AS user_name, u.email AS user_email, u.role AS user_role
               FROM support_tickets t JOIN users u ON u.id = t.user_id ORDER BY t.created_at DESC`
            )
            .all()
        : db
            .prepare(`SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC`)
            .all(user.id);
    res.json({ tickets: rows });
  });

  router.post('/support-tickets', supportLimiter, optionalAuth(db), (req: AuthedRequest, res) => {
    const category = safeText(req.body?.category, 40) || 'other';
    const subject = safeText(req.body?.subject, 160);
    const description = safeText(req.body?.description, 1000);
    const attachmentName = safeText(req.body?.attachmentName, 160) || null;
    const contactEmail = safeText(req.body?.email, 160);

    if (!subject || !description) {
      res.status(400).json({ error: 'Subject and description are required.' });
      return;
    }

    const validCats = [
      'payment_issue',
      'booking_issue',
      'vehicle_damage',
      'agreement_issue',
      'account_verification',
      'technical_issue',
      'other',
    ];
    const safeCat = validCats.includes(category) ? category : 'other';

    let userId = req.authUser?.id || '';
    if (!userId) {
      const adminRow = db
        .prepare(`SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1`)
        .get() as { id: string } | undefined;
      const fallbackUser =
        adminRow ||
        (db.prepare(`SELECT id FROM users ORDER BY created_at ASC LIMIT 1`).get() as
          | { id: string }
          | undefined);
      if (!fallbackUser) {
        res.status(503).json({
          error: 'Support inbox is not initialized yet because no platform administrator account exists.',
        });
        return;
      }
      userId = fallbackUser.id;
    }

    const nowIso = new Date().toISOString();
    const id = `tkt_${crypto.randomUUID().slice(0, 10)}`;
    const fullDesc = req.authUser
      ? description
      : `Public Contact Inquiry (${isValidEmail(contactEmail) ? contactEmail : 'no-email'}): ${description}`;

    db.prepare(
      `INSERT INTO support_tickets (id, user_id, category, subject, description, attachment_name, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)`
    ).run(id, userId, safeCat, subject, fullDesc, attachmentName, nowIso, nowIso);

    res.status(201).json({ id, message: 'Support ticket submitted.' });
  });

  router.patch('/support-tickets/:id', requireAuth(db), requireRole('admin'), (req: AuthedRequest, res) => {
    const status = safeText(req.body?.status, 30);
    const adminResponse = safeText(req.body?.adminResponse, 600);
    if (!['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
      res.status(400).json({ error: 'Invalid ticket status.' });
      return;
    }
    db.prepare(
      `UPDATE support_tickets SET status = ?, admin_response = ?, assigned_to = ?, updated_at = ? WHERE id = ?`
    ).run(status, adminResponse || null, req.authUser!.id, new Date().toISOString(), req.params.id);

    logAudit(db, {
      actorId: req.authUser!.id,
      actorRole: 'admin',
      action: 'SUPPORT_TICKET_UPDATED',
      entityType: 'support_ticket',
      entityId: String(req.params.id),
      details: { status },
    });

    res.json({ message: 'Ticket updated.' });
  });

  // Multi-Tenant Company Workspace (STRICT TENANT ISOLATION)
  router.get('/company/:companyId', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const targetCompanyId = req.params.companyId;
    if (user.role !== 'admin' && user.companyId !== targetCompanyId) {
      res.status(403).json({
        error: 'Tenant isolation violation: you are not authorized to access another company workspace.',
        code: 'TENANT_ISOLATION_DENIED',
      });
      return;
    }

    const company = db.prepare(`SELECT * FROM companies WHERE id = ?`).get(targetCompanyId);
    if (!company) {
      res.status(404).json({ error: 'Company not found.' });
      return;
    }

    const members = db
      .prepare(`SELECT * FROM company_memberships WHERE company_id = ? ORDER BY created_at DESC`)
      .all(targetCompanyId);
    const vehicles = db
      .prepare(`SELECT * FROM vehicles WHERE company_id = ? ORDER BY created_at DESC`)
      .all(targetCompanyId);
    const projects = db
      .prepare(`SELECT * FROM projects WHERE company_id = ? ORDER BY created_at DESC`)
      .all(targetCompanyId);
    const subscription = db
      .prepare(
        `SELECT s.*, sp.name AS plan_name, sp.monthly_price_paise, sp.max_vehicles, sp.max_projects
         FROM subscriptions s
         JOIN subscription_plans sp ON sp.id = s.plan_id
         WHERE s.company_id = ? LIMIT 1`
      )
      .get(targetCompanyId);

    res.json({ company, members, vehicles, projects, subscription: subscription || null });
  });

  router.post(
    '/company/:companyId/members',
    requireAuth(db),
    requireRole('company_manager', 'admin'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const targetCompanyId = req.params.companyId;
      if (user.role !== 'admin' && user.companyId !== targetCompanyId) {
        res.status(403).json({ error: 'Tenant isolation violation: cannot modify another company.' });
        return;
      }

      const memberName = safeText(req.body?.memberName, 120);
      const memberEmail = safeText(req.body?.memberEmail, 160).toLowerCase();
      const companyRole = safeText(req.body?.companyRole, 40);

      if (!memberName || !isValidEmail(memberEmail) || !['company_admin', 'fleet_manager', 'project_manager', 'accounts'].includes(companyRole)) {
        res.status(400).json({ error: 'Valid name, email, and companyRole are required.' });
        return;
      }

      const id = `mem_${crypto.randomUUID().slice(0, 10)}`;
      db.prepare(
        `INSERT INTO company_memberships (id, company_id, user_id, company_role, member_name, member_email, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
      ).run(id, targetCompanyId, user.id, companyRole, memberName, memberEmail, new Date().toISOString());

      res.status(201).json({ id, message: 'Company team member added.' });
    }
  );

  // Public Subscription Plans
  router.get('/pricing-plans', (_req, res) => {
    const plans = db.prepare(`SELECT * FROM subscription_plans ORDER BY monthly_price_paise ASC`).all();
    res.json({
      plans: plans.map((p: Record<string, unknown>) => ({
        ...p,
        features: JSON.parse(String(p.features_json || '[]')),
      })),
    });
  });

  // Admin Operations & Analytics
  router.get('/admin/overview', requireAuth(db), requireRole('admin'), (_req, res) => {
    reconcileInvoiceAndRestrictions(db);

    const users = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.phone, u.role, u.business_name, u.address,
                u.verification_status, u.verification_notes, u.status, u.company_id, u.created_at,
                COALESCE(cp.is_restricted, 0) AS is_restricted, cp.restriction_reason
         FROM users u
         LEFT JOIN contractor_profiles cp ON cp.user_id = u.id
         ORDER BY u.created_at DESC`
      )
      .all();

    const companies = db.prepare(`SELECT * FROM companies ORDER BY created_at DESC`).all();
    const restrictions = db
      .prepare(
        `SELECT ar.*, u.name AS contractor_name, COALESCE(cp.business_name, u.business_name) AS contractor_business,
                i.invoice_number, i.amount_paise, i.paid_paise
         FROM account_restrictions ar
         JOIN users u ON u.id = ar.contractor_id
         LEFT JOIN contractor_profiles cp ON cp.user_id = u.id
         LEFT JOIN invoices i ON i.id = ar.triggered_by_invoice_id
         ORDER BY ar.activated_at DESC`
      )
      .all();

    const auditLogs = db
      .prepare(
        `SELECT al.*, u.name AS actor_name
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_id
         ORDER BY al.created_at DESC LIMIT 80`
      )
      .all();

    const settings = db.prepare(`SELECT * FROM platform_settings ORDER BY key ASC`).all();

    // Real DB-derived analytics series
    const invoicesByStatus = db
      .prepare(`SELECT status, COUNT(*) AS count, COALESCE(SUM(amount_paise), 0) AS total_paise FROM invoices GROUP BY status`)
      .all();
    const vehiclesByStatus = db
      .prepare(`SELECT status, COUNT(*) AS count FROM vehicles GROUP BY status`)
      .all();
    const bookingsByStatus = db
      .prepare(`SELECT status, COUNT(*) AS count, COALESCE(SUM(total_estimated_paise), 0) AS value_paise FROM bookings GROUP BY status`)
      .all();

    res.json({
      users,
      companies,
      restrictions,
      auditLogs,
      settings,
      analytics: {
        invoicesByStatus,
        vehiclesByStatus,
        bookingsByStatus,
      },
    });
  });

  router.patch('/admin/users/:id', requireAuth(db), requireRole('admin'), (req: AuthedRequest, res) => {
    const verificationStatus = safeText(req.body?.verificationStatus, 40);
    const verificationNotes = safeText(req.body?.verificationNotes, 300);
    const accountStatus = safeText(req.body?.status, 20);
    const targetId = String(req.params.id);

    const existing = db.prepare(`SELECT * FROM users WHERE id = ?`).get(targetId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const nextVerif = ['not_submitted', 'pending_verification', 'approved', 'rejected', 'additional_info_required'].includes(
      verificationStatus
    )
      ? verificationStatus
      : String(existing.verification_status);
    const nextStatus = ['active', 'suspended'].includes(accountStatus)
      ? accountStatus
      : String(existing.status);

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE users SET verification_status = ?, verification_notes = ?, status = ?, updated_at = ? WHERE id = ?`
    ).run(
      nextVerif,
      verificationNotes || (existing.verification_notes ? String(existing.verification_notes) : null),
      nextStatus,
      nowIso,
      targetId
    );

    if (verificationStatus) {
      notifyOnce(db, {
        userId: targetId,
        eventType: 'verification_reviewed',
        eventKey: `verif_rev_${targetId}_${nextVerif}_${nowIso.slice(0, 16)}`,
        title: `Verification Status: ${nextVerif.replace(/_/g, ' ')}`,
        message: verificationNotes || `Platform operations updated your verification status to ${nextVerif}.`,
        linkPath: '/dashboard/profile',
      });
    }

    logAudit(db, {
      actorId: req.authUser!.id,
      actorRole: 'admin',
      action: 'ADMIN_USER_UPDATED',
      entityType: 'user',
      entityId: targetId,
      details: { nextVerif, nextStatus, verificationNotes },
    });

    res.json({ message: 'User updated and audit log recorded.' });
  });

  // Auditable Admin Restriction Override (MUST require reason & create audit record)
  router.post(
    '/admin/restrictions/:contractorId/override',
    requireAuth(db),
    requireRole('admin'),
    (req: AuthedRequest, res) => {
      const contractorId = String(req.params.contractorId);
      const action = safeText(req.body?.action, 20) || 'override';
      const reason = safeText(req.body?.reason, 400);

      if (!reason || reason.length < 8) {
        res.status(400).json({ error: 'A detailed administrative reason (8+ chars) is required for any restriction override.' });
        return;
      }
      const targetUser = db.prepare(`SELECT id FROM users WHERE id = ?`).get(contractorId) as
        | { id: string }
        | undefined;
      if (!targetUser) {
        res.status(404).json({ error: 'Contractor account not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      db.exec('BEGIN IMMEDIATE');
      try {
        if (action === 'override' || action === 'lift') {
          db.prepare(
            `UPDATE account_restrictions
             SET status = 'overridden', lifted_at = ?, override_by = ?, override_reason = ?
             WHERE contractor_id = ? AND status = 'active'`
          ).run(nowIso, req.authUser!.id, reason, contractorId);

          db.prepare(
            `UPDATE contractor_profiles SET is_restricted = 0, restriction_reason = NULL WHERE user_id = ?`
          ).run(contractorId);

          notifyOnce(db, {
            userId: contractorId,
            eventType: 'restriction_overridden',
            eventKey: `rst_ovr_${contractorId}_${Date.now()}`,
            title: 'Booking Restriction Overridden by Admin',
            message: `Platform administration updated your restriction status: ${reason}`,
            linkPath: '/marketplace',
          });
        } else if (action === 'restrict') {
          db.prepare(
            `INSERT INTO account_restrictions (id, contractor_id, reason, status, activated_at, override_by, override_reason)
             VALUES (?, ?, ?, 'active', ?, ?, ?)`
          ).run(`rst_${crypto.randomUUID().slice(0, 10)}`, contractorId, reason, nowIso, req.authUser!.id, reason);

          db.prepare(
            `UPDATE contractor_profiles SET is_restricted = 1, restriction_reason = ? WHERE user_id = ?`
          ).run(reason, contractorId);
        }

        logAudit(db, {
          actorId: req.authUser!.id,
          actorRole: 'admin',
          action: `ADMIN_RESTRICTION_${action.toUpperCase()}`,
          entityType: 'contractor',
          entityId: contractorId,
          details: { reason },
          ipAddress: req.ip || null,
        });

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      res.json({ message: 'Restriction status updated and logged in audit trail.' });
    }
  );

  router.patch('/admin/settings', requireAuth(db), requireRole('admin'), (req: AuthedRequest, res) => {
    const graceDays = Number(req.body?.defaultGracePeriodDays);
    const reminderDays = Number(req.body?.reminderDaysBeforeDue);
    const nowIso = new Date().toISOString();

    if (graceDays && [1, 3, 5, 7].includes(graceDays)) {
      db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value, updated_at) VALUES ('default_grace_period_days', ?, ?)`).run(
        String(graceDays),
        nowIso
      );
    }
    if (reminderDays && reminderDays >= 1 && reminderDays <= 14) {
      db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value, updated_at) VALUES ('reminder_days_before_due', ?, ?)`).run(
        String(reminderDays),
        nowIso
      );
    }

    logAudit(db, {
      actorId: req.authUser!.id,
      actorRole: 'admin',
      action: 'PLATFORM_SETTINGS_UPDATED',
      entityType: 'platform_settings',
      entityId: 'global',
      details: { graceDays, reminderDays },
    });

    res.json({ message: 'Platform policy settings updated.' });
  });

  // CSV Financial & Rental Report Export
  router.get('/reports/export', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    let where = '';
    const params: string[] = [];
    if (user.role === 'dumper_owner') {
      where = 'WHERE i.owner_id = ?';
      params.push(user.id);
    } else if (user.role === 'contractor') {
      where = 'WHERE i.contractor_id = ?';
      params.push(user.id);
    } else if (user.role === 'company_manager' && user.companyId) {
      where = 'WHERE (i.company_id = ? OR i.contractor_id = ? OR i.owner_id = ?)';
      params.push(user.companyId, user.id, user.id);
    }

    const rows = db
      .prepare(
        `SELECT i.invoice_number, b.booking_code, o.business_name AS owner, c.business_name AS contractor,
                i.amount_paise, i.paid_paise, i.due_date, i.grace_end_date, i.status
         FROM invoices i
         JOIN bookings b ON b.id = i.booking_id
         JOIN users o ON o.id = i.owner_id
         JOIN users c ON c.id = i.contractor_id
         ${where}
         ORDER BY i.due_date DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const escapeCsv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'Invoice Number',
      'Booking Code',
      'Owner',
      'Contractor',
      'Amount (INR)',
      'Paid (INR)',
      'Outstanding (INR)',
      'Due Date',
      'Grace End Date',
      'Status',
    ].join(',');

    const lines = rows.map((r) => {
      const amt = Number(r.amount_paise) / 100;
      const paid = Number(r.paid_paise) / 100;
      return [
        escapeCsv(r.invoice_number),
        escapeCsv(r.booking_code),
        escapeCsv(r.owner),
        escapeCsv(r.contractor),
        amt.toFixed(2),
        paid.toFixed(2),
        Math.max(0, amt - paid).toFixed(2),
        escapeCsv(r.due_date),
        escapeCsv(r.grace_end_date),
        escapeCsv(r.status),
      ].join(',');
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fleetbridge-financial-report.csv"');
    res.send([header, ...lines].join('\n'));
  });

  return router;
}
