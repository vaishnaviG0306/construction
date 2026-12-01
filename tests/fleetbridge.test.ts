import crypto from 'node:crypto';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../server/db.ts';
import { DEMO_PASSWORD, seedDatabase } from '../server/seed.ts';
import { createApp } from '../server/app.ts';

let server: http.Server;
let baseUrl = '';
const db = createDatabase(':memory:');

async function api(path: string, opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function login(email: string, password = DEMO_PASSWORD): Promise<string> {
  const { status, json } = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  expect(status).toBe(200);
  return String(json.token);
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.DISABLE_RATE_LIMIT = 'true';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'test_webhook_secret_12345';
  seedDatabase(db);
  const app = createApp(db);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
});

describe('FleetBridge Core Security, Accountability & Booking Engine', () => {
  it('enforces authentication, duplicate registration protection, and RBAC', async () => {
    const unauth = await api('/api/bookings');
    expect(unauth.status).toBe(401);

    const dupReg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Duplicate User',
        email: 'arjun.mehta@metrobuild.in',
        phone: '+919999999999',
        password: 'Password@123',
        role: 'contractor',
        consentAccepted: true,
      },
    });
    expect(dupReg.status).toBe(409);

    const contractorToken = await login('suresh.nair@kaveriroads.in');
    const adminAttempt = await api('/api/admin/overview', { token: contractorToken });
    expect(adminAttempt.status).toBe(403);

    const ownerToken = await login('rajesh.patil@patilinfra.in');
    const overrideAttempt = await api('/api/admin/restrictions/usr_contractor_1/override', {
      method: 'POST',
      token: ownerToken,
      body: { reason: 'Unauthorized attempt' },
    });
    expect(overrideAttempt.status).toBe(403);
  });

  it('enforces tenant isolation across construction companies', async () => {
    const bharatMgrToken = await login('fleet.ops@bharatbuildcorp.in');
    const ownTenant = await api('/api/company/comp_bharatbuild', { token: bharatMgrToken });
    expect(ownTenant.status).toBe(200);

    const crossTenant = await api('/api/company/comp_kaveri_infra', { token: bharatMgrToken });
    expect(crossTenant.status).toBe(403);
    expect(crossTenant.json.code).toBe('TENANT_ISOLATION_DENIED');
  });

  it('blocks contractor overdue with Owner A from booking with Owner B or Owner C until all qualifying dues are verified', async () => {
    const contractor1Token = await login('arjun.mehta@metrobuild.in');
    const ownerAToken = await login('rajesh.patil@patilinfra.in');

    // 1. Overdue with Owner A -> attempting to book Owner B's vehicle (veh_6) MUST fail
    const attemptOwnerB = await api('/api/bookings', {
      method: 'POST',
      token: contractor1Token,
      body: {
        vehicleId: 'veh_6',
        startDate: '2027-01-10',
        endDate: '2027-01-15',
        pricingModel: 'daily',
        quantity: 5,
      },
    });
    expect(attemptOwnerB.status).toBe(403);
    expect(attemptOwnerB.json.code).toBe('PAYMENT_RESTRICTION_ACTIVE');

    // 2. Attempting Owner C's vehicle (veh_9) MUST also fail
    const attemptOwnerC = await api('/api/bookings', {
      method: 'POST',
      token: contractor1Token,
      body: {
        vehicleId: 'veh_9',
        startDate: '2027-01-10',
        endDate: '2027-01-15',
        pricingModel: 'daily',
        quantity: 5,
      },
    });
    expect(attemptOwnerC.status).toBe(403);

    // 3. Partial payment of ₹30,000 submitted and verified -> STILL restricted
    const partialUtr = 'UTRPARTIAL99887766';
    const partialSub = await api('/api/payments/upi-submit', {
      method: 'POST',
      token: contractor1Token,
      body: {
        invoiceId: 'inv_1',
        utrReference: partialUtr,
        amountInr: 30000,
        receiptFileName: 'partial_30k.png',
      },
    });
    expect(partialSub.status).toBe(201);

    // Duplicate UTR blocked
    const dupUtr = await api('/api/payments/upi-submit', {
      method: 'POST',
      token: contractor1Token,
      body: {
        invoiceId: 'inv_1',
        utrReference: partialUtr,
        amountInr: 10000,
      },
    });
    expect(dupUtr.status).toBe(409);

    // Contractor cannot verify own payment
    const selfVerify = await api(`/api/payments/${String(partialSub.json.paymentId)}/verify`, {
      method: 'POST',
      token: contractor1Token,
      body: { decision: 'approve' },
    });
    expect(selfVerify.status).toBe(403);

    // Owner A verifies partial payment -> ₹50,000 remains overdue -> restriction stays active
    const ownerVerifyPartial = await api(`/api/payments/${String(partialSub.json.paymentId)}/verify`, {
      method: 'POST',
      token: ownerAToken,
      body: { decision: 'approve', verificationNotes: 'Received ₹30,000 partial' },
    });
    expect(ownerVerifyPartial.status).toBe(200);

    const stillBlocked = await api('/api/bookings', {
      method: 'POST',
      token: contractor1Token,
      body: {
        vehicleId: 'veh_6',
        startDate: '2027-01-10',
        endDate: '2027-01-15',
        pricingModel: 'daily',
        quantity: 5,
      },
    });
    expect(stillBlocked.status).toBe(403);

    // 4. Submit remaining ₹50,000 -> BEFORE Owner A verifies, restriction MUST STILL HOLD
    const finalSub = await api('/api/payments/upi-submit', {
      method: 'POST',
      token: contractor1Token,
      body: {
        invoiceId: 'inv_1',
        utrReference: 'UTRFINAL500001122',
        amountInr: 50000,
        receiptFileName: 'final_50k.png',
      },
    });
    expect(finalSub.status).toBe(201);

    const beforeVerify = await api('/api/bookings', {
      method: 'POST',
      token: contractor1Token,
      body: {
        vehicleId: 'veh_6',
        startDate: '2027-01-10',
        endDate: '2027-01-15',
        pricingModel: 'daily',
        quantity: 5,
      },
    });
    expect(beforeVerify.status).toBe(403);

    // 5. Owner A verifies remaining ₹50,000 -> restriction automatically lifted!
    const ownerVerifyFinal = await api(`/api/payments/${String(finalSub.json.paymentId)}/verify`, {
      method: 'POST',
      token: ownerAToken,
      body: { decision: 'approve', verificationNotes: 'Full balance settled' },
    });
    expect(ownerVerifyFinal.status).toBe(200);

    const nowAllowed = await api('/api/bookings', {
      method: 'POST',
      token: contractor1Token,
      body: {
        vehicleId: 'veh_6',
        startDate: '2027-01-10',
        endDate: '2027-01-15',
        pricingModel: 'daily',
        quantity: 5,
      },
    });
    expect(nowAllowed.status).toBe(201);
  });

  it('prevents overlapping double bookings and active vehicle deletion', async () => {
    const contractor2Token = await login('suresh.nair@kaveriroads.in');
    const contractor3Token = await login('ananya.rao@vertexurban.in');
    const ownerAToken = await login('rajesh.patil@patilinfra.in');

    const req1 = await api('/api/bookings', {
      method: 'POST',
      token: contractor2Token,
      body: {
        vehicleId: 'veh_3',
        startDate: '2027-02-01',
        endDate: '2027-02-10',
        pricingModel: 'daily',
        quantity: 10,
      },
    });
    expect(req1.status).toBe(201);

    const accept1 = await api(`/api/bookings/${String(req1.json.bookingId)}/status`, {
      method: 'PATCH',
      token: ownerAToken,
      body: { action: 'accept' },
    });
    expect(accept1.status).toBe(200);

    // Overlapping date booking for veh_3 must be rejected
    const overlap = await api('/api/bookings', {
      method: 'POST',
      token: contractor3Token,
      body: {
        vehicleId: 'veh_3',
        startDate: '2027-02-05',
        endDate: '2027-02-12',
        pricingModel: 'daily',
        quantity: 8,
      },
    });
    expect(overlap.status).toBe(409);
    expect(overlap.json.code).toBe('VEHICLE_UNAVAILABLE');

    // Owner cannot remove veh_3 while agreement_pending/active booking exists
    const delAttempt = await api('/api/vehicles/veh_3', {
      method: 'DELETE',
      token: ownerAToken,
    });
    expect(delAttempt.status).toBe(409);
    expect(delAttempt.json.code).toBe('VEHICLE_HAS_ACTIVE_BOOKING');
  });

  it('validates payment gateway webhook HMAC signatures and blocks duplicate events', async () => {
    const payload = {
      event_id: 'evt_rzp_unique_001',
      payload: {
        payment: {
          entity: {
            id: 'pay_rzp_001',
            amount: 1000000,
            notes: { invoiceId: 'inv_3' },
          },
        },
      },
    };

    const badSig = await api('/api/payments/gateway/webhook', {
      method: 'POST',
      headers: { 'x-razorpay-signature': 'invalid_signature' },
      body: payload,
    });
    expect(badSig.status).toBe(401);

    const validSig = crypto
      .createHmac('sha256', 'test_webhook_secret_12345')
      .update(JSON.stringify(payload))
      .digest('hex');

    const firstWebhook = await api('/api/payments/gateway/webhook', {
      method: 'POST',
      headers: { 'x-razorpay-signature': validSig },
      body: payload,
    });
    expect(firstWebhook.status).toBe(200);
    expect(firstWebhook.json.status).toBe('processed');

    const duplicateWebhook = await api('/api/payments/gateway/webhook', {
      method: 'POST',
      headers: { 'x-razorpay-signature': validSig },
      body: payload,
    });
    expect(duplicateWebhook.status).toBe(200);
    expect(duplicateWebhook.json.status).toBe('duplicate_ignored');
  });

  it('requires mandatory audit reason for admin restriction overrides', async () => {
    const adminToken = await login('admin@fleetbridge.in');
    const missingReason = await api('/api/admin/restrictions/usr_contractor_3/override', {
      method: 'POST',
      token: adminToken,
      body: { action: 'restrict', reason: 'hi' },
    });
    expect(missingReason.status).toBe(400);

    const validRestrict = await api('/api/admin/restrictions/usr_contractor_3/override', {
      method: 'POST',
      token: adminToken,
      body: { action: 'restrict', reason: 'Manual compliance hold pending KYC verification update.' },
    });
    expect(validRestrict.status).toBe(200);

    const liftRestrict = await api('/api/admin/restrictions/usr_contractor_3/override', {
      method: 'POST',
      token: adminToken,
      body: { action: 'override', reason: 'KYC verification confirmed by operations desk.' },
    });
    expect(liftRestrict.status).toBe(200);
  });

  it('prevents cross-tenant maintenance leaks, extension/dispute IDORs, and gateway create-order IDORs', async () => {
    const contractor2Token = await login('suresh.nair@kaveriroads.in');
    const bharatMgrToken = await login('fleet.ops@bharatbuildcorp.in');
    const ownerBToken = await login('vikram.singh@shaktihaulage.in');

    // Contractor cannot access owner/company maintenance ledger
    const mntLeak = await api('/api/maintenance', { token: contractor2Token });
    expect(mntLeak.status).toBe(403);

    // Company manager only sees own company maintenance records (none for Owner A's veh_4)
    const mgrMnt = await api('/api/maintenance', { token: bharatMgrToken });
    expect(mgrMnt.status).toBe(200);
    const leakedOwnerAMnt = (mgrMnt.json.maintenanceRecords as Array<Record<string, unknown>>).filter(
      (r) => r.vehicle_id === 'veh_4'
    );
    expect(leakedOwnerAMnt.length).toBe(0);

    // Company manager cannot file extension on unrelated contractor's invoice (inv_4)
    const extIdor = await api('/api/payments/extensions', {
      method: 'POST',
      token: bharatMgrToken,
      body: {
        invoiceId: 'inv_4',
        requestedDueDate: '2027-03-01',
        reason: 'Cross-tenant attempt',
      },
    });
    expect(extIdor.status).toBe(403);

    // Company manager GET /disputes does not leak unrelated tenants' disputes/extensions
    const mgrDisputes = await api('/api/payments/disputes', { token: bharatMgrToken });
    expect(mgrDisputes.status).toBe(200);
    const leakedDisputes = (mgrDisputes.json.disputes as Array<Record<string, unknown>>).filter(
      (d) => d.invoice_id === 'inv_2'
    );
    expect(leakedDisputes.length).toBe(0);

    // Cross-tenant gateway order creation returns 403 even without Razorpay keys
    const gwIdor = await api('/api/payments/gateway/create-order', {
      method: 'POST',
      token: bharatMgrToken,
      body: { invoiceId: 'inv_4' },
    });
    expect(gwIdor.status).toBe(403);

    // Owner cannot file extension on contractor's behalf via company check
    const ownerExt = await api('/api/payments/extensions', {
      method: 'POST',
      token: ownerBToken,
      body: {
        invoiceId: 'inv_3',
        requestedDueDate: '2027-03-01',
        reason: 'Unauthorized owner extension request',
      },
    });
    expect(ownerExt.status).toBe(403);
  });

  it('masks owner UPI IDs from unauthenticated callers, enforces vehicle validation, and blocks SQL injection', async () => {
    // Public unauthenticated marketplace masks ownerUpiId
    const pubList = await api('/api/vehicles');
    expect(pubList.status).toBe(200);
    const firstPub = (pubList.json.vehicles as Array<Record<string, unknown>>)[0];
    expect(firstPub.ownerUpiId).toBeNull();

    // Authenticated marketplace includes ownerUpiId for booking/settlement
    const contractor2Token = await login('suresh.nair@kaveriroads.in');
    const authDetail = await api('/api/vehicles/veh_2', { token: contractor2Token });
    expect(authDetail.status).toBe(200);
    expect((authDetail.json.vehicle as Record<string, unknown>).ownerUpiId).toBe('patilfleet@okaxis');

    // SQL injection attempt in search query safely returns empty set without error
    const sqli = await api(`/api/vehicles?q=${encodeURIComponent("' OR '1'='1'; DROP TABLE vehicles; --")}`);
    expect(sqli.status).toBe(200);
    expect(Array.isArray(sqli.json.vehicles)).toBe(true);
    expect((sqli.json.vehicles as unknown[]).length).toBe(0);

    // Invalid vehicle imageUrl (javascript:) or negative rate blocked
    const ownerAToken = await login('rajesh.patil@patilinfra.in');
    const badImg = await api('/api/vehicles', {
      method: 'POST',
      token: ownerAToken,
      body: {
        registrationNumber: 'MH12BAD9999',
        brand: 'Tata',
        model: 'Signa',
        dumperType: '10-Wheeler',
        locationCity: 'Pune',
        capacityTonnes: 20,
        dailyRateInr: 3500,
        imageUrl: 'javascript:alert(1)',
      },
    });
    expect(badImg.status).toBe(400);

    const negUpdate = await api('/api/vehicles/veh_2', {
      method: 'PATCH',
      token: ownerAToken,
      body: { dailyRateInr: -500 },
    });
    expect(negUpdate.status).toBe(400);
  });

  it('executes complete booking -> agreement -> amend -> invoice -> handover -> return/damage -> complete lifecycle and enforces state guards', async () => {
    const ownerCToken = await login('meera.deshmukh@deccantippers.in');
    const contractor3Token = await login('ananya.rao@vertexurban.in');

    // 1. Contractor 3 creates booking for veh_9
    const createRes = await api('/api/bookings', {
      method: 'POST',
      token: contractor3Token,
      body: {
        vehicleId: 'veh_9',
        startDate: '2027-04-01',
        endDate: '2027-04-05',
        pricingModel: 'daily',
        quantity: 5,
        projectId: 'proj_vertex_orr',
        notes: 'Full lifecycle test',
      },
    });
    expect(createRes.status).toBe(201);
    const bookingId = String(createRes.json.bookingId);

    // State guard: cannot complete_rental from requested
    const badComplete = await api(`/api/bookings/${bookingId}/status`, {
      method: 'PATCH',
      token: ownerCToken,
      body: { action: 'complete_rental' },
    });
    expect(badComplete.status).toBe(400);

    // 2. Owner negotiates rate, then accepts
    const negRes = await api(`/api/bookings/${bookingId}/status`, {
      method: 'PATCH',
      token: ownerCToken,
      body: { action: 'negotiate', revisedTotalInr: 16500, negotiationNotes: 'Bulk 5-day discount' },
    });
    expect(negRes.status).toBe(200);

    const accRes = await api(`/api/bookings/${bookingId}/status`, {
      method: 'PATCH',
      token: ownerCToken,
      body: { action: 'accept' },
    });
    expect(accRes.status).toBe(200);

    // State guard: cannot negotiate once agreement_pending
    const badNeg = await api(`/api/bookings/${bookingId}/status`, {
      method: 'PATCH',
      token: ownerCToken,
      body: { action: 'negotiate', revisedTotalInr: 12000 },
    });
    expect(badNeg.status).toBe(400);

    // Locate generated agreement
    const agrList = await api('/api/bookings/agreements/list', { token: contractor3Token });
    const agr = (agrList.json.agreements as Array<Record<string, unknown>>).find(
      (a) => a.booking_id === bookingId
    )!;
    expect(agr).toBeTruthy();

    // 3. Amend before confirmation -> resets acceptance, increments version
    const amendRes = await api(`/api/bookings/agreements/${String(agr.id)}/amend`, {
      method: 'POST',
      token: ownerCToken,
      body: { amendmentReason: 'Extend grace period to 5 days', gracePeriodDays: 5 },
    });
    expect(amendRes.status).toBe(200);

    // Both parties accept -> auto-confirms booking and issues invoice
    const cAcc = await api(`/api/bookings/agreements/${String(agr.id)}/accept`, {
      method: 'POST',
      token: contractor3Token,
    });
    expect(cAcc.status).toBe(200);
    expect(cAcc.json.bothAccepted).toBe(false);

    const oAcc = await api(`/api/bookings/agreements/${String(agr.id)}/accept`, {
      method: 'POST',
      token: ownerCToken,
    });
    expect(oAcc.status).toBe(200);
    expect(oAcc.json.bothAccepted).toBe(true);

    // State guard: amending after confirmation/invoice is blocked
    const postConfirmAmend = await api(`/api/bookings/agreements/${String(agr.id)}/amend`, {
      method: 'POST',
      token: ownerCToken,
      body: { amendmentReason: 'Post-confirm tamper attempt' },
    });
    expect(postConfirmAmend.status).toBe(400);

    // 4. Handover -> Start Rental -> Return w/ damage -> Complete Rental
    const hoRes = await api(`/api/bookings/${bookingId}/handover`, {
      method: 'POST',
      token: ownerCToken,
      body: { photoRef: 'handover_ok.jpg' },
    });
    expect(hoRes.status).toBe(200);

    const startRes = await api(`/api/bookings/${bookingId}/status`, {
      method: 'PATCH',
      token: ownerCToken,
      body: { action: 'start_rental' },
    });
    expect(startRes.status).toBe(200);

    const retRes = await api(`/api/bookings/${bookingId}/return`, {
      method: 'POST',
      token: ownerCToken,
      body: {
        photoRef: 'dent.jpg',
        damageFound: true,
        damageDescription: 'Rear bumper scratch',
        severity: 'minor',
        estimatedRepairInr: 2500,
      },
    });
    expect(retRes.status).toBe(200);

    const compRes = await api(`/api/bookings/${bookingId}/status`, {
      method: 'PATCH',
      token: ownerCToken,
      body: { action: 'complete_rental' },
    });
    expect(compRes.status).toBe(200);
  });

  it('does not allow a past admin override to permanently exempt a contractor from future overdue invoices, and preserves manual admin holds', async () => {
    const adminToken = await login('admin@fleetbridge.in');

    // Verify notification link fix from UPI submit
    const contractor2Token = await login('suresh.nair@kaveriroads.in');
    const upiSub = await api('/api/payments/upi-submit', {
      method: 'POST',
      token: contractor2Token,
      body: {
        invoiceId: 'inv_3',
        utrReference: 'UTRKAVERI88776655',
        amountInr: 10000,
      },
    });
    expect(upiSub.status).toBe(201);

    const ownerBToken = await login('vikram.singh@shaktihaulage.in');
    const ownerNotes = await api('/api/notifications', { token: ownerBToken });
    const payNotif = (ownerNotes.json.notifications as Array<Record<string, unknown>>).find((n) =>
      String(n.event_key).startsWith('pay_sub_')
    );
    expect(payNotif?.link_path).toBe('/dashboard/invoices');

    // Scenario A: Contractor 1 previously had an admin override on an older invoice (inv_1)
    db.prepare(
      `INSERT INTO account_restrictions (id, contractor_id, triggered_by_invoice_id, reason, status, activated_at, lifted_at, override_by, override_reason)
       VALUES ('rst_hist_override', 'usr_contractor_1', 'inv_1', 'Historical override', 'overridden', '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z', 'usr_admin', 'Old one-time relief')`
    ).run();

    // Now insert a NEW overdue invoice for Contractor 1
    db.prepare(
      `INSERT INTO invoices (id, invoice_number, booking_id, agreement_id, owner_id, contractor_id, company_id, project_id, amount_paise, paid_paise, late_fee_paise, due_date, grace_period_days, grace_end_date, status, created_at, updated_at)
       VALUES ('inv_new_overdue', 'INV-2026-999', 'bkg_1', 'agr_1', 'usr_owner_a', 'usr_contractor_1', NULL, 'proj_metro_pune', 2500000, 0, 0, '2025-12-01', 3, '2025-12-04', 'overdue', '2025-12-01T00:00:00Z', '2025-12-01T00:00:00Z')`
    ).run();

    // Attempting booking MUST now be restricted despite the past override on inv_old_fake!
    const contractor1Token = await login('arjun.mehta@metrobuild.in');
    const blockedAgain = await api('/api/bookings', {
      method: 'POST',
      token: contractor1Token,
      body: {
        vehicleId: 'veh_6',
        startDate: '2027-06-01',
        endDate: '2027-06-05',
        pricingModel: 'daily',
        quantity: 5,
      },
    });
    expect(blockedAgain.status).toBe(403);
    expect(blockedAgain.json.code).toBe('PAYMENT_RESTRICTION_ACTIVE');

    // Scenario B: Manual admin hold on Contractor 2 (who has 0 overdue invoices) MUST survive reconcile!
    const manualHold = await api('/api/admin/restrictions/usr_contractor_2/override', {
      method: 'POST',
      token: adminToken,
      body: { action: 'restrict', reason: 'Manual compliance hold pending audit review' },
    });
    expect(manualHold.status).toBe(200);

    // Calling GET /api/payments/invoices runs reconcileInvoiceAndRestrictions(db, contractor2Id)
    const invCheck = await api('/api/payments/invoices', { token: contractor2Token });
    expect(invCheck.status).toBe(200);
    expect((invCheck.json.restrictionBanner as Record<string, unknown>).isRestricted).toBe(true);

    // Clean up manual hold so subsequent checks remain predictable
    await api('/api/admin/restrictions/usr_contractor_2/override', {
      method: 'POST',
      token: adminToken,
      body: { action: 'override', reason: 'Audit check completed cleanly.' },
    });
  });

  it('supports registration, password reset, extension approval lifting restrictions, and dispute terminal protection', async () => {
    // Forgot & reset password flow
    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Kiran Builder',
        email: 'kiran.builder@testinfra.in',
        phone: '+919800112233',
        password: 'InitialPass@123',
        role: 'contractor',
        businessName: 'Kiran Test Infra',
        consentAccepted: true,
      },
    });
    expect(reg.status).toBe(201);

    const forgot = await api('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'kiran.builder@testinfra.in' },
    });
    expect(forgot.status).toBe(200);
    expect(forgot.json.devResetToken).toBeTruthy();

    const reset = await api('/api/auth/reset-password', {
      method: 'POST',
      body: { token: String(forgot.json.devResetToken), newPassword: 'UpdatedPass@456' },
    });
    expect(reset.status).toBe(200);

    const loginNew = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'kiran.builder@testinfra.in', password: 'UpdatedPass@456' },
    });
    expect(loginNew.status).toBe(200);

    // Approve extension ext_1 (already pending on inv_1) -> check replay protection
    const ownerAToken = await login('rajesh.patil@patilinfra.in');
    const approveExt = await api('/api/payments/extensions/ext_1', {
      method: 'PATCH',
      token: ownerAToken,
      body: { decision: 'approved', reviewNotes: 'Approved extension' },
    });
    expect(approveExt.status).toBe(200);

    const replayExt = await api('/api/payments/extensions/ext_1', {
      method: 'PATCH',
      token: ownerAToken,
      body: { decision: 'rejected', reviewNotes: 'Replay attempt' },
    });
    expect(replayExt.status).toBe(400);

    // Open dispute on inv_new_overdue -> resolve in contractor favor -> verify terminal lock
    const contractor1Token = await login('arjun.mehta@metrobuild.in');
    const adminToken = await login('admin@fleetbridge.in');
    const openDsp = await api('/api/payments/disputes', {
      method: 'POST',
      token: contractor1Token,
      body: {
        invoiceId: 'inv_new_overdue',
        reason: 'Bank NEFT settlement lag',
        description: 'Transfer completed with supporting receipt.',
      },
    });
    expect(openDsp.status).toBe(201);

    const resolveDsp = await api(`/api/payments/disputes/${String(openDsp.json.id)}`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'resolved_contractor', resolutionNotes: 'Verified NEFT bank trail.' },
    });
    expect(resolveDsp.status).toBe(200);

    const replayDsp = await api(`/api/payments/disputes/${String(openDsp.json.id)}`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'closed', resolutionNotes: 'Cannot mutate terminal dispute' },
    });
    expect(replayDsp.status).toBe(400);
  });

  it('prevents invoice over-credit across multiple submitted payment claims and validates vehicle/project/maintenance inputs', async () => {
    const ownerAToken = await login('rajesh.patil@patilinfra.in');
    const contractor2Token = await login('suresh.nair@kaveriroads.in');

    // Create a fresh booking -> agreement -> confirmed invoice for Contractor 2 with Owner A
    const bkgRes = await api('/api/bookings', {
      method: 'POST',
      token: contractor2Token,
      body: {
        vehicleId: 'veh_1',
        startDate: '2027-08-01',
        endDate: '2027-08-03',
        pricingModel: 'daily',
        quantity: 3,
      },
    });
    expect(bkgRes.status).toBe(201);
    const bookingId = String(bkgRes.json.bookingId);

    const accBkg = await api(`/api/bookings/${bookingId}/status`, {
      method: 'PATCH',
      token: ownerAToken,
      body: { action: 'accept' },
    });
    expect(accBkg.status).toBe(200);

    const agrRes = await api('/api/bookings/agreements/list', { token: contractor2Token });
    const agr = (agrRes.json.agreements as Array<Record<string, unknown>>).find(
      (a) => a.booking_id === bookingId
    )!;
    await api(`/api/bookings/agreements/${String(agr.id)}/accept`, {
      method: 'POST',
      token: contractor2Token,
    });
    await api(`/api/bookings/agreements/${String(agr.id)}/accept`, {
      method: 'POST',
      token: ownerAToken,
    });

    const invList = await api('/api/payments/invoices', { token: contractor2Token });
    const inv = (invList.json.invoices as Array<Record<string, unknown>>).find(
      (i) => i.booking_id === bookingId
    )!;
    const totalInr = Number(inv.amount_paise) / 100;

    // Submit two separate UTR claims each for >50% of totalInr while paid_paise is still 0
    const claimA = await api('/api/payments/upi-submit', {
      method: 'POST',
      token: contractor2Token,
      body: {
        invoiceId: String(inv.id),
        utrReference: 'UTROVERCR00001',
        amountInr: totalInr,
      },
    });
    expect(claimA.status).toBe(201);

    const claimB = await api('/api/payments/upi-submit', {
      method: 'POST',
      token: contractor2Token,
      body: {
        invoiceId: String(inv.id),
        utrReference: 'UTROVERCR00002',
        amountInr: totalInr,
      },
    });
    expect(claimB.status).toBe(201);

    // Owner verifies claim A -> succeeds
    const verifyA = await api(`/api/payments/${String(claimA.json.paymentId)}/verify`, {
      method: 'POST',
      token: ownerAToken,
      body: { decision: 'approve', verificationNotes: 'Verified first claim' },
    });
    expect(verifyA.status).toBe(200);

    // Owner tries to verify claim B too -> blocked with 409 EXCEEDS_REMAINING_BALANCE
    const verifyB = await api(`/api/payments/${String(claimB.json.paymentId)}/verify`, {
      method: 'POST',
      token: ownerAToken,
      body: { decision: 'approve', verificationNotes: 'Second claim should not over-credit' },
    });
    expect(verifyB.status).toBe(409);
    expect(verifyB.json.code).toBe('EXCEEDS_REMAINING_BALANCE');

    // Negative secondary vehicle rates & malformed compliance date rejected
    const negSecondary = await api('/api/vehicles', {
      method: 'POST',
      token: ownerAToken,
      body: {
        registrationNumber: 'MH12NEGRATE1',
        brand: 'Tata',
        model: 'Prima',
        dumperType: '12-Wheeler',
        locationCity: 'Pune',
        capacityTonnes: 25,
        dailyRateInr: 5000,
        monthlyRateInr: -100,
      },
    });
    expect(negSecondary.status).toBe(400);

    const badDocDate = await api('/api/vehicles', {
      method: 'POST',
      token: ownerAToken,
      body: {
        registrationNumber: 'MH12BADDATE1',
        brand: 'Tata',
        model: 'Prima',
        dumperType: '12-Wheeler',
        locationCity: 'Pune',
        capacityTonnes: 25,
        dailyRateInr: 5000,
        insuranceExpiry: 'invalid-date',
      },
    });
    expect(badDocDate.status).toBe(400);

    // Invalid project & maintenance dates rejected
    const badProjDate = await api('/api/bookings/projects', {
      method: 'POST',
      token: contractor2Token,
      body: {
        name: 'Bad Date Highway',
        siteLocation: 'Pune',
        startDate: '2027-10-10',
        expectedCompletionDate: '2027-09-01',
      },
    });
    expect(badProjDate.status).toBe(400);

    const badMntDate = await api('/api/maintenance', {
      method: 'POST',
      token: ownerAToken,
      body: {
        vehicleId: 'veh_1',
        serviceType: 'Hydraulic Check',
        description: 'Routine fluid flush',
        serviceDate: '2027-99-99',
      },
    });
    expect(badMntDate.status).toBe(400);
  });

  it('supports company_manager booking/agreement parity and public support inquiries on non-seeded DBs', async () => {
    const bharatMgrToken = await login('fleet.ops@bharatbuildcorp.in');
    const ownerBToken = await login('vikram.singh@shaktihaulage.in');

    // Create a company booking as BharatBuild Manager, verify payments/agreements parity, then cancel
    const bkgRes = await api('/api/bookings', {
      method: 'POST',
      token: bharatMgrToken,
      body: {
        vehicleId: 'veh_7',
        startDate: '2027-09-01',
        endDate: '2027-09-03',
        pricingModel: 'daily',
        quantity: 3,
      },
    });
    expect(bkgRes.status).toBe(201);
    const bkgId = String(bkgRes.json.bookingId);

    await api(`/api/bookings/${bkgId}/status`, {
      method: 'PATCH',
      token: ownerBToken,
      body: { action: 'accept' },
    });

    const agrList = await api('/api/bookings/agreements/list', { token: bharatMgrToken });
    expect(agrList.status).toBe(200);
    const mgrAgr = (agrList.json.agreements as Array<Record<string, unknown>>).find(
      (a) => a.booking_id === bkgId
    );
    expect(mgrAgr).toBeTruthy();

    // Same-company peer manager in comp_bharatbuild CAN see the agreement; unrelated company manager CANNOT cancel
    const peerMgrPw = DEMO_PASSWORD;
    db.prepare(
      `INSERT INTO users (id, name, email, phone, password_hash, role, business_name, consent_accepted, verification_status, status, email_verified, phone_verified, company_id, created_at, updated_at)
       VALUES ('usr_bharat_peer', 'Karthik Iyer', 'karthik.peer@bharatbuildcorp.in', '+919822777099', ?, 'company_manager', 'BharatBuild Infrastructure Corp', 1, 'approved', 'active', 1, 1, 'comp_bharatbuild', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
    ).run((db.prepare(`SELECT password_hash FROM users WHERE id = 'usr_company_mgr'`).get() as { password_hash: string }).password_hash);
    const peerMgrToken = await login('karthik.peer@bharatbuildcorp.in', peerMgrPw);
    const peerAgrList = await api('/api/bookings/agreements/list', { token: peerMgrToken });
    expect(peerAgrList.status).toBe(200);
    expect(
      (peerAgrList.json.agreements as Array<Record<string, unknown>>).some(
        (a) => a.booking_id === bkgId
      )
    ).toBe(true);

    // Unrelated tenant (comp_kaveri_infra) cannot cancel BharatBuild's booking
    const kaveriToken = await login('suresh.nair@kaveriroads.in');
    const crossCancel = await api(`/api/bookings/${bkgId}/status`, {
      method: 'PATCH',
      token: kaveriToken,
      body: { action: 'cancel' },
    });
    expect(crossCancel.status).toBe(403);

    const mgrCancel = await api(`/api/bookings/${bkgId}/status`, {
      method: 'PATCH',
      token: peerMgrToken,
      body: { action: 'cancel' },
    });
    expect(mgrCancel.status).toBe(200);

    // Non-seeded DB check: public support ticket works with custom admin ID (no 'usr_admin') and fails gracefully on empty DB
    const cleanDb = createDatabase(':memory:');
    const cleanApp = createApp(cleanDb);
    const cleanServer = await new Promise<http.Server>((resolve) => {
      const s = cleanApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const cleanPort = (cleanServer.address() as { port: number }).port;
    const emptyTicket = await fetch(`http://127.0.0.1:${cleanPort}/api/support-tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Pre-setup inquiry',
        description: 'Hello from landing page',
        email: 'lead@example.com',
      }),
    });
    expect(emptyTicket.status).toBe(503);

    cleanDb
      .prepare(
        `INSERT INTO users (id, name, email, phone, password_hash, role, verification_status, status, created_at, updated_at)
         VALUES ('usr_custom_admin', 'Custom Admin', 'customadmin@fleetbridge.in', '+919800000000', 'x:y', 'admin', 'approved', 'active', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
      )
      .run();

    const okTicket = await fetch(`http://127.0.0.1:${cleanPort}/api/support-tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Fleet onboarding question',
        description: 'Need pricing for 12 tippers',
        email: 'ops@example.com',
      }),
    });
    expect(okTicket.status).toBe(201);

    await new Promise<void>((resolve) => cleanServer.close(() => resolve()));
    cleanDb.close();
  });
});
