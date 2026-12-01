import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './security.ts';
import { addDaysIso, reconcileInvoiceAndRestrictions, todayIsoDate } from './services/accountability.ts';

export const DEMO_PASSWORD = 'FleetBridge@2026';

export function seedDatabase(db: DatabaseSync): void {
  const existingAdmin = db
    .prepare(`SELECT id FROM users WHERE email = 'admin@fleetbridge.in'`)
    .get();
  if (existingAdmin) {
    reconcileInvoiceAndRestrictions(db);
    return;
  }

  const today = todayIsoDate();
  const nowIso = new Date().toISOString();
  const pwHash = hashPassword(DEMO_PASSWORD);

  // Platform settings
  const settings = [
    ['default_grace_period_days', '3'],
    ['reminder_days_before_due', '3'],
    ['late_fee_enabled', 'true'],
    ['max_default_late_fee_paise', '250000'],
    ['require_doc_verification_for_listing', 'true'],
    ['legal_template_disclaimer', 'Standard templates are configurable starting points and must undergo jurisdiction-specific legal review before commercial deployment.'],
  ];
  for (const [k, v] of settings) {
    db.prepare(`INSERT OR IGNORE INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)`).run(k, v, nowIso);
  }

  // Subscription plans
  const plans = [
    ['plan_owner_starter', 'owner_starter', 'Owner Starter', 0, 5, 2, JSON.stringify(['Up to 5 dumpers', 'Direct UPI & QR verification', 'Digital agreements & PDF invoices', 'Cross-owner payment protection'])],
    ['plan_fleet_pro', 'fleet_pro', 'Fleet Pro', 299900, 25, 15, JSON.stringify(['Up to 25 dumpers', 'Maintenance & damage ledger', 'Multi-project cost allocation', 'Priority dispute desk & CSV exports'])],
    ['plan_enterprise', 'enterprise_tenant', 'Enterprise Multi-Tenant', 999900, 250, 100, JSON.stringify(['Unlimited team roles & tenant isolation', 'Custom legal agreement templates', 'GPS telemetry & Razorpay webhook APIs', 'Dedicated SLA & audit export'])],
  ];
  for (const p of plans) {
    db.prepare(
      `INSERT OR IGNORE INTO subscription_plans (id, code, name, monthly_price_paise, max_vehicles, max_projects, features_json) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(...p);
  }

  // Companies (Tenant 1: BharatBuild Infrastructure Corp, Tenant 2: Deccan Highway Ventures for isolation testing)
  db.prepare(
    `INSERT INTO companies (id, name, gstin, pan_masked, city, state, address, subscription_plan_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'comp_bharatbuild',
    'BharatBuild Infrastructure Corp',
    '27AABCB4821K1Z9',
    'AABCB****K',
    'Mumbai',
    'Maharashtra',
    'Plot 44, BKC Infra Tower, Mumbai 400051',
    'plan_enterprise',
    nowIso
  );
  db.prepare(
    `INSERT INTO companies (id, name, gstin, pan_masked, city, state, address, subscription_plan_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'comp_kaveri_infra',
    'Kaveri Highways & Bridges Pvt Ltd',
    '29AAACK9912M1Z4',
    'AAACK****M',
    'Bengaluru',
    'Karnataka',
    '19th Main, Indiranagar Stage 2, Bengaluru 560038',
    'plan_fleet_pro',
    nowIso
  );

  db.prepare(
    `INSERT INTO subscriptions (id, company_id, plan_id, status, current_period_end, created_at)
     VALUES (?, ?, ?, 'active', ?, ?)`
  ).run('sub_bharatbuild', 'comp_bharatbuild', 'plan_enterprise', addDaysIso(today, 180), nowIso);

  // Users: 1 Admin, 3 Owners, 3 Contractors, 1 Company Fleet Manager
  const users: Array<[string, string, string, string, string, string, string, string, string | null]> = [
    ['usr_admin', 'Vikramaditya Kulkarni', 'admin@fleetbridge.in', '+919800000001', 'admin', 'FleetBridge Platform Ops', 'Bengaluru, Karnataka', 'approved', null],
    ['usr_owner_a', 'Rajesh Patil', 'rajesh.patil@patilinfra.in', '+919820111001', 'dumper_owner', 'Patil Earthmovers & Fleet', 'Wakad Yard, Pune, Maharashtra', 'approved', null],
    ['usr_owner_b', 'Vikram Singh', 'vikram.singh@shaktihaulage.in', '+919845222002', 'dumper_owner', 'Shakti Heavy Haulage', 'Peenya Industrial Area, Bengaluru, Karnataka', 'approved', null],
    ['usr_owner_c', 'Meera Deshmukh', 'meera.deshmukh@deccantippers.in', '+919849333003', 'dumper_owner', 'Deccan Tippers Pvt Ltd', 'Patancheru Yard, Hyderabad, Telangana', 'approved', null],
    ['usr_contractor_1', 'Arjun Mehta', 'arjun.mehta@metrobuild.in', '+919811444001', 'contractor', 'MetroBuild Civil Infra', 'Baner Highway Site, Pune, Maharashtra', 'approved', null],
    ['usr_contractor_2', 'Suresh Nair', 'suresh.nair@kaveriroads.in', '+919844555002', 'contractor', 'Kaveri Highways & Bridges', 'Whitefield Ring Road, Bengaluru, Karnataka', 'approved', 'comp_kaveri_infra'],
    ['usr_contractor_3', 'Ananya Rao', 'ananya.rao@vertexurban.in', '+919866666003', 'contractor', 'Vertex Urban Projects', 'Gachibowli Corridor, Hyderabad, Telangana', 'approved', null],
    ['usr_company_mgr', 'Rohan Deshpande', 'fleet.ops@bharatbuildcorp.in', '+919822777004', 'company_manager', 'BharatBuild Infrastructure Corp', 'BKC Infra Tower, Mumbai, Maharashtra', 'approved', 'comp_bharatbuild'],
  ];

  for (const [id, name, email, phone, role, businessName, address, verificationStatus, companyId] of users) {
    db.prepare(
      `INSERT INTO users (id, name, email, phone, password_hash, role, business_name, address, consent_accepted, verification_status, status, email_verified, phone_verified, company_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'active', 1, 1, ?, ?, ?)`
    ).run(id, name, email, phone, pwHash, role, businessName, address, verificationStatus, companyId, nowIso, nowIso);
  }

  // Company memberships for Tenant Isolation demo
  db.prepare(
    `INSERT INTO company_memberships (id, company_id, user_id, company_role, member_name, member_email, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
  ).run('mem_1', 'comp_bharatbuild', 'usr_company_mgr', 'company_admin', 'Rohan Deshpande', 'fleet.ops@bharatbuildcorp.in', nowIso);
  db.prepare(
    `INSERT INTO company_memberships (id, company_id, user_id, company_role, member_name, member_email, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
  ).run('mem_2', 'comp_bharatbuild', 'usr_company_mgr', 'fleet_manager', 'Karthik Iyer (Fleet Ops)', 'karthik.iyer@bharatbuildcorp.in', nowIso);
  db.prepare(
    `INSERT INTO company_memberships (id, company_id, user_id, company_role, member_name, member_email, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
  ).run('mem_3', 'comp_kaveri_infra', 'usr_contractor_2', 'company_admin', 'Suresh Nair', 'suresh.nair@kaveriroads.in', nowIso);

  // Owner Profiles (Demo UPI IDs clearly flagged is_demo_upi = 1)
  db.prepare(
    `INSERT INTO owner_profiles (user_id, business_name, gst_number, city, state, upi_id, upi_display_name, bank_last4, is_demo_upi, bio, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run('usr_owner_a', 'Patil Earthmovers & Fleet', '27AABCP1234L1Z2', 'Pune', 'Maharashtra', 'patilfleet@okaxis', 'Patil Earthmovers (Demo UPI)', '4821', '14-unit tipper and rock dumper operator serving Pune Ring Road and Mumbai Expressway packages.', nowIso);

  db.prepare(
    `INSERT INTO owner_profiles (user_id, business_name, gst_number, city, state, upi_id, upi_display_name, bank_last4, is_demo_upi, bio, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run('usr_owner_b', 'Shakti Heavy Haulage', '29AABCS5678P1Z5', 'Bengaluru', 'Karnataka', 'shaktihaul@ybl', 'Shakti Heavy Haulage (Demo UPI)', '9104', 'High-capacity 10-wheeler and 12-wheeler hydraulic tippers for highway and metro rail earthmoving.', nowIso);

  db.prepare(
    `INSERT INTO owner_profiles (user_id, business_name, gst_number, city, state, upi_id, upi_display_name, bank_last4, is_demo_upi, bio, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run('usr_owner_c', 'Deccan Tippers Pvt Ltd', '36AABCD9012Q1Z8', 'Hyderabad', 'Telangana', 'deccantip@icici', 'Deccan Tippers Pvt Ltd (Demo UPI)', '3376', 'Commercial quarry, aggregate, and bulk soil haulage fleet across Telangana and Andhra Pradesh.', nowIso);

  db.prepare(
    `INSERT INTO owner_profiles (user_id, business_name, gst_number, city, state, upi_id, upi_display_name, bank_last4, is_demo_upi, bio, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run('usr_company_mgr', 'BharatBuild Infrastructure Corp', '27AABCB4821K1Z9', 'Mumbai', 'Maharashtra', 'bharatbuild@hdfcbank', 'BharatBuild Corp (Demo UPI)', '7712', 'Internal & partner heavy construction fleet division.', nowIso);

  // Contractor Profiles
  db.prepare(
    `INSERT INTO contractor_profiles (user_id, business_name, gst_number, city, state, pan_last4, specialization, is_restricted, restriction_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`
  ).run('usr_contractor_1', 'MetroBuild Civil Infra', '27AADCM3411R1Z1', 'Pune', 'Maharashtra', '3411R', 'Metro Rail & Urban Excavation', nowIso);

  db.prepare(
    `INSERT INTO contractor_profiles (user_id, business_name, gst_number, city, state, pan_last4, specialization, is_restricted, restriction_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`
  ).run('usr_contractor_2', 'Kaveri Highways & Bridges', '29AAACK9912M1Z4', 'Bengaluru', 'Karnataka', '9912M', 'National Highway Earthwork', nowIso);

  db.prepare(
    `INSERT INTO contractor_profiles (user_id, business_name, gst_number, city, state, pan_last4, specialization, is_restricted, restriction_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`
  ).run('usr_contractor_3', 'Vertex Urban Projects', '36AABCV7120E1Z7', 'Hyderabad', 'Telangana', '7120E', 'Commercial Foundations & Grading', nowIso);

  // 12 Sample Dumpers
  const img1 = '/src/assets/images/dumper_tata_signa_1796100037885.jpg';
  const img2 = '/src/assets/images/dumper_ashok_leyland_1796100038732.jpg';
  const img3 = '/src/assets/images/dumper_bharatbenz_hd_1796100037998.jpg';
  const img4 = '/src/assets/images/dumper_volvo_fm_1796100038579.jpg';

  const vehicles: Array<[string, string, string | null, string, string, string, number, string, number, number, string, string, string, number, number, number, number, number, string, string, string]> = [
    ['veh_1', 'usr_owner_a', null, 'MH12TR4821', 'Tata Motors', 'Signa 3525.K', 2024, '12-Wheeler Rock Tipper', 25, 18.5, 'Diesel', 'Pune', 'Maharashtra', 380000, 8000000, 55000, 140000, 6500, 'monthly', 'currently_rented', img1],
    ['veh_2', 'usr_owner_a', null, 'MH12TR4822', 'Tata Motors', 'Signa 2823.K', 2023, '10-Wheeler Box Tipper', 19, 14.0, 'Diesel', 'Pune', 'Maharashtra', 320000, 7200000, 48000, 115000, 5500, 'daily', 'available', img3],
    ['veh_3', 'usr_owner_a', null, 'MH14QW9011', 'BharatBenz', '2823C Heavy Tipper', 2024, '10-Wheeler Mining Tipper', 22, 16.0, 'Diesel', 'Mumbai', 'Maharashtra', 350000, 7600000, 52000, 125000, 6000, 'daily', 'available', img3],
    ['veh_4', 'usr_owner_a', null, 'MH31DM1180', 'Ashok Leyland', 'AVTR 2820 Tipper', 2022, '10-Wheeler Soil Tipper', 18, 13.5, 'Diesel', 'Nagpur', 'Maharashtra', 290000, 6600000, 44000, 105000, 5000, 'daily', 'under_maintenance', img2],
    ['veh_5', 'usr_owner_b', null, 'KA01HT7720', 'Volvo', 'FMX 460 8x4', 2024, 'Heavy Quarry Dumper', 32, 23.0, 'Diesel', 'Bengaluru', 'Karnataka', 520000, 11500000, 75000, 185000, 8500, 'daily', 'currently_rented', img4],
    ['veh_6', 'usr_owner_b', null, 'KA04HT3309', 'Ashok Leyland', 'AVTR 3520', 2023, '12-Wheeler Aggregate Tipper', 24, 18.0, 'Diesel', 'Bengaluru', 'Karnataka', 360000, 7900000, 52000, 130000, 6200, 'daily', 'available', img2],
    ['veh_7', 'usr_owner_b', null, 'KA05HT8841', 'Tata Motors', 'Prima 2830.K', 2024, '10-Wheeler Highway Tipper', 21, 16.0, 'Diesel', 'Bengaluru', 'Karnataka', 340000, 7400000, 50000, 120000, 5800, 'daily', 'available', img1],
    ['veh_8', 'usr_owner_b', null, 'TN09DP5540', 'BharatBenz', '3528C Tipper', 2023, '12-Wheeler Bulk Tipper', 26, 20.0, 'Diesel', 'Chennai', 'Tamil Nadu', 390000, 8400000, 56000, 145000, 6800, 'daily', 'available', img3],
    ['veh_9', 'usr_owner_c', null, 'TS08EQ6120', 'Tata Motors', 'Signa 2825.TK', 2024, '10-Wheeler Hydraulic Tipper', 20, 15.0, 'Diesel', 'Hyderabad', 'Telangana', 310000, 6900000, 46000, 110000, 5400, 'daily', 'available', img1],
    ['veh_10', 'usr_owner_c', null, 'TS09EQ2294', 'Volvo', 'FM 420 Tipper', 2023, '12-Wheeler Rock Dumper', 28, 21.0, 'Diesel', 'Hyderabad', 'Telangana', 460000, 9800000, 66000, 165000, 7600, 'daily', 'booked', img4],
    ['veh_11', 'usr_owner_c', null, 'GJ05BX4419', 'Ashok Leyland', '2518 Tipper', 2022, '6-Wheeler Urban Tipper', 14, 10.5, 'Diesel', 'Surat', 'Gujarat', 260000, 5800000, 39000, 95000, 4600, 'daily', 'available', img2],
    ['veh_12', 'usr_company_mgr', 'comp_bharatbuild', 'MH01BB9001', 'BharatBenz', '3528C Fleet Unit', 2024, '12-Wheeler Company Dumper', 26, 19.5, 'Diesel', 'Mumbai', 'Maharashtra', 400000, 8600000, 58000, 150000, 7000, 'monthly', 'available', img3],
  ];

  for (const v of vehicles) {
    const [
      id, ownerId, companyId, reg, brand, model, year, dumperType, capT, capM3, fuel, city, state,
      dailyP, monthlyP, hourlyP, tripP, kmP, pricingType, status, imgUrl
    ] = v;
    db.prepare(
      `INSERT INTO vehicles (
        id, owner_id, company_id, registration_number, brand, model, manufacturing_year, dumper_type,
        capacity_tonnes, capacity_cubic_meters, fuel_type, location_city, location_state,
        daily_rate_paise, monthly_rate_paise, hourly_rate_paise, trip_rate_paise, per_km_rate_paise,
        pricing_type, status, listing_verified, image_url, description, gps_device_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
    ).run(
      id, ownerId, companyId, reg, brand, model, year, dumperType, capT, capM3, fuel, city, state,
      dailyP, monthlyP, hourlyP, tripP, kmP, pricingType, status, imgUrl,
      `${year} ${brand} ${model} (${capT}T / ${capM3}m³) maintained to commercial infrastructure site standards with verified compliance paperwork.`,
      `GPS-SIM-${reg}`,
      nowIso
    );

    // Documents for each vehicle (veh_2 has an expiring-soon insurance alert!)
    const insExpiry = id === 'veh_2' ? addDaysIso(today, 9) : addDaysIso(today, 220);
    const insStatus = id === 'veh_2' ? 'expiring_soon' : 'valid';
    const docs: Array<[string, string, string, string, string]> = [
      ['rc', `RC-${reg}`, addDaysIso(today, 900), 'valid', `rc_${reg.toLowerCase()}.pdf`],
      ['insurance', `INS-${reg}-26`, insExpiry, insStatus, `insurance_${reg.toLowerCase()}.pdf`],
      ['fitness', `FIT-${reg}-26`, addDaysIso(today, 180), 'valid', `fitness_${reg.toLowerCase()}.pdf`],
      ['permit', `PRM-NP-${reg.slice(0, 4)}`, addDaysIso(today, 310), 'valid', `permit_${reg.toLowerCase()}.pdf`],
    ];
    for (const [docType, docNum, exp, docStatus, fname] of docs) {
      db.prepare(
        `INSERT INTO vehicle_documents (id, vehicle_id, doc_type, doc_number, expiry_date, status, file_name, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(`doc_${id}_${docType}`, id, docType, docNum, exp, docStatus, fname, nowIso);
    }
  }

  // Projects
  db.prepare(
    `INSERT INTO projects (id, contractor_id, company_id, name, site_location, start_date, expected_completion_date, manager_name, status, budget_paise, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('proj_metro_pune', 'usr_contractor_1', null, 'Pune Metro Line-3 Earthwork Pkg 2', 'Hinjewadi - Balewadi Corridor, Pune', addDaysIso(today, -45), addDaysIso(today, 140), 'Arjun Mehta', 'active', 45000000, nowIso);

  db.prepare(
    `INSERT INTO projects (id, contractor_id, company_id, name, site_location, start_date, expected_completion_date, manager_name, status, budget_paise, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('proj_kaveri_nh44', 'usr_contractor_2', 'comp_kaveri_infra', 'NH-44 Six-Lane Widening Sector C', 'Devanahalli - Chikkaballapur, Bengaluru', addDaysIso(today, -60), addDaysIso(today, 120), 'Suresh Nair', 'active', 68000000, nowIso);

  db.prepare(
    `INSERT INTO projects (id, contractor_id, company_id, name, site_location, start_date, expected_completion_date, manager_name, status, budget_paise, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('proj_vertex_orr', 'usr_contractor_3', null, 'Outer Ring Road Logistics Hub Grading', 'Patancheru, Hyderabad', addDaysIso(today, -20), addDaysIso(today, 90), 'Ananya Rao', 'active', 32000000, nowIso);

  db.prepare(
    `INSERT INTO projects (id, contractor_id, company_id, name, site_location, start_date, expected_completion_date, manager_name, status, budget_paise, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('proj_bharatbuild_coastal', 'usr_company_mgr', 'comp_bharatbuild', 'Mumbai Coastal Interchange Phase 4', 'Worli - Bandra Approach, Mumbai', addDaysIso(today, -30), addDaysIso(today, 210), 'Rohan Deshpande', 'active', 95000000, nowIso);

  // Bookings
  // 1. Booking 1: Contractor 1 (MetroBuild) + Owner A (Patil Earthmovers) -> Active monthly rental ₹80,000, OVERDUE invoice!
  const b1Start = addDaysIso(today, -40);
  const b1End = addDaysIso(today, 20);
  db.prepare(
    `INSERT INTO bookings (id, booking_code, contractor_id, owner_id, company_id, project_id, start_date, end_date, pricing_model, quantity, base_rate_paise, additional_charges_paise, total_estimated_paise, status, notes, handover_acknowledged_owner, handover_acknowledged_contractor, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'monthly', 1, 8000000, 0, 8000000, 'active', 'Monthly tipper deployment for Balewadi excavation', 1, 1, ?, ?)`
  ).run('bkg_1', 'FB-2026-1001', 'usr_contractor_1', 'usr_owner_a', 'proj_metro_pune', b1Start, b1End, nowIso, nowIso);
  db.prepare(`INSERT INTO booking_items (id, booking_id, vehicle_id, rate_paise, subtotal_paise) VALUES (?, ?, ?, ?, ?)`).run('bi_1', 'bkg_1', 'veh_1', 8000000, 8000000);
  db.prepare(`INSERT INTO project_assignments (id, project_id, vehicle_id, booking_id, assigned_at) VALUES (?, ?, ?, ?, ?)`).run('pa_1', 'proj_metro_pune', 'veh_1', 'bkg_1', nowIso);

  // 2. Booking 2: Contractor 2 (Kaveri Highways) + Owner B (Shakti Heavy Haulage) -> Completed & Paid cleanly
  const b2Start = addDaysIso(today, -50);
  const b2End = addDaysIso(today, -30);
  db.prepare(
    `INSERT INTO bookings (id, booking_code, contractor_id, owner_id, company_id, project_id, start_date, end_date, pricing_model, quantity, base_rate_paise, additional_charges_paise, total_estimated_paise, status, notes, handover_acknowledged_owner, handover_acknowledged_contractor, return_acknowledged_owner, return_acknowledged_contractor, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'daily', 20, 360000, 400000, 7600000, 'completed', '20-day aggregate haulage + site mobilization charge', 1, 1, 1, 1, ?, ?)`
  ).run('bkg_2', 'FB-2026-1002', 'usr_contractor_2', 'usr_owner_b', 'comp_kaveri_infra', 'proj_kaveri_nh44', b2Start, b2End, nowIso, nowIso);
  db.prepare(`INSERT INTO booking_items (id, booking_id, vehicle_id, rate_paise, subtotal_paise) VALUES (?, ?, ?, ?, ?)`).run('bi_2', 'bkg_2', 'veh_6', 360000, 7200000);

  // 3. Booking 3: Contractor 2 (Kaveri Highways) + Owner B (Volvo FMX) -> Active rental with pending/due invoice
  const b3Start = addDaysIso(today, -8);
  const b3End = addDaysIso(today, 12);
  db.prepare(
    `INSERT INTO bookings (id, booking_code, contractor_id, owner_id, company_id, project_id, start_date, end_date, pricing_model, quantity, base_rate_paise, additional_charges_paise, total_estimated_paise, status, notes, handover_acknowledged_owner, handover_acknowledged_contractor, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'daily', 20, 520000, 500000, 10900000, 'active', 'Quarry rock transport for NH-44 Sector C', 1, 1, ?, ?)`
  ).run('bkg_3', 'FB-2026-1003', 'usr_contractor_2', 'usr_owner_b', 'comp_kaveri_infra', 'proj_kaveri_nh44', b3Start, b3End, nowIso, nowIso);
  db.prepare(`INSERT INTO booking_items (id, booking_id, vehicle_id, rate_paise, subtotal_paise) VALUES (?, ?, ?, ?, ?)`).run('bi_3', 'bkg_3', 'veh_5', 520000, 10400000);
  db.prepare(`INSERT INTO project_assignments (id, project_id, vehicle_id, booking_id, assigned_at) VALUES (?, ?, ?, ?, ?)`).run('pa_2', 'proj_kaveri_nh44', 'veh_5', 'bkg_3', nowIso);

  // 4. Booking 4: Contractor 3 (Vertex Urban) + Owner C (Deccan Tippers) -> Confirmed upcoming + Payment Submitted awaiting Owner verification
  const b4Start = addDaysIso(today, 2);
  const b4End = addDaysIso(today, 16);
  db.prepare(
    `INSERT INTO bookings (id, booking_code, contractor_id, owner_id, company_id, project_id, start_date, end_date, pricing_model, quantity, base_rate_paise, additional_charges_paise, total_estimated_paise, status, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'daily', 14, 460000, 0, 6440000, 'confirmed', 'Advance mobilization for ORR Logistics Hub', ?, ?)`
  ).run('bkg_4', 'FB-2026-1004', 'usr_contractor_3', 'usr_owner_c', 'proj_vertex_orr', b4Start, b4End, nowIso, nowIso);
  db.prepare(`INSERT INTO booking_items (id, booking_id, vehicle_id, rate_paise, subtotal_paise) VALUES (?, ?, ?, ?, ?)`).run('bi_4', 'bkg_4', 'veh_10', 460000, 6440000);
  db.prepare(`INSERT INTO project_assignments (id, project_id, vehicle_id, booking_id, assigned_at) VALUES (?, ?, ?, ?, ?)`).run('pa_3', 'proj_vertex_orr', 'veh_10', 'bkg_4', nowIso);

  // 5. Booking 5: Contractor 2 requesting veh_7 (requested state for Owner B to accept/reject)
  db.prepare(
    `INSERT INTO bookings (id, booking_code, contractor_id, owner_id, company_id, project_id, start_date, end_date, pricing_model, quantity, base_rate_paise, additional_charges_paise, total_estimated_paise, status, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'daily', 10, 340000, 200000, 3600000, 'requested', 'Additional 10-wheeler needed for sub-base earthwork', ?, ?)`
  ).run('bkg_5', 'FB-2026-1005', 'usr_contractor_2', 'usr_owner_b', 'comp_kaveri_infra', 'proj_kaveri_nh44', addDaysIso(today, 5), addDaysIso(today, 15), nowIso, nowIso);
  db.prepare(`INSERT INTO booking_items (id, booking_id, vehicle_id, rate_paise, subtotal_paise) VALUES (?, ?, ?, ?, ?)`).run('bi_5', 'bkg_5', 'veh_7', 340000, 3400000);

  // Rental Agreements
  const agreements: Array<[string, string, string, string, string, string | null, string | null, string]> = [
    ['agr_1', 'AGR-2026-1001', 'bkg_1', 'usr_owner_a', 'usr_contractor_1', nowIso, nowIso, 'active'],
    ['agr_2', 'AGR-2026-1002', 'bkg_2', 'usr_owner_b', 'usr_contractor_2', nowIso, nowIso, 'active'],
    ['agr_3', 'AGR-2026-1003', 'bkg_3', 'usr_owner_b', 'usr_contractor_2', nowIso, nowIso, 'active'],
    ['agr_4', 'AGR-2026-1004', 'bkg_4', 'usr_owner_c', 'usr_contractor_3', nowIso, nowIso, 'active'],
  ];
  for (const [id, num, bId, oId, cId, oAcc, cAcc, status] of agreements) {
    db.prepare(
      `INSERT INTO rental_agreements (
        id, agreement_number, booking_id, owner_id, contractor_id, version, template_name,
        payment_due_day, grace_period_days, late_fee_paise,
        driver_responsibility, fuel_responsibility, maintenance_responsibility, major_repair_responsibility,
        damage_terms, cancellation_terms, dispute_terms,
        owner_accepted_at, contractor_accepted_at, status, created_at
      ) VALUES (?, ?, ?, ?, ?, 1, 'Standard Commercial Tipper Hire Template v1', 5, 3, 0,
        'Provided and salaried by Dumper Owner with valid Heavy Transport Vehicle license.',
        'Diesel fuel borne by Contractor during active site shift operations.',
        'Scheduled lubrication, filter changes, and preventive upkeep by Dumper Owner.',
        'Major powertrain or hydraulic overhaul borne by Owner unless caused by site overload/misuse.',
        'Handover and return photo logs mandatory; verified external damage assessed jointly.',
        '48-hour advance written notice prior to dispatch; post-dispatch billed for active days.',
        'Disputes logged on FleetBridge within 5 business days with supporting UTR/photo evidence.',
        ?, ?, ?, ?)`
    ).run(id, num, bId, oId, cId, oAcc, cAcc, status, nowIso);

    db.prepare(
      `INSERT INTO agreement_versions (id, agreement_id, version, snapshot_json, amended_by, amendment_reason, created_at)
       VALUES (?, ?, 1, ?, ?, 'Initial agreement generated upon booking approval', ?)`
    ).run(`agv_${id}_1`, id, JSON.stringify({ agreementNumber: num, gracePeriodDays: 3 }), oId, nowIso);
  }

  // Invoices
  // INV-2026-104: Contractor 1 (MetroBuild) owes Owner A ₹80,000, due 10 days ago, grace 3 days -> OVERDUE!
  const inv1Due = addDaysIso(today, -10);
  const inv1GraceEnd = addDaysIso(inv1Due, 3);
  db.prepare(
    `INSERT INTO invoices (id, invoice_number, booking_id, agreement_id, owner_id, contractor_id, company_id, project_id, amount_paise, paid_paise, late_fee_paise, due_date, grace_period_days, grace_end_date, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 8000000, 0, 0, ?, 3, ?, 'overdue', ?, ?)`
  ).run('inv_1', 'INV-2026-104', 'bkg_1', 'agr_1', 'usr_owner_a', 'usr_contractor_1', 'proj_metro_pune', inv1Due, inv1GraceEnd, nowIso, nowIso);
  db.prepare(`INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price_paise, total_paise) VALUES (?, ?, ?, 1, 8000000, 8000000)`).run('ii_1', 'inv_1', 'Tata Signa 3525.K (MH12TR4821) — Monthly Hire Cycle 1');

  // INV-2026-089: Contractor 2 paid Owner B ₹76,000 in full
  const inv2Due = addDaysIso(today, -28);
  db.prepare(
    `INSERT INTO invoices (id, invoice_number, booking_id, agreement_id, owner_id, contractor_id, company_id, project_id, amount_paise, paid_paise, late_fee_paise, due_date, grace_period_days, grace_end_date, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 7600000, 7600000, 0, ?, 3, ?, 'paid', ?, ?)`
  ).run('inv_2', 'INV-2026-089', 'bkg_2', 'agr_2', 'usr_owner_b', 'usr_contractor_2', 'comp_kaveri_infra', 'proj_kaveri_nh44', inv2Due, addDaysIso(inv2Due, 3), nowIso, nowIso);
  db.prepare(`INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price_paise, total_paise) VALUES (?, ?, ?, 20, 360000, 7200000)`).run('ii_2a', 'inv_2', 'Ashok Leyland AVTR 3520 (KA04HT3309) — 20 Days');
  db.prepare(`INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price_paise, total_paise) VALUES (?, ?, ?, 1, 400000, 400000)`).run('ii_2b', 'inv_2', 'Agreed Mobilization & Permit Escort Fee');

  // INV-2026-112: Contractor 2 active rental due in 4 days (pending)
  const inv3Due = addDaysIso(today, 4);
  db.prepare(
    `INSERT INTO invoices (id, invoice_number, booking_id, agreement_id, owner_id, contractor_id, company_id, project_id, amount_paise, paid_paise, late_fee_paise, due_date, grace_period_days, grace_end_date, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 10900000, 0, 0, ?, 3, ?, 'pending', ?, ?)`
  ).run('inv_3', 'INV-2026-112', 'bkg_3', 'agr_3', 'usr_owner_b', 'usr_contractor_2', 'comp_kaveri_infra', 'proj_kaveri_nh44', inv3Due, addDaysIso(inv3Due, 3), nowIso, nowIso);
  db.prepare(`INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price_paise, total_paise) VALUES (?, ?, ?, 20, 520000, 10400000)`).run('ii_3a', 'inv_3', 'Volvo FMX 460 (KA01HT7720) — 20 Days');
  db.prepare(`INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price_paise, total_paise) VALUES (?, ?, ?, 1, 500000, 500000)`).run('ii_3b', 'inv_3', 'Quarry Permit & Mobilization Fee');

  // INV-2026-115: Contractor 3 submitted UPI payment awaiting Owner C verification
  const inv4Due = addDaysIso(today, 2);
  db.prepare(
    `INSERT INTO invoices (id, invoice_number, booking_id, agreement_id, owner_id, contractor_id, company_id, project_id, amount_paise, paid_paise, late_fee_paise, due_date, grace_period_days, grace_end_date, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 6440000, 0, 0, ?, 3, ?, 'pending', ?, ?)`
  ).run('inv_4', 'INV-2026-115', 'bkg_4', 'agr_4', 'usr_owner_c', 'usr_contractor_3', 'proj_vertex_orr', inv4Due, addDaysIso(inv4Due, 3), nowIso, nowIso);
  db.prepare(`INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price_paise, total_paise) VALUES (?, ?, ?, 14, 460000, 6440000)`).run('ii_4', 'inv_4', 'Volvo FM 420 (TS09EQ2294) — 14 Days');

  // Payments
  // Verified payment for inv_2
  db.prepare(
    `INSERT INTO payments (id, invoice_id, booking_id, contractor_id, owner_id, method, amount_paise, utr_reference, receipt_file_name, status, verification_notes, verified_by, verified_at, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, 'direct_upi', 7600000, 'DEMO-UTR-419820114892', 'kaveri_upi_receipt.pdf', 'verified', 'Confirmed in Shakti Heavy Haulage bank statement (Demo)', 'usr_owner_b', ?, 1, ?)`
  ).run('pay_1', 'inv_2', 'bkg_2', 'usr_contractor_2', 'usr_owner_b', addDaysIso(inv2Due, -1) + 'T11:30:00Z', nowIso);

  // Submitted payment for inv_4 (awaiting Owner C bank check - notice invoice paid_paise is still 0 until Owner verifies!)
  db.prepare(
    `INSERT INTO payments (id, invoice_id, booking_id, contractor_id, owner_id, method, amount_paise, utr_reference, receipt_file_name, status, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, 'direct_upi', 3220000, 'DEMO-UTR-550192837411', 'vertex_advance_50pct.png', 'submitted', 1, ?)`
  ).run('pay_2', 'inv_4', 'bkg_4', 'usr_contractor_3', 'usr_owner_c', nowIso);

  // Rejected payment example + Dispute on inv_1 or separate dispute
  db.prepare(
    `INSERT INTO payments (id, invoice_id, booking_id, contractor_id, owner_id, method, amount_paise, utr_reference, receipt_file_name, status, verification_notes, verified_by, verified_at, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, 'direct_upi', 8000000, 'DEMO-UTR-000011223344', 'unverified_slip.jpg', 'rejected', 'UTR not found in bank statement; screenshot timestamp mismatch (Demo)', 'usr_owner_a', ?, 1, ?)`
  ).run('pay_3', 'inv_1', 'bkg_1', 'usr_contractor_1', 'usr_owner_a', nowIso, nowIso);

  // Sample Payment Extension Request (pending on inv_1)
  db.prepare(
    `INSERT INTO payment_extensions (id, invoice_id, contractor_id, owner_id, requested_due_date, reason, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run('ext_1', 'inv_1', 'usr_contractor_1', 'usr_owner_a', addDaysIso(today, 5), 'Client RA bill disbursement delayed by 5 days; requesting revised settlement date.', nowIso);

  // Sample Dispute (resolved historical dispute for Contractor 2 or open dispute on rejected payment pay_3? Wait: keep inv_1 as overdue so Contractor 1 restriction demo works out of the box! Let's put an open dispute on pay_2/inv_4 or a resolved dispute on inv_2!)
  db.prepare(
    `INSERT INTO payment_disputes (id, invoice_id, payment_id, raised_by, against_user_id, reason, description, evidence_notes, status, resolution_notes, resolved_by, created_at, resolved_at)
     VALUES (?, ?, ?, ?, ?, 'Rate Calculation Clarification', 'Clarification requested on mobilization toll surcharge on INV-2026-089.', 'Toll receipts attached by owner.', 'resolved_owner', 'Toll receipts verified; agreed ₹4,000 surcharge upheld.', 'usr_admin', ?, ?)`
  ).run('dsp_1', 'inv_2', 'pay_1', 'usr_contractor_2', 'usr_owner_b', addDaysIso(today, -32) + 'T09:00:00Z', addDaysIso(today, -30) + 'T16:00:00Z');

  // Maintenance Records
  db.prepare(
    `INSERT INTO maintenance_records (id, vehicle_id, owner_id, service_type, description, cost_paise, service_date, next_due_date, downtime_days, status, created_at)
     VALUES (?, ?, ?, 'Hydraulic Cylinder & Brake Overhaul', 'Replaced main tipper hydraulic seal kit and rear brake linings.', 2850000, ?, ?, 4, 'in_progress', ?)`
  ).run('mnt_1', 'veh_4', 'usr_owner_a', addDaysIso(today, -2), addDaysIso(today, 90), nowIso);

  db.prepare(
    `INSERT INTO maintenance_records (id, vehicle_id, owner_id, service_type, description, cost_paise, service_date, next_due_date, downtime_days, status, created_at)
     VALUES (?, ?, ?, '10,000-Hr Preventive Service', 'Engine oil, transmission fluid, and air filter replacement.', 1450000, ?, ?, 1, 'completed', ?)`
  ).run('mnt_2', 'veh_1', 'usr_owner_a', addDaysIso(today, -45), addDaysIso(today, 45), nowIso);

  // Damage Report sample
  db.prepare(
    `INSERT INTO damage_reports (id, booking_id, vehicle_id, reported_by, severity, description, estimated_repair_paise, photo_ref, status, created_at)
     VALUES (?, ?, ?, ?, 'minor', 'Minor tailgate latch dent observed during return inspection; repaired by site welder.', 450000, 'return_tailgate_log.jpg', 'resolved', ?)`
  ).run('dmg_1', 'bkg_2', 'veh_6', 'usr_owner_b', nowIso);

  // Support Tickets
  db.prepare(
    `INSERT INTO support_tickets (id, user_id, category, subject, description, status, assigned_to, admin_response, created_at, updated_at)
     VALUES (?, ?, 'payment_issue', 'Clarification on UTR Verification Timeline', 'Submitted advance UPI reference DEMO-UTR-550192837411 for INV-2026-115; awaiting owner check.', 'in_progress', 'usr_admin', 'Owner Deccan Tippers has been notified to verify bank statement within 24 hours.', ?, ?)`
  ).run('tkt_1', 'usr_contractor_3', nowIso, nowIso);

  // Reconcile invoices & activate cross-owner restriction for Contractor 1!
  reconcileInvoiceAndRestrictions(db);

  // Seed initial Audit Log
  db.prepare(
    `INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, details_json, created_at)
     VALUES (?, 'usr_admin', 'admin', 'SYSTEM_SEED_INITIALIZED', 'platform', 'fleetbridge', ?, ?)`
  ).run('aud_seed_1', JSON.stringify({ note: 'Development demo environment initialized' }), nowIso);
}
