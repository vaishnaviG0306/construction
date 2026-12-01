import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function createDatabase(dbPath?: string): DatabaseSync {
  const resolvedPath =
    dbPath ||
    process.env.FLEETBRIDGE_DB_PATH ||
    path.resolve(process.cwd(), 'data', 'fleetbridge.db');

  if (resolvedPath !== ':memory:') {
    const dir = path.dirname(resolvedPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  initSchema(db);
  return db;
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      gstin TEXT,
      pan_masked TEXT,
      city TEXT,
      state TEXT,
      address TEXT,
      subscription_plan_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('dumper_owner','contractor','admin','company_manager')),
      business_name TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      consent_accepted INTEGER NOT NULL DEFAULT 0,
      verification_status TEXT NOT NULL DEFAULT 'not_submitted'
        CHECK(verification_status IN ('not_submitted','pending_verification','approved','rejected','additional_info_required')),
      verification_notes TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
      email_verified INTEGER NOT NULL DEFAULT 0,
      phone_verified INTEGER NOT NULL DEFAULT 0,
      company_id TEXT REFERENCES companies(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS company_memberships (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      company_role TEXT NOT NULL CHECK(company_role IN ('company_admin','fleet_manager','project_manager','accounts')),
      member_name TEXT NOT NULL,
      member_email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS owner_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      business_name TEXT NOT NULL,
      gst_number TEXT,
      city TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT '',
      upi_id TEXT,
      upi_display_name TEXT,
      bank_last4 TEXT,
      is_demo_upi INTEGER NOT NULL DEFAULT 1,
      bio TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contractor_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      business_name TEXT NOT NULL,
      gst_number TEXT,
      city TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT '',
      pan_last4 TEXT,
      specialization TEXT NOT NULL DEFAULT 'Civil Infrastructure',
      is_restricted INTEGER NOT NULL DEFAULT 0,
      restriction_reason TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      company_id TEXT REFERENCES companies(id),
      registration_number TEXT NOT NULL UNIQUE,
      brand TEXT NOT NULL,
      model TEXT NOT NULL,
      manufacturing_year INTEGER NOT NULL,
      dumper_type TEXT NOT NULL,
      capacity_tonnes REAL NOT NULL,
      capacity_cubic_meters REAL NOT NULL,
      fuel_type TEXT NOT NULL,
      location_city TEXT NOT NULL,
      location_state TEXT NOT NULL,
      daily_rate_paise INTEGER NOT NULL,
      monthly_rate_paise INTEGER NOT NULL,
      hourly_rate_paise INTEGER NOT NULL DEFAULT 0,
      trip_rate_paise INTEGER NOT NULL DEFAULT 0,
      per_km_rate_paise INTEGER NOT NULL DEFAULT 0,
      pricing_type TEXT NOT NULL DEFAULT 'daily',
      status TEXT NOT NULL DEFAULT 'available'
        CHECK(status IN ('available','booked','currently_rented','under_maintenance','temporarily_unavailable','suspended')),
      listing_verified INTEGER NOT NULL DEFAULT 0,
      image_url TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      gps_device_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vehicle_documents (
      id TEXT PRIMARY KEY,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL CHECK(doc_type IN ('rc','insurance','fitness','permit')),
      doc_number TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('valid','expiring_soon','expired','pending')),
      file_name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      contractor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      company_id TEXT REFERENCES companies(id),
      name TEXT NOT NULL,
      site_location TEXT NOT NULL,
      start_date TEXT NOT NULL,
      expected_completion_date TEXT NOT NULL,
      manager_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('planning','active','completed','on_hold')),
      budget_paise INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      booking_code TEXT NOT NULL UNIQUE,
      contractor_id TEXT NOT NULL REFERENCES users(id),
      owner_id TEXT NOT NULL REFERENCES users(id),
      company_id TEXT REFERENCES companies(id),
      project_id TEXT REFERENCES projects(id),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      pricing_model TEXT NOT NULL CHECK(pricing_model IN ('daily','monthly','hourly','per_trip','per_km')),
      quantity INTEGER NOT NULL DEFAULT 1,
      base_rate_paise INTEGER NOT NULL,
      additional_charges_paise INTEGER NOT NULL DEFAULT 0,
      total_estimated_paise INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'requested'
        CHECK(status IN ('draft','requested','under_negotiation','accepted','rejected','agreement_pending','confirmed','active','completed','cancelled','disputed')),
      notes TEXT NOT NULL DEFAULT '',
      negotiation_notes TEXT,
      handover_acknowledged_owner INTEGER NOT NULL DEFAULT 0,
      handover_acknowledged_contractor INTEGER NOT NULL DEFAULT 0,
      return_acknowledged_owner INTEGER NOT NULL DEFAULT 0,
      return_acknowledged_contractor INTEGER NOT NULL DEFAULT 0,
      handover_photos_json TEXT NOT NULL DEFAULT '[]',
      return_photos_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS booking_items (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
      rate_paise INTEGER NOT NULL,
      subtotal_paise INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_assignments (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
      booking_id TEXT REFERENCES bookings(id) ON DELETE CASCADE,
      assigned_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rental_agreements (
      id TEXT PRIMARY KEY,
      agreement_number TEXT NOT NULL UNIQUE,
      booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES users(id),
      contractor_id TEXT NOT NULL REFERENCES users(id),
      version INTEGER NOT NULL DEFAULT 1,
      template_name TEXT NOT NULL DEFAULT 'Standard Commercial Tipper Hire Template v1',
      payment_due_day INTEGER NOT NULL DEFAULT 5,
      grace_period_days INTEGER NOT NULL DEFAULT 3,
      late_fee_paise INTEGER NOT NULL DEFAULT 0,
      driver_responsibility TEXT NOT NULL,
      fuel_responsibility TEXT NOT NULL,
      maintenance_responsibility TEXT NOT NULL,
      major_repair_responsibility TEXT NOT NULL,
      damage_terms TEXT NOT NULL,
      cancellation_terms TEXT NOT NULL,
      dispute_terms TEXT NOT NULL,
      owner_accepted_at TEXT,
      contractor_accepted_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending_acceptance'
        CHECK(status IN ('draft','pending_acceptance','partially_accepted','active','amended','expired')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agreement_versions (
      id TEXT PRIMARY KEY,
      agreement_id TEXT NOT NULL REFERENCES rental_agreements(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      amended_by TEXT REFERENCES users(id),
      amendment_reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      invoice_number TEXT NOT NULL UNIQUE,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      agreement_id TEXT REFERENCES rental_agreements(id),
      owner_id TEXT NOT NULL REFERENCES users(id),
      contractor_id TEXT NOT NULL REFERENCES users(id),
      company_id TEXT REFERENCES companies(id),
      project_id TEXT REFERENCES projects(id),
      amount_paise INTEGER NOT NULL,
      paid_paise INTEGER NOT NULL DEFAULT 0,
      late_fee_paise INTEGER NOT NULL DEFAULT 0,
      due_date TEXT NOT NULL,
      grace_period_days INTEGER NOT NULL DEFAULT 3,
      grace_end_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending','due','partially_paid','paid','overdue','disputed')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id TEXT PRIMARY KEY,
      invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      description TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_price_paise INTEGER NOT NULL,
      total_paise INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      invoice_id TEXT NOT NULL REFERENCES invoices(id),
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      contractor_id TEXT NOT NULL REFERENCES users(id),
      owner_id TEXT NOT NULL REFERENCES users(id),
      method TEXT NOT NULL CHECK(method IN ('direct_upi','gateway_razorpay')),
      amount_paise INTEGER NOT NULL,
      utr_reference TEXT,
      receipt_file_name TEXT,
      receipt_data_url TEXT,
      gateway_order_id TEXT,
      gateway_payment_id TEXT,
      status TEXT NOT NULL DEFAULT 'submitted'
        CHECK(status IN ('submitted','processing','verified','paid','failed','rejected','disputed','refunded')),
      verification_notes TEXT,
      verified_by TEXT REFERENCES users(id),
      verified_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_utr_unique
      ON payments(utr_reference)
      WHERE utr_reference IS NOT NULL AND status IN ('submitted','verified','paid');

    CREATE TABLE IF NOT EXISTS payment_attempts (
      id TEXT PRIMARY KEY,
      invoice_id TEXT NOT NULL REFERENCES invoices(id),
      gateway_order_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      amount_paise INTEGER NOT NULL,
      status TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_disputes (
      id TEXT PRIMARY KEY,
      invoice_id TEXT NOT NULL REFERENCES invoices(id),
      payment_id TEXT REFERENCES payments(id),
      raised_by TEXT NOT NULL REFERENCES users(id),
      against_user_id TEXT NOT NULL REFERENCES users(id),
      reason TEXT NOT NULL,
      description TEXT NOT NULL,
      evidence_notes TEXT,
      status TEXT NOT NULL DEFAULT 'open'
        CHECK(status IN ('open','under_review','resolved_contractor','resolved_owner','closed')),
      resolution_notes TEXT,
      resolved_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS payment_extensions (
      id TEXT PRIMARY KEY,
      invoice_id TEXT NOT NULL REFERENCES invoices(id),
      contractor_id TEXT NOT NULL REFERENCES users(id),
      owner_id TEXT NOT NULL REFERENCES users(id),
      requested_due_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      reviewed_by TEXT REFERENCES users(id),
      review_notes TEXT,
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS account_restrictions (
      id TEXT PRIMARY KEY,
      contractor_id TEXT NOT NULL REFERENCES users(id),
      triggered_by_invoice_id TEXT REFERENCES invoices(id),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','lifted','overridden')),
      activated_at TEXT NOT NULL,
      lifted_at TEXT,
      override_by TEXT REFERENCES users(id),
      override_reason TEXT
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      event_key TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link_path TEXT NOT NULL DEFAULT '/dashboard',
      is_read INTEGER NOT NULL DEFAULT 0,
      channel TEXT NOT NULL DEFAULT 'in_app',
      created_at TEXT NOT NULL,
      UNIQUE(user_id, event_key)
    );

    CREATE TABLE IF NOT EXISTS maintenance_records (
      id TEXT PRIMARY KEY,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES users(id),
      service_type TEXT NOT NULL,
      description TEXT NOT NULL,
      cost_paise INTEGER NOT NULL DEFAULT 0,
      service_date TEXT NOT NULL,
      next_due_date TEXT,
      downtime_days INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','in_progress','completed')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS damage_reports (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
      reported_by TEXT NOT NULL REFERENCES users(id),
      severity TEXT NOT NULL CHECK(severity IN ('minor','moderate','major')),
      description TEXT NOT NULL,
      estimated_repair_paise INTEGER NOT NULL DEFAULT 0,
      photo_ref TEXT,
      status TEXT NOT NULL DEFAULT 'reported' CHECK(status IN ('reported','acknowledged','disputed','resolved')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      category TEXT NOT NULL CHECK(category IN ('payment_issue','booking_issue','vehicle_damage','agreement_issue','account_verification','technical_issue','other')),
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      attachment_name TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved','closed')),
      assigned_to TEXT REFERENCES users(id),
      admin_response TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details_json TEXT NOT NULL,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_plans (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      monthly_price_paise INTEGER NOT NULL,
      max_vehicles INTEGER NOT NULL,
      max_projects INTEGER NOT NULL,
      features_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
      status TEXT NOT NULL DEFAULT 'active',
      current_period_end TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_vehicles_owner ON vehicles(owner_id);
    CREATE INDEX IF NOT EXISTS idx_vehicles_status ON vehicles(status);
    CREATE INDEX IF NOT EXISTS idx_bookings_contractor ON bookings(contractor_id);
    CREATE INDEX IF NOT EXISTS idx_bookings_owner ON bookings(owner_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_contractor ON invoices(contractor_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
    CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_restrictions_contractor ON account_restrictions(contractor_id, status);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
  `);
}
