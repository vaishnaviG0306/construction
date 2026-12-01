import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Request, Router as ExpressRouter } from 'express';
import { Router } from 'express';
import QRCode from 'qrcode';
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
  computeContractorReliability,
  getContractorRestrictionBanner,
  notifyOnce,
  reconcileInvoiceAndRestrictions,
  todayIsoDate,
} from '../services/accountability.ts';

export function createPaymentsRouter(db: DatabaseSync): ExpressRouter {
  const router = Router();
  const paymentWriteLimiter = createRateLimiter(30, 60_000);

  // List invoices strictly scoped by user role & tenant
  router.get('/invoices', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    reconcileInvoiceAndRestrictions(db, user.role === 'contractor' ? user.id : undefined);

    let where = '';
    const params: string[] = [];
    if (user.role === 'contractor') {
      where = 'WHERE i.contractor_id = ?';
      params.push(user.id);
    } else if (user.role === 'dumper_owner') {
      where = 'WHERE i.owner_id = ?';
      params.push(user.id);
    } else if (user.role === 'company_manager') {
      if (user.companyId) {
        where = 'WHERE (i.company_id = ? OR i.contractor_id = ? OR i.owner_id = ?)';
        params.push(user.companyId, user.id, user.id);
      } else {
        where = 'WHERE (i.contractor_id = ? OR i.owner_id = ?)';
        params.push(user.id, user.id);
      }
    }

    const rows = db
      .prepare(
        `SELECT i.*, b.booking_code, b.start_date, b.end_date,
                o.name AS owner_name, COALESCE(op.business_name, o.business_name) AS owner_business,
                op.upi_id AS owner_upi_id, op.upi_display_name AS owner_upi_name, op.is_demo_upi AS owner_is_demo_upi,
                c.name AS contractor_name, COALESCE(cp.business_name, c.business_name) AS contractor_business,
                p.name AS project_name
         FROM invoices i
         JOIN bookings b ON b.id = i.booking_id
         JOIN users o ON o.id = i.owner_id
         LEFT JOIN owner_profiles op ON op.user_id = o.id
         JOIN users c ON c.id = i.contractor_id
         LEFT JOIN contractor_profiles cp ON cp.user_id = c.id
         LEFT JOIN projects p ON p.id = i.project_id
         ${where}
         ORDER BY i.created_at DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const invoices = rows.map((inv) => {
      const invId = String(inv.id);
      const items = db
        .prepare(`SELECT * FROM invoice_items WHERE invoice_id = ?`)
        .all(invId);
      const payments = db
        .prepare(`SELECT * FROM payments WHERE invoice_id = ? ORDER BY created_at DESC`)
        .all(invId);
      const extensions = db
        .prepare(`SELECT * FROM payment_extensions WHERE invoice_id = ? ORDER BY created_at DESC`)
        .all(invId);
      const disputes = db
        .prepare(`SELECT * FROM payment_disputes WHERE invoice_id = ? ORDER BY created_at DESC`)
        .all(invId);

      const totalDuePaise = Number(inv.amount_paise) + Number(inv.late_fee_paise || 0);
      const outstandingPaise = Math.max(0, totalDuePaise - Number(inv.paid_paise || 0));

      return {
        ...inv,
        totalDuePaise,
        outstandingPaise,
        items,
        payments,
        extensions,
        disputes,
      };
    });

    const restrictionBanner =
      user.role === 'contractor' ? getContractorRestrictionBanner(db, user.id) : null;

    res.json({ invoices, restrictionBanner });
  });

  // Generate real UPI QR code ONLY when owner has registered valid UPI ID
  router.get('/invoices/:id/upi-qr', requireAuth(db), async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const inv = db
      .prepare(
        `SELECT i.*, op.upi_id, op.upi_display_name, op.is_demo_upi,
                COALESCE(op.business_name, u.business_name, u.name) AS owner_business
         FROM invoices i
         JOIN users u ON u.id = i.owner_id
         LEFT JOIN owner_profiles op ON op.user_id = u.id
         WHERE i.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!inv) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }

    const canAccess =
      user.role === 'admin' ||
      String(inv.contractor_id) === user.id ||
      String(inv.owner_id) === user.id ||
      (user.companyId && inv.company_id === user.companyId);
    if (!canAccess) {
      res.status(403).json({ error: 'Not authorized to view this invoice QR.' });
      return;
    }

    const upiId = inv.upi_id ? String(inv.upi_id).trim() : '';
    if (!upiId) {
      res.status(400).json({
        error: 'The dumper owner has not configured a UPI ID yet.',
        code: 'UPI_NOT_CONFIGURED',
      });
      return;
    }

    const outstandingPaise = Math.max(
      0,
      Number(inv.amount_paise) + Number(inv.late_fee_paise || 0) - Number(inv.paid_paise || 0)
    );
    const amountInr = (outstandingPaise / 100).toFixed(2);
    const pn = encodeURIComponent(String(inv.upi_display_name || inv.owner_business));
    const tn = encodeURIComponent(`FleetBridge ${String(inv.invoice_number)}`);
    const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${pn}&am=${amountInr}&cu=INR&tn=${tn}`;

    const qrDataUrl = await QRCode.toDataURL(upiUri, {
      width: 240,
      margin: 2,
      color: { dark: '#10243A', light: '#FFFFFF' },
    });

    res.json({
      upiId,
      displayName: String(inv.upi_display_name || inv.owner_business),
      amountInr,
      upiUri,
      qrDataUrl,
      isDemoUpi: Number(inv.is_demo_upi ?? 1) === 1,
    });
  });

  // Contractor submits direct UPI UTR + evidence (NEVER auto-verifies or lifts restrictions)
  router.post('/upi-submit', paymentWriteLimiter, requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const invoiceId = safeText(req.body?.invoiceId, 64);
    const utrReference = safeText(req.body?.utrReference, 64).toUpperCase();
    const amountInr = Number(req.body?.amountInr || 0);
    const receiptFileName = safeText(req.body?.receiptFileName, 160) || 'upi_receipt_ref.png';

    if (!invoiceId || !utrReference || utrReference.length < 8) {
      res.status(400).json({ error: 'Invoice ID and valid UTR/reference (8+ chars) are required.' });
      return;
    }
    if (!Number.isFinite(amountInr) || amountInr <= 0) {
      res.status(400).json({ error: 'Payment amount must be greater than zero.' });
      return;
    }

    const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId) as
      | Record<string, unknown>
      | undefined;
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }

    const isInvoiceContractor =
      String(inv.contractor_id) === user.id ||
      (user.role === 'company_manager' && user.companyId && inv.company_id === user.companyId);
    if (!isInvoiceContractor) {
      res.status(403).json({ error: 'Only the billed contractor may submit payment for this invoice.' });
      return;
    }

    const amountPaise = Math.round(amountInr * 100);
    const totalDuePaise = Number(inv.amount_paise) + Number(inv.late_fee_paise || 0);
    const remainingPaise = Math.max(0, totalDuePaise - Number(inv.paid_paise || 0));

    if (remainingPaise === 0) {
      res.status(400).json({ error: 'This invoice is already fully paid.' });
      return;
    }
    if (amountPaise > remainingPaise) {
      res.status(400).json({
        error: `Submitted amount (₹${amountInr.toLocaleString('en-IN')}) exceeds remaining invoice balance (₹${(remainingPaise / 100).toLocaleString('en-IN')}).`,
      });
      return;
    }

    const dupUtr = db
      .prepare(
        `SELECT id FROM payments WHERE utr_reference = ? AND status IN ('submitted','verified','paid') LIMIT 1`
      )
      .get(utrReference);
    if (dupUtr) {
      res.status(409).json({
        error: 'This UTR reference has already been submitted on FleetBridge.',
        code: 'DUPLICATE_UTR',
      });
      return;
    }

    const paymentId = `pay_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();

    try {
      db.prepare(
        `INSERT INTO payments (
          id, invoice_id, booking_id, contractor_id, owner_id, method, amount_paise,
          utr_reference, receipt_file_name, status, is_demo, created_at
        ) VALUES (?, ?, ?, ?, ?, 'direct_upi', ?, ?, ?, 'submitted', 1, ?)`
      ).run(
        paymentId,
        invoiceId,
        String(inv.booking_id),
        String(inv.contractor_id),
        String(inv.owner_id),
        amountPaise,
        utrReference,
        receiptFileName,
        nowIso
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE') || msg.includes('SQLITE_CONSTRAINT')) {
        res.status(409).json({
          error: 'This UTR reference has already been submitted on FleetBridge.',
          code: 'DUPLICATE_UTR',
        });
        return;
      }
      throw err;
    }

    notifyOnce(db, {
      userId: String(inv.owner_id),
      eventType: 'payment_submitted',
      eventKey: `pay_sub_${paymentId}`,
      title: `UPI Payment Submitted for ${String(inv.invoice_number)}`,
      message: `Contractor submitted UTR ${utrReference} for ₹${amountInr.toLocaleString('en-IN')}. Verify receipt in your bank/UPI app before approving.`,
      linkPath: '/dashboard/invoices',
    });

    logAudit(db, {
      actorId: user.id,
      actorRole: user.role,
      action: 'UPI_PAYMENT_SUBMITTED',
      entityType: 'payment',
      entityId: paymentId,
      details: { invoiceId, utrReference, amountPaise },
    });

    res.status(201).json({
      paymentId,
      status: 'submitted',
      message:
        'Payment claim submitted for owner bank/UPI verification. Invoice balance and restrictions update only after owner confirmation.',
    });
  });

  // Owner verifies or rejects submitted direct UPI payment
  router.post(
    '/:id/verify',
    requireAuth(db),
    requireRole('dumper_owner', 'company_manager', 'admin'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const decision = safeText(req.body?.decision, 20);
      const verificationNotes = safeText(req.body?.verificationNotes, 300);

      if (!['approve', 'reject'].includes(decision)) {
        res.status(400).json({ error: 'Decision must be approve or reject.' });
        return;
      }

      const payment = db.prepare(`SELECT * FROM payments WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!payment) {
        res.status(404).json({ error: 'Payment record not found.' });
        return;
      }

      if (user.role !== 'admin' && String(payment.owner_id) !== user.id) {
        res.status(403).json({ error: 'Only the receiving dumper owner or admin can verify this payment.' });
        return;
      }
      if (payment.status !== 'submitted') {
        res.status(400).json({ error: `Payment is already in status '${payment.status}'.` });
        return;
      }

      const nowIso = new Date().toISOString();
      const invoiceId = String(payment.invoice_id);
      const contractorId = String(payment.contractor_id);

      db.exec('BEGIN IMMEDIATE');
      try {
        const lockedPay = db
          .prepare(`SELECT status, amount_paise FROM payments WHERE id = ?`)
          .get(String(payment.id)) as { status: string; amount_paise: number } | undefined;
        if (!lockedPay || lockedPay.status !== 'submitted') {
          db.exec('ROLLBACK');
          res.status(409).json({ error: 'Payment was already processed by another request.' });
          return;
        }

        if (decision === 'approve') {
          const lockedInv = db
            .prepare(`SELECT amount_paise, late_fee_paise, paid_paise FROM invoices WHERE id = ?`)
            .get(invoiceId) as
            | { amount_paise: number; late_fee_paise: number | null; paid_paise: number | null }
            | undefined;
          if (!lockedInv) {
            db.exec('ROLLBACK');
            res.status(404).json({ error: 'Linked invoice not found.' });
            return;
          }
          const remainingPaise = Math.max(
            0,
            Number(lockedInv.amount_paise) +
              Number(lockedInv.late_fee_paise || 0) -
              Number(lockedInv.paid_paise || 0)
          );
          if (remainingPaise <= 0 || Number(lockedPay.amount_paise) > remainingPaise) {
            db.exec('ROLLBACK');
            res.status(409).json({
              error: `Cannot verify ₹${(Number(lockedPay.amount_paise) / 100).toLocaleString('en-IN')}: remaining invoice balance is ₹${(remainingPaise / 100).toLocaleString('en-IN')}.`,
              code: 'EXCEEDS_REMAINING_BALANCE',
            });
            return;
          }

          db.prepare(
            `UPDATE payments
             SET status = 'verified', verification_notes = ?, verified_by = ?, verified_at = ?
             WHERE id = ?`
          ).run(verificationNotes || 'Verified in bank/UPI statement', user.id, nowIso, String(payment.id));

          db.prepare(
            `UPDATE invoices SET paid_paise = paid_paise + ?, updated_at = ? WHERE id = ?`
          ).run(Number(lockedPay.amount_paise), nowIso, invoiceId);

          reconcileInvoiceAndRestrictions(db, contractorId);

          notifyOnce(db, {
            userId: contractorId,
            eventType: 'payment_verified',
            eventKey: `pay_ver_${String(payment.id)}`,
            title: `Payment Verified (UTR ${String(payment.utr_reference)})`,
            message: `Owner verified ₹${(Number(lockedPay.amount_paise) / 100).toLocaleString('en-IN')}. Invoice balance updated.`,
            linkPath: '/dashboard/invoices',
          });
        } else {
          db.prepare(
            `UPDATE payments
             SET status = 'rejected', verification_notes = ?, verified_by = ?, verified_at = ?
             WHERE id = ?`
          ).run(verificationNotes || 'UTR not credited in owner bank statement', user.id, nowIso, String(payment.id));

          notifyOnce(db, {
            userId: contractorId,
            eventType: 'payment_rejected',
            eventKey: `pay_rej_${String(payment.id)}`,
            title: `Payment Rejected (UTR ${String(payment.utr_reference)})`,
            message: verificationNotes || 'Owner could not verify this UTR in bank records. Submit valid proof or open a dispute.',
            linkPath: '/dashboard/invoices',
          });
        }

        logAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: decision === 'approve' ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
          entityType: 'payment',
          entityId: String(payment.id),
          details: { invoiceId, amountPaise: payment.amount_paise, verificationNotes },
        });

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const updatedBanner = getContractorRestrictionBanner(db, contractorId);
      res.json({
        message: decision === 'approve' ? 'Payment verified and account reconciled.' : 'Payment rejected.',
        contractorRestriction: updatedBanner,
      });
    }
  );

  // List payments scoped to caller
  router.get('/', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    let where = '';
    const params: string[] = [];
    if (user.role === 'contractor') {
      where = 'WHERE p.contractor_id = ?';
      params.push(user.id);
    } else if (user.role === 'dumper_owner') {
      where = 'WHERE p.owner_id = ?';
      params.push(user.id);
    } else if (user.role === 'company_manager') {
      if (user.companyId) {
        where = 'WHERE (i.company_id = ? OR p.contractor_id = ? OR p.owner_id = ?)';
        params.push(user.companyId, user.id, user.id);
      } else {
        where = 'WHERE (p.contractor_id = ? OR p.owner_id = ?)';
        params.push(user.id, user.id);
      }
    }

    const payments = db
      .prepare(
        `SELECT p.*, i.invoice_number, i.amount_paise AS invoice_total_paise, i.paid_paise AS invoice_paid_paise,
                c.name AS contractor_name, COALESCE(cp.business_name, c.business_name) AS contractor_business,
                o.name AS owner_name, COALESCE(op.business_name, o.business_name) AS owner_business
         FROM payments p
         JOIN invoices i ON i.id = p.invoice_id
         JOIN users c ON c.id = p.contractor_id
         LEFT JOIN contractor_profiles cp ON cp.user_id = c.id
         JOIN users o ON o.id = p.owner_id
         LEFT JOIN owner_profiles op ON op.user_id = o.id
         ${where}
         ORDER BY p.created_at DESC`
      )
      .all(...params);

    res.json({ payments });
  });

  // Modular Payment Gateway Integration (Razorpay-compatible architecture)
  router.get('/gateway/status', requireAuth(db), (_req, res) => {
    const configured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
    res.json({
      provider: 'razorpay_modular',
      configured,
      webhookSecretConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
      message: configured
        ? 'Gateway credentials detected.'
        : 'Modular gateway ready. Supply RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET in server environment to enable live checkout.',
    });
  });

  router.post(
    '/gateway/create-order',
    paymentWriteLimiter,
    requireAuth(db),
    requireRole('contractor', 'company_manager', 'admin'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const invoiceId = safeText(req.body?.invoiceId, 64);
      const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId) as
        | Record<string, unknown>
        | undefined;
      if (!inv) {
        res.status(404).json({ error: 'Invoice not found.' });
        return;
      }

      const canCreateOrder =
        user.role === 'admin' ||
        String(inv.contractor_id) === user.id ||
        (user.role === 'company_manager' && user.companyId && inv.company_id === user.companyId);
      if (!canCreateOrder) {
        res.status(403).json({ error: 'Not authorized to create a payment order for this invoice.' });
        return;
      }

      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      if (!keyId || !keySecret) {
        res.status(503).json({
          error:
            'Payment gateway checkout is not enabled yet because RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not configured. Use Direct UPI payment in the meantime.',
          code: 'GATEWAY_NOT_CONFIGURED',
        });
        return;
      }

      const outstandingPaise = Math.max(
        0,
        Number(inv.amount_paise) + Number(inv.late_fee_paise || 0) - Number(inv.paid_paise || 0)
      );
      if (outstandingPaise <= 0) {
        res.status(400).json({ error: 'Invoice already paid.' });
        return;
      }

      const orderId = `order_fb_${crypto.randomUUID().slice(0, 12)}`;
      db.prepare(
        `INSERT INTO payment_attempts (id, invoice_id, gateway_order_id, idempotency_key, amount_paise, status, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, 'created', ?, ?)`
      ).run(
        `att_${crypto.randomUUID().slice(0, 10)}`,
        invoiceId,
        orderId,
        `order_${invoiceId}_${Date.now()}`,
        outstandingPaise,
        JSON.stringify({ keyId: keyId.slice(0, 8) + '***', amountPaise: outstandingPaise }),
        new Date().toISOString()
      );

      res.json({ orderId, amountPaise: outstandingPaise, currency: 'INR', keyId });
    }
  );

  // Webhook with HMAC-SHA256 signature verification & duplicate event idempotency protection
  router.post('/gateway/webhook', (req: Request & { rawBody?: Buffer }, res) => {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      res.status(503).json({ error: 'Gateway webhook secret is not configured.' });
      return;
    }

    const signature = String(req.headers['x-razorpay-signature'] || '');
    const rawPayload = req.rawBody && req.rawBody.length > 0 ? req.rawBody : Buffer.from(JSON.stringify(req.body || {}));
    const expectedSig = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawPayload)
      .digest('hex');

    if (
      !signature ||
      signature.length !== expectedSig.length ||
      !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))
    ) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const eventId = safeText(req.body?.event_id || req.headers['x-razorpay-event-id'], 120);
    const invoiceId = safeText(req.body?.payload?.payment?.entity?.notes?.invoiceId, 64);
    const gatewayPaymentId = safeText(req.body?.payload?.payment?.entity?.id, 80);
    const amountPaise = Math.round(Number(req.body?.payload?.payment?.entity?.amount || 0));

    if (!eventId || !invoiceId || !gatewayPaymentId || !Number.isFinite(amountPaise) || amountPaise <= 0) {
      res.status(400).json({ error: 'Malformed webhook payload.' });
      return;
    }

    const duplicate = db
      .prepare(`SELECT id FROM payment_attempts WHERE idempotency_key = ?`)
      .get(eventId);
    if (duplicate) {
      res.json({ status: 'duplicate_ignored' });
      return;
    }

    const dupGatewayPay = db
      .prepare(`SELECT id FROM payments WHERE gateway_payment_id = ? LIMIT 1`)
      .get(gatewayPaymentId);
    if (dupGatewayPay) {
      res.json({ status: 'duplicate_ignored' });
      return;
    }

    const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId) as
      | Record<string, unknown>
      | undefined;
    if (!inv) {
      res.status(404).json({ error: 'Referenced invoice not found.' });
      return;
    }

    const remainingPaise = Math.max(
      0,
      Number(inv.amount_paise) + Number(inv.late_fee_paise || 0) - Number(inv.paid_paise || 0)
    );
    if (remainingPaise <= 0) {
      res.status(400).json({ error: 'Invoice already settled.' });
      return;
    }
    const creditedPaise = Math.min(amountPaise, remainingPaise);

    const nowIso = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO payment_attempts (id, invoice_id, gateway_order_id, idempotency_key, amount_paise, status, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, 'captured', ?, ?)`
      ).run(
        `att_${crypto.randomUUID().slice(0, 10)}`,
        invoiceId,
        gatewayPaymentId,
        eventId,
        creditedPaise,
        rawPayload.toString('utf8'),
        nowIso
      );

      db.prepare(
        `INSERT INTO payments (id, invoice_id, booking_id, contractor_id, owner_id, method, amount_paise, gateway_payment_id, status, verified_at, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, 'gateway_razorpay', ?, ?, 'verified', ?, 0, ?)`
      ).run(
        `pay_${crypto.randomUUID().slice(0, 10)}`,
        invoiceId,
        String(inv.booking_id),
        String(inv.contractor_id),
        String(inv.owner_id),
        creditedPaise,
        gatewayPaymentId,
        nowIso,
        nowIso
      );

      db.prepare(`UPDATE invoices SET paid_paise = paid_paise + ?, updated_at = ? WHERE id = ?`).run(
        creditedPaise,
        nowIso,
        invoiceId
      );

      reconcileInvoiceAndRestrictions(db, String(inv.contractor_id));
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json({ status: 'processed' });
  });

  // Payment Extensions
  router.post('/extensions', paymentWriteLimiter, requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const invoiceId = safeText(req.body?.invoiceId, 64);
    const requestedDueDate = safeText(req.body?.requestedDueDate, 10);
    const reason = safeText(req.body?.reason, 400);

    if (!invoiceId || !isValidIsoDate(requestedDueDate) || !reason) {
      res.status(400).json({ error: 'Invoice ID, valid requestedDueDate, and reason are required.' });
      return;
    }
    if (requestedDueDate < todayIsoDate()) {
      res.status(400).json({ error: 'Requested due date cannot be in the past.' });
      return;
    }

    const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId) as
      | Record<string, unknown>
      | undefined;
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    const isAuthorizedContractor =
      String(inv.contractor_id) === user.id ||
      (user.role === 'company_manager' && user.companyId && inv.company_id === user.companyId);
    if (!isAuthorizedContractor) {
      res.status(403).json({ error: 'Not authorized to request an extension for this invoice.' });
      return;
    }

    const extId = `ext_${crypto.randomUUID().slice(0, 10)}`;
    db.prepare(
      `INSERT INTO payment_extensions (id, invoice_id, contractor_id, owner_id, requested_due_date, reason, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
    ).run(extId, invoiceId, String(inv.contractor_id), String(inv.owner_id), requestedDueDate, reason, new Date().toISOString());

    notifyOnce(db, {
      userId: String(inv.owner_id),
      eventType: 'extension_requested',
      eventKey: `ext_req_${extId}`,
      title: `Payment Extension Requested for ${String(inv.invoice_number)}`,
      message: `Contractor requested extension until ${requestedDueDate}: ${reason}`,
      linkPath: '/dashboard/disputes',
    });

    res.status(201).json({ id: extId, message: 'Payment extension request sent.' });
  });

  router.patch(
    '/extensions/:id',
    requireAuth(db),
    requireRole('dumper_owner', 'admin'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const decision = safeText(req.body?.decision, 20);
      const reviewNotes = safeText(req.body?.reviewNotes, 300);

      if (!['approved', 'rejected'].includes(decision)) {
        res.status(400).json({ error: 'Decision must be approved or rejected.' });
        return;
      }

      const ext = db.prepare(`SELECT * FROM payment_extensions WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!ext) {
        res.status(404).json({ error: 'Extension request not found.' });
        return;
      }
      if (user.role !== 'admin' && String(ext.owner_id) !== user.id) {
        res.status(403).json({ error: 'Not authorized.' });
        return;
      }
      if (ext.status !== 'pending') {
        res.status(400).json({ error: `Extension request is already '${ext.status}'.` });
        return;
      }

      const nowIso = new Date().toISOString();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `UPDATE payment_extensions SET status = ?, reviewed_by = ?, review_notes = ?, reviewed_at = ? WHERE id = ?`
        ).run(decision, user.id, reviewNotes, nowIso, String(ext.id));

        if (decision === 'approved') {
          const inv = db
            .prepare(`SELECT grace_period_days FROM invoices WHERE id = ?`)
            .get(String(ext.invoice_id)) as { grace_period_days: number };
          const newDue = String(ext.requested_due_date);
          const newGraceEnd = addDaysIso(newDue, Number(inv.grace_period_days || 3));
          db.prepare(
            `UPDATE invoices SET due_date = ?, grace_end_date = ?, updated_at = ? WHERE id = ?`
          ).run(newDue, newGraceEnd, nowIso, String(ext.invoice_id));

          reconcileInvoiceAndRestrictions(db, String(ext.contractor_id));
        }

        logAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: `EXTENSION_${decision.toUpperCase()}`,
          entityType: 'payment_extension',
          entityId: String(ext.id),
          details: { invoiceId: ext.invoice_id, requestedDueDate: ext.requested_due_date, reviewNotes },
        });

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      res.json({ message: `Payment extension ${decision}.` });
    }
  );

  // Disputes & Extensions (strictly scoped by role & tenant)
  router.get('/disputes', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    let where = 'WHERE 1 = 0';
    const params: string[] = [];
    if (user.role === 'admin') {
      where = '';
    } else if (user.role === 'company_manager' && user.companyId) {
      where = 'WHERE (i.company_id = ? OR d.raised_by = ? OR d.against_user_id = ?)';
      params.push(user.companyId, user.id, user.id);
    } else {
      where = 'WHERE (d.raised_by = ? OR d.against_user_id = ?)';
      params.push(user.id, user.id);
    }

    const disputes = db
      .prepare(
        `SELECT d.*, i.invoice_number, i.amount_paise, i.status AS invoice_status,
                r.name AS raised_by_name, a.name AS against_name
         FROM payment_disputes d
         JOIN invoices i ON i.id = d.invoice_id
         JOIN users r ON r.id = d.raised_by
         JOIN users a ON a.id = d.against_user_id
         ${where}
         ORDER BY d.created_at DESC`
      )
      .all(...params);

    let extWhere = 'WHERE 1 = 0';
    const extParams: string[] = [];
    if (user.role === 'admin') {
      extWhere = '';
    } else if (user.role === 'contractor') {
      extWhere = 'WHERE e.contractor_id = ?';
      extParams.push(user.id);
    } else if (user.role === 'dumper_owner') {
      extWhere = 'WHERE e.owner_id = ?';
      extParams.push(user.id);
    } else if (user.role === 'company_manager') {
      if (user.companyId) {
        extWhere = 'WHERE (i.company_id = ? OR e.contractor_id = ? OR e.owner_id = ?)';
        extParams.push(user.companyId, user.id, user.id);
      } else {
        extWhere = 'WHERE (e.contractor_id = ? OR e.owner_id = ?)';
        extParams.push(user.id, user.id);
      }
    }

    const extensions = db
      .prepare(
        `SELECT e.*, i.invoice_number, i.due_date AS current_due_date,
                c.name AS contractor_name, COALESCE(cp.business_name, c.business_name) AS contractor_business
         FROM payment_extensions e
         JOIN invoices i ON i.id = e.invoice_id
         JOIN users c ON c.id = e.contractor_id
         LEFT JOIN contractor_profiles cp ON cp.user_id = c.id
         ${extWhere}
         ORDER BY e.created_at DESC`
      )
      .all(...extParams);

    res.json({ disputes, extensions });
  });

  router.post('/disputes', paymentWriteLimiter, requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const invoiceId = safeText(req.body?.invoiceId, 64);
    const paymentId = safeText(req.body?.paymentId, 64) || null;
    const reason = safeText(req.body?.reason, 160);
    const description = safeText(req.body?.description, 600);
    const evidenceNotes = safeText(req.body?.evidenceNotes, 400);

    if (!invoiceId || !reason || !description) {
      res.status(400).json({ error: 'Invoice ID, reason, and description are required.' });
      return;
    }

    const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId) as
      | Record<string, unknown>
      | undefined;
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }

    const isCompanyTenant = Boolean(user.role === 'company_manager' && user.companyId && inv.company_id === user.companyId);
    const isContractor = String(inv.contractor_id) === user.id || isCompanyTenant;
    const isOwner = String(inv.owner_id) === user.id;
    if (!isContractor && !isOwner && user.role !== 'admin') {
      res.status(403).json({ error: 'Not authorized to dispute this invoice.' });
      return;
    }

    if (paymentId) {
      const linkedPayment = db
        .prepare(`SELECT id, invoice_id FROM payments WHERE id = ?`)
        .get(paymentId) as { id: string; invoice_id: string } | undefined;
      if (!linkedPayment || linkedPayment.invoice_id !== invoiceId) {
        res.status(400).json({ error: 'Referenced payment does not belong to this invoice.' });
        return;
      }
    }

    const againstUserId = isOwner ? String(inv.contractor_id) : String(inv.owner_id);
    const id = `dsp_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO payment_disputes (id, invoice_id, payment_id, raised_by, against_user_id, reason, description, evidence_notes, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`
      ).run(id, invoiceId, paymentId, user.id, againstUserId, reason, description, evidenceNotes, nowIso);

      reconcileInvoiceAndRestrictions(db, String(inv.contractor_id));

      notifyOnce(db, {
        userId: againstUserId,
        eventType: 'dispute_opened',
        eventKey: `dsp_open_${id}`,
        title: `Dispute Opened on ${String(inv.invoice_number)}`,
        message: `${user.name} raised a payment dispute: ${reason}`,
        linkPath: '/dashboard/disputes',
      });

      logAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'DISPUTE_OPENED',
        entityType: 'payment_dispute',
        entityId: id,
        details: { invoiceId, reason },
      });

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.status(201).json({ id, message: 'Dispute opened and entered controlled review.' });
  });

  router.patch(
    '/disputes/:id',
    requireAuth(db),
    requireRole('admin', 'dumper_owner'),
    (req: AuthedRequest, res) => {
      const user = req.authUser!;
      const status = safeText(req.body?.status, 30);
      const resolutionNotes = safeText(req.body?.resolutionNotes, 500);

      if (!['under_review', 'resolved_contractor', 'resolved_owner', 'closed'].includes(status)) {
        res.status(400).json({ error: 'Invalid dispute resolution status.' });
        return;
      }
      if (status !== 'under_review' && !resolutionNotes) {
        res.status(400).json({ error: 'Resolution notes are required.' });
        return;
      }

      const dsp = db.prepare(`SELECT * FROM payment_disputes WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!dsp) {
        res.status(404).json({ error: 'Dispute not found.' });
        return;
      }
      if (['resolved_contractor', 'resolved_owner', 'closed'].includes(String(dsp.status))) {
        res.status(400).json({ error: `Dispute is already finalized in status '${dsp.status}'.` });
        return;
      }

      if (user.role === 'dumper_owner' && String(dsp.against_user_id) !== user.id && String(dsp.raised_by) !== user.id) {
        res.status(403).json({ error: 'Not authorized.' });
        return;
      }
      if (user.role === 'dumper_owner' && status === 'resolved_owner') {
        res.status(403).json({ error: 'Only platform admin can issue binding owner-favor resolutions.' });
        return;
      }

      const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(String(dsp.invoice_id)) as
        | Record<string, unknown>
        | undefined;
      const nowIso = new Date().toISOString();

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `UPDATE payment_disputes
           SET status = ?, resolution_notes = ?, resolved_by = ?, resolved_at = ?
           WHERE id = ?`
        ).run(
          status,
          resolutionNotes || null,
          status === 'under_review' ? null : user.id,
          status === 'under_review' ? null : nowIso,
          String(dsp.id)
        );

        if (inv && status === 'resolved_contractor') {
          // If resolved in contractor's favor (e.g. UTR proof accepted), mark invoice paid
          db.prepare(`UPDATE invoices SET paid_paise = amount_paise + late_fee_paise, updated_at = ? WHERE id = ?`).run(
            nowIso,
            String(inv.id)
          );
        }

        if (inv) {
          reconcileInvoiceAndRestrictions(db, String(inv.contractor_id));
        }

        logAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: 'DISPUTE_UPDATED',
          entityType: 'payment_dispute',
          entityId: String(dsp.id),
          details: { status, resolutionNotes },
        });

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      res.json({ message: 'Dispute updated.' });
    }
  );

  // Contractor Payment Reliability Profile (verified records only)
  router.get('/contractors/:id/reliability', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const targetId = req.params.id;
    const allowed =
      user.role === 'admin' ||
      user.role === 'dumper_owner' ||
      user.role === 'company_manager' ||
      user.id === targetId;

    if (!allowed) {
      res.status(403).json({ error: 'Not authorized to view contractor financial reliability.' });
      return;
    }

    const profile = computeContractorReliability(db, targetId);
    if (!profile) {
      res.status(404).json({ error: 'Contractor not found.' });
      return;
    }

    res.json({ reliability: profile });
  });

  // List contractor reliability directory for owners & admins
  router.get(
    '/contractors/reliability-directory',
    requireAuth(db),
    requireRole('dumper_owner', 'admin', 'company_manager'),
    (_req, res) => {
      const contractors = db
        .prepare(`SELECT id FROM users WHERE role = 'contractor' ORDER BY name ASC`)
        .all() as Array<{ id: string }>;

      const directory = contractors
        .map((c) => computeContractorReliability(db, c.id))
        .filter(Boolean);

      res.json({ contractors: directory });
    }
  );

  return router;
}
