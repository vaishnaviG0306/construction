import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import {
  type AuthedRequest,
  isValidIsoDate,
  logAudit,
  optionalAuth,
  requireAuth,
  requireRole,
  requireVerifiedUser,
  safeText,
} from '../security.ts';
import { checkVehicleAvailability, todayIsoDate } from '../services/accountability.ts';
import type { VehicleDTO, VehicleDocumentDTO } from '../../shared/types.ts';

function hydrateVehicles(
  db: DatabaseSync,
  rows: Array<Record<string, unknown>>,
  includeUpi = true
): VehicleDTO[] {
  return rows.map((r) => {
    const vehicleId = String(r.id);
    const docs = db
      .prepare(`SELECT * FROM vehicle_documents WHERE vehicle_id = ? ORDER BY doc_type ASC`)
      .all(vehicleId) as Array<Record<string, unknown>>;

    const mappedDocs: VehicleDocumentDTO[] = docs.map((d) => ({
      id: String(d.id),
      vehicleId,
      docType: d.doc_type as VehicleDocumentDTO['docType'],
      docNumber: String(d.doc_number),
      expiryDate: String(d.expiry_date),
      status: d.status as VehicleDocumentDTO['status'],
      fileName: String(d.file_name),
      updatedAt: String(d.updated_at),
    }));

    return {
      id: vehicleId,
      ownerId: String(r.owner_id),
      ownerName: String(r.owner_name || ''),
      ownerBusinessName: String(r.owner_business_name || r.owner_name || ''),
      ownerVerified: r.owner_verification_status === 'approved',
      ownerUpiId: includeUpi && r.upi_id ? String(r.upi_id) : null,
      ownerUpiDisplayName: includeUpi && r.upi_display_name ? String(r.upi_display_name) : null,
      ownerIsDemoUpi: Number(r.is_demo_upi ?? 1) === 1,
      companyId: r.company_id ? String(r.company_id) : null,
      registrationNumber: String(r.registration_number),
      brand: String(r.brand),
      model: String(r.model),
      manufacturingYear: Number(r.manufacturing_year),
      dumperType: String(r.dumper_type),
      capacityTonnes: Number(r.capacity_tonnes),
      capacityCubicMeters: Number(r.capacity_cubic_meters),
      fuelType: String(r.fuel_type),
      locationCity: String(r.location_city),
      locationState: String(r.location_state),
      dailyRatePaise: Number(r.daily_rate_paise),
      monthlyRatePaise: Number(r.monthly_rate_paise),
      hourlyRatePaise: Number(r.hourly_rate_paise),
      tripRatePaise: Number(r.trip_rate_paise),
      perKmRatePaise: Number(r.per_km_rate_paise),
      pricingType: r.pricing_type as VehicleDTO['pricingType'],
      status: r.status as VehicleDTO['status'],
      listingVerified: Number(r.listing_verified) === 1,
      imageUrl: String(r.image_url),
      description: String(r.description || ''),
      gpsDeviceId: r.gps_device_id ? String(r.gps_device_id) : null,
      documents: mappedDocs,
      createdAt: String(r.created_at),
    };
  });
}

export function createVehiclesRouter(db: DatabaseSync): Router {
  const router = Router();

  // Public Marketplace Search & Filter
  router.get('/', optionalAuth(db), (req: AuthedRequest, res) => {
    const q = safeText(req.query.q, 80).toLowerCase();
    const city = safeText(req.query.city, 60);
    const dumperType = safeText(req.query.dumperType, 80);
    const status = safeText(req.query.status, 40);
    const minCapacity = Number(req.query.minCapacity || 0);
    const maxDailyPaise = Number(req.query.maxDailyPaise || 0);
    const sort = safeText(req.query.sort, 30);

    const conditions: string[] = ["v.status != 'suspended'"];
    const params: Array<string | number> = [];

    if (q) {
      conditions.push(
        '(LOWER(v.brand) LIKE ? OR LOWER(v.model) LIKE ? OR LOWER(v.dumper_type) LIKE ? OR LOWER(v.location_city) LIKE ? OR LOWER(v.registration_number) LIKE ?)'
      );
      const pattern = `%${q}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }
    if (city) {
      conditions.push('LOWER(v.location_city) = LOWER(?)');
      params.push(city);
    }
    if (dumperType) {
      conditions.push('LOWER(v.dumper_type) LIKE ?');
      params.push(`%${dumperType.toLowerCase()}%`);
    }
    if (status) {
      conditions.push('v.status = ?');
      params.push(status);
    }
    if (minCapacity > 0) {
      conditions.push('v.capacity_tonnes >= ?');
      params.push(minCapacity);
    }
    if (maxDailyPaise > 0) {
      conditions.push('v.daily_rate_paise <= ?');
      params.push(maxDailyPaise);
    }

    let orderBy = "CASE WHEN v.status = 'available' THEN 0 ELSE 1 END, v.daily_rate_paise ASC";
    if (sort === 'price_desc') orderBy = 'v.daily_rate_paise DESC';
    else if (sort === 'capacity_desc') orderBy = 'v.capacity_tonnes DESC';
    else if (sort === 'newest') orderBy = 'v.created_at DESC';

    const sql = `
      SELECT v.*, u.name AS owner_name, u.verification_status AS owner_verification_status,
             COALESCE(op.business_name, u.business_name, u.name) AS owner_business_name,
             op.upi_id, op.upi_display_name, op.is_demo_upi
      FROM vehicles v
      JOIN users u ON u.id = v.owner_id
      LEFT JOIN owner_profiles op ON op.user_id = u.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY ${orderBy}
    `;

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json({ vehicles: hydrateVehicles(db, rows, Boolean(req.authUser)) });
  });

  // Owner's own vehicles (scoped strictly to owner or company tenant)
  router.get('/mine', requireAuth(db), requireRole('dumper_owner', 'company_manager', 'admin'), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    let sql = `
      SELECT v.*, u.name AS owner_name, u.verification_status AS owner_verification_status,
             COALESCE(op.business_name, u.business_name, u.name) AS owner_business_name,
             op.upi_id, op.upi_display_name, op.is_demo_upi
      FROM vehicles v
      JOIN users u ON u.id = v.owner_id
      LEFT JOIN owner_profiles op ON op.user_id = u.id
    `;
    let rows: Array<Record<string, unknown>>;
    if (user.role === 'admin') {
      rows = db.prepare(`${sql} ORDER BY v.created_at DESC`).all() as Array<Record<string, unknown>>;
    } else if (user.role === 'company_manager' && user.companyId) {
      rows = db
        .prepare(`${sql} WHERE v.company_id = ? OR v.owner_id = ? ORDER BY v.created_at DESC`)
        .all(user.companyId, user.id) as Array<Record<string, unknown>>;
    } else {
      rows = db
        .prepare(`${sql} WHERE v.owner_id = ? ORDER BY v.created_at DESC`)
        .all(user.id) as Array<Record<string, unknown>>;
    }
    res.json({ vehicles: hydrateVehicles(db, rows) });
  });

  // Public Vehicle Detail + Simulated GPS notice
  router.get('/:id', optionalAuth(db), (req: AuthedRequest, res) => {
    const row = db
      .prepare(
        `SELECT v.*, u.name AS owner_name, u.verification_status AS owner_verification_status,
                COALESCE(op.business_name, u.business_name, u.name) AS owner_business_name,
                op.upi_id, op.upi_display_name, op.is_demo_upi, op.bio AS owner_bio, op.city AS owner_city
         FROM vehicles v
         JOIN users u ON u.id = v.owner_id
         LEFT JOIN owner_profiles op ON op.user_id = u.id
         WHERE v.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }

    const [vehicle] = hydrateVehicles(db, [row], Boolean(req.authUser));
    const bookings = db
      .prepare(
        `SELECT b.booking_code, b.start_date, b.end_date, b.status
         FROM booking_items bi
         JOIN bookings b ON b.id = bi.booking_id
         WHERE bi.vehicle_id = ? AND b.status IN ('accepted','agreement_pending','confirmed','active')
         ORDER BY b.start_date ASC`
      )
      .all(vehicle.id);

    const maintenance = db
      .prepare(`SELECT * FROM maintenance_records WHERE vehicle_id = ? ORDER BY service_date DESC LIMIT 5`)
      .all(vehicle.id);

    // Clearly labeled simulated GPS architecture until live hardware API credentials are configured
    const gpsConfigured = Boolean(process.env.GPS_PROVIDER_API_KEY);
    const telemetry = {
      isSimulated: !gpsConfigured,
      statusLabel: gpsConfigured
        ? 'Connected GPS Feed'
        : 'Simulated / Demo Telemetry (GPS hardware API key not configured)',
      deviceId: vehicle.gpsDeviceId || `GPS-SIM-${vehicle.registrationNumber}`,
      lastKnownCity: vehicle.locationCity,
      geofenceState: vehicle.status === 'currently_rented' ? 'Inside Assigned Project Geofence (Simulated)' : 'Home Yard Staging (Simulated)',
      engineHoursToday: vehicle.status === 'currently_rented' ? 7.4 : 0.0,
      distanceTodayKm: vehicle.status === 'currently_rented' ? 68 : 0,
    };

    res.json({
      vehicle,
      ownerMeta: {
        city: String(row.owner_city || vehicle.locationCity),
        bio: String(row.owner_bio || ''),
      },
      reservedWindows: bookings,
      maintenanceHistory: maintenance,
      telemetry,
    });
  });

  router.post('/:id/check-availability', (req, res) => {
    const startDate = safeText(req.body?.startDate, 10);
    const endDate = safeText(req.body?.endDate, 10);
    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
      res.status(400).json({ error: 'Valid startDate and endDate (YYYY-MM-DD) are required.' });
      return;
    }
    const result = checkVehicleAvailability(db, req.params.id, startDate, endDate);
    res.json(result);
  });

  router.post(
    '/',
    requireAuth(db),
    requireRole('dumper_owner', 'company_manager', 'admin'),
    requireVerifiedUser(),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const registrationNumber = safeText(req.body?.registrationNumber, 24).toUpperCase();
      const brand = safeText(req.body?.brand, 60);
      const model = safeText(req.body?.model, 80);
      const manufacturingYear = Number(req.body?.manufacturingYear || 2024);
      const dumperType = safeText(req.body?.dumperType, 80);
      const capacityTonnes = Number(req.body?.capacityTonnes || 0);
      const capacityCubicMeters = Number(req.body?.capacityCubicMeters || 14);
      const fuelType = safeText(req.body?.fuelType, 30) || 'Diesel';
      const locationCity = safeText(req.body?.locationCity, 60);
      const locationState = safeText(req.body?.locationState, 60);
      const dailyRatePaise = Math.round(Number(req.body?.dailyRateInr || 0) * 100);
      const monthlyRatePaise = Math.round(Number(req.body?.monthlyRateInr || 0) * 100);
      const hourlyRatePaise = Math.round(Number(req.body?.hourlyRateInr || 0) * 100);
      const tripRatePaise = Math.round(Number(req.body?.tripRateInr || 0) * 100);
      const perKmRatePaise = Math.round(Number(req.body?.perKmRateInr || 0) * 100);
      const pricingType = safeText(req.body?.pricingType, 20) || 'daily';
      const description = safeText(req.body?.description, 500);
      const imageUrl =
        safeText(req.body?.imageUrl, 240) || '/src/assets/images/dumper_tata_signa_1796100037885.jpg';

      if (
        !imageUrl.startsWith('/src/assets/') &&
        !imageUrl.startsWith('https://')
      ) {
        res.status(400).json({ error: 'Vehicle imageUrl must be a local /src/assets/ path or an https:// URL.' });
        return;
      }
      if (!Number.isFinite(manufacturingYear) || manufacturingYear < 1990 || manufacturingYear > 2035) {
        res.status(400).json({ error: 'Manufacturing year must be between 1990 and 2035.' });
        return;
      }
      if (
        !Number.isFinite(capacityCubicMeters) ||
        capacityCubicMeters <= 0 ||
        [monthlyRatePaise, hourlyRatePaise, tripRatePaise, perKmRatePaise].some(
          (v) => !Number.isFinite(v) || v < 0
        )
      ) {
        res.status(400).json({ error: 'Vehicle capacity and optional rates must be valid non-negative numbers.' });
        return;
      }
      if (
        !registrationNumber ||
        !brand ||
        !model ||
        !dumperType ||
        !locationCity ||
        !Number.isFinite(capacityTonnes) ||
        capacityTonnes <= 0 ||
        !Number.isFinite(dailyRatePaise) ||
        dailyRatePaise <= 0
      ) {
        res.status(400).json({
          error: 'Registration number, brand, model, dumper type, city, capacity, and positive daily rate are required.',
        });
        return;
      }

      const docInputs = [
        ['rc', safeText(req.body?.rcNumber, 40) || `RC-${registrationNumber}`, safeText(req.body?.rcExpiry, 10) || '2029-12-31'],
        ['insurance', safeText(req.body?.insuranceNumber, 40) || `INS-${registrationNumber}`, safeText(req.body?.insuranceExpiry, 10) || '2027-06-30'],
        ['fitness', safeText(req.body?.fitnessNumber, 40) || `FIT-${registrationNumber}`, safeText(req.body?.fitnessExpiry, 10) || '2027-06-30'],
        ['permit', safeText(req.body?.permitNumber, 40) || `PRM-${registrationNumber}`, safeText(req.body?.permitExpiry, 10) || '2028-03-31'],
      ];
      if (docInputs.some(([, , exp]) => !isValidIsoDate(exp))) {
        res.status(400).json({ error: 'Compliance document expiry dates must use valid YYYY-MM-DD format.' });
        return;
      }

      const dup = db
        .prepare(`SELECT id FROM vehicles WHERE registration_number = ?`)
        .get(registrationNumber);
      if (dup) {
        res.status(409).json({ error: 'A vehicle with this registration number is already listed.' });
        return;
      }

      const vehicleId = `veh_${crypto.randomUUID().slice(0, 10)}`;
      const nowIso = new Date().toISOString();
      const today = todayIsoDate();

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `INSERT INTO vehicles (
            id, owner_id, company_id, registration_number, brand, model, manufacturing_year, dumper_type,
            capacity_tonnes, capacity_cubic_meters, fuel_type, location_city, location_state,
            daily_rate_paise, monthly_rate_paise, hourly_rate_paise, trip_rate_paise, per_km_rate_paise,
            pricing_type, status, listing_verified, image_url, description, gps_device_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', 1, ?, ?, ?, ?)`
        ).run(
          vehicleId,
          user.id,
          user.companyId,
          registrationNumber,
          brand,
          model,
          manufacturingYear,
          dumperType,
          capacityTonnes,
          capacityCubicMeters,
          fuelType,
          locationCity,
          locationState || 'Maharashtra',
          dailyRatePaise,
          monthlyRatePaise || dailyRatePaise * 24,
          hourlyRatePaise || Math.round(dailyRatePaise / 8),
          tripRatePaise || Math.round(dailyRatePaise / 3),
          perKmRatePaise || 6000,
          pricingType,
          imageUrl,
          description,
          `GPS-SIM-${registrationNumber}`,
          nowIso
        );

        for (const [docType, docNumber, expiryDate] of docInputs) {
          const docStatus = expiryDate < today ? 'expired' : 'valid';
          db.prepare(
            `INSERT INTO vehicle_documents (id, vehicle_id, doc_type, doc_number, expiry_date, status, file_name, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            `doc_${vehicleId}_${docType}`,
            vehicleId,
            docType,
            docNumber,
            expiryDate,
            docStatus,
            `${docType}_${registrationNumber.toLowerCase()}.pdf`,
            nowIso
          );
        }

        logAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: 'VEHICLE_CREATED',
          entityType: 'vehicle',
          entityId: vehicleId,
          details: { registrationNumber, brand, model },
        });
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const row = db
        .prepare(
          `SELECT v.*, u.name AS owner_name, u.verification_status AS owner_verification_status,
                  COALESCE(op.business_name, u.business_name, u.name) AS owner_business_name,
                  op.upi_id, op.upi_display_name, op.is_demo_upi
           FROM vehicles v
           JOIN users u ON u.id = v.owner_id
           LEFT JOIN owner_profiles op ON op.user_id = u.id
           WHERE v.id = ?`
        )
        .get(vehicleId) as Record<string, unknown>;

      res.status(201).json({ vehicle: hydrateVehicles(db, [row])[0] });
    }
  );

  router.patch(
    '/:id',
    requireAuth(db),
    requireRole('dumper_owner', 'company_manager', 'admin'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const vehicle = db.prepare(`SELECT * FROM vehicles WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!vehicle) {
        res.status(404).json({ error: 'Vehicle not found.' });
        return;
      }

      const sameOwner = String(vehicle.owner_id) === user.id;
      const sameCompany =
        user.role === 'company_manager' && user.companyId && vehicle.company_id === user.companyId;
      if (user.role !== 'admin' && !sameOwner && !sameCompany) {
        res.status(403).json({ error: 'Not authorized to modify this vehicle.' });
        return;
      }

      const nextStatus = safeText(req.body?.status, 40) || String(vehicle.status);
      if (
        !['available', 'booked', 'currently_rented', 'under_maintenance', 'temporarily_unavailable', 'suspended'].includes(
          nextStatus
        )
      ) {
        res.status(400).json({ error: 'Invalid vehicle status.' });
        return;
      }

      if (nextStatus === 'suspended' && user.role !== 'admin') {
        res.status(403).json({ error: 'Only platform admin may suspend listings.' });
        return;
      }

      const dailyRatePaise =
        req.body?.dailyRateInr !== undefined
          ? Math.round(Number(req.body.dailyRateInr) * 100)
          : Number(vehicle.daily_rate_paise);
      const monthlyRatePaise =
        req.body?.monthlyRateInr !== undefined
          ? Math.round(Number(req.body.monthlyRateInr) * 100)
          : Number(vehicle.monthly_rate_paise);
      if (!Number.isFinite(dailyRatePaise) || dailyRatePaise <= 0 || !Number.isFinite(monthlyRatePaise) || monthlyRatePaise <= 0) {
        res.status(400).json({ error: 'Vehicle daily and monthly rates must be positive numbers.' });
        return;
      }
      const locationCity = safeText(req.body?.locationCity, 60) || String(vehicle.location_city);

      db.prepare(
        `UPDATE vehicles SET status = ?, daily_rate_paise = ?, monthly_rate_paise = ?, location_city = ? WHERE id = ?`
      ).run(nextStatus, dailyRatePaise, monthlyRatePaise, locationCity, req.params.id);

      logAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'VEHICLE_UPDATED',
        entityType: 'vehicle',
        entityId: String(req.params.id),
        details: { nextStatus, dailyRatePaise, locationCity },
      });

      res.json({ message: 'Vehicle updated successfully.' });
    }
  );

  router.delete(
    '/:id',
    requireAuth(db),
    requireRole('dumper_owner', 'company_manager', 'admin'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const vehicle = db.prepare(`SELECT * FROM vehicles WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!vehicle) {
        res.status(404).json({ error: 'Vehicle not found.' });
        return;
      }
      const sameOwner = String(vehicle.owner_id) === user.id;
      const sameCompany =
        user.role === 'company_manager' && user.companyId && vehicle.company_id === user.companyId;
      if (user.role !== 'admin' && !sameOwner && !sameCompany) {
        res.status(403).json({ error: 'Not authorized to remove this vehicle.' });
        return;
      }

      const activeBooking = db
        .prepare(
          `SELECT b.booking_code FROM booking_items bi
           JOIN bookings b ON b.id = bi.booking_id
           WHERE bi.vehicle_id = ? AND b.status IN ('requested','under_negotiation','accepted','agreement_pending','confirmed','active')
           LIMIT 1`
        )
        .get(req.params.id) as { booking_code: string } | undefined;

      if (activeBooking) {
        res.status(409).json({
          error: `Cannot remove vehicle while booking ${activeBooking.booking_code} is active or pending.`,
          code: 'VEHICLE_HAS_ACTIVE_BOOKING',
        });
        return;
      }

      db.prepare(`UPDATE vehicles SET status = 'temporarily_unavailable' WHERE id = ?`).run(
        req.params.id
      );
      logAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'VEHICLE_DEACTIVATED',
        entityType: 'vehicle',
        entityId: String(req.params.id),
      });
      res.json({ message: 'Vehicle listing deactivated cleanly.' });
    }
  );

  return router;
}
