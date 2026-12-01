import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Router } from 'express';
import {
  type AuthedRequest,
  createRateLimiter,
  hashPassword,
  isValidEmail,
  isValidUpiId,
  loadAuthUser,
  logAudit,
  requireAuth,
  safeText,
  signToken,
  verifyPassword,
} from '../security.ts';
import { getContractorRestrictionBanner, notifyOnce } from '../services/accountability.ts';
import type { UserRole } from '../../shared/types.ts';

export function createAuthRouter(db: DatabaseSync): Router {
  const router = Router();
  const authLimiter = createRateLimiter(30, 60_000);

  router.get('/demo-accounts', (_req, res) => {
    if (process.env.NODE_ENV === 'production') {
      res.json({ isDemoEnvironment: false, accounts: [] });
      return;
    }

    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.role, u.business_name, u.verification_status,
                COALESCE(cp.is_restricted, 0) AS is_restricted
         FROM users u
         LEFT JOIN contractor_profiles cp ON cp.user_id = u.id
         WHERE u.email IN (
           'admin@fleetbridge.in',
           'rajesh.patil@patilinfra.in',
           'vikram.singh@shaktihaulage.in',
           'meera.deshmukh@deccantippers.in',
           'arjun.mehta@metrobuild.in',
           'suresh.nair@kaveriroads.in',
           'ananya.rao@vertexurban.in',
           'fleet.ops@bharatbuildcorp.in'
         )
         ORDER BY CASE u.role
           WHEN 'admin' THEN 1
           WHEN 'dumper_owner' THEN 2
           WHEN 'contractor' THEN 3
           ELSE 4
         END, u.name ASC`
      )
      .all() as Array<Record<string, unknown>>;

    res.json({
      isDemoEnvironment: true,
      accounts: rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        email: String(r.email),
        role: String(r.role),
        businessName: String(r.business_name),
        isRestricted: Number(r.is_restricted) === 1,
      })),
    });
  });

  router.post('/register', authLimiter, (req, res) => {
    const name = safeText(req.body?.name, 120);
    const email = safeText(req.body?.email, 160).toLowerCase();
    const phone = safeText(req.body?.phone, 24);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role = req.body?.role as UserRole;
    const businessName = safeText(req.body?.businessName, 160);
    const address = safeText(req.body?.address, 260);
    const consentAccepted = Boolean(req.body?.consentAccepted);
    const gstNumber = safeText(req.body?.gstNumber, 20);

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }
    if (!phone || phone.length < 8) {
      res.status(400).json({ error: 'A valid phone number is required.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    if (!['dumper_owner', 'contractor', 'company_manager'].includes(role)) {
      res.status(400).json({ error: 'Role must be dumper_owner, contractor, or company_manager.' });
      return;
    }
    if (!consentAccepted) {
      res.status(400).json({ error: 'You must accept the FleetBridge terms and privacy policy.' });
      return;
    }

    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const userId = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();
    const pwHash = hashPassword(password);
    let companyId: string | null = null;

    db.exec('BEGIN IMMEDIATE');
    try {
      if (role === 'company_manager') {
        companyId = `comp_${crypto.randomUUID().slice(0, 10)}`;
        db.prepare(
          `INSERT INTO companies (id, name, gstin, address, subscription_plan_id, created_at)
           VALUES (?, ?, ?, ?, 'plan_owner_starter', ?)`
        ).run(companyId, businessName || `${name} Construction`, gstNumber || null, address, nowIso);
      }

      db.prepare(
        `INSERT INTO users (
          id, name, email, phone, password_hash, role, business_name, address, consent_accepted,
          verification_status, status, email_verified, phone_verified, company_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'pending_verification', 'active', 0, 0, ?, ?, ?)`
      ).run(userId, name, email, phone, pwHash, role, businessName || name, address, companyId, nowIso, nowIso);

      if (role === 'dumper_owner' || role === 'company_manager') {
        db.prepare(
          `INSERT INTO owner_profiles (user_id, business_name, gst_number, city, state, is_demo_upi, created_at)
           VALUES (?, ?, ?, '', '', 0, ?)`
        ).run(userId, businessName || name, gstNumber || null, nowIso);
      }
      if (role === 'contractor' || role === 'company_manager') {
        db.prepare(
          `INSERT INTO contractor_profiles (user_id, business_name, gst_number, is_restricted, created_at)
           VALUES (?, ?, ?, 0, ?)`
        ).run(userId, businessName || name, gstNumber || null, nowIso);
      }
      if (companyId) {
        db.prepare(
          `INSERT INTO company_memberships (id, company_id, user_id, company_role, member_name, member_email, status, created_at)
           VALUES (?, ?, ?, 'company_admin', ?, ?, 'active', ?)`
        ).run(`mem_${crypto.randomUUID().slice(0, 10)}`, companyId, userId, name, email, nowIso);
      }

      notifyOnce(db, {
        userId,
        eventType: 'registration_completed',
        eventKey: `reg_${userId}`,
        title: 'Welcome to FleetBridge',
        message: 'Your registration is complete and pending verification review by platform operations.',
        linkPath: '/dashboard/profile',
      });

      logAudit(db, {
        actorId: userId,
        actorRole: role,
        action: 'USER_REGISTERED',
        entityType: 'user',
        entityId: userId,
        details: { email, role },
        ipAddress: req.ip || null,
      });

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const user = loadAuthUser(db, userId)!;
    const token = signToken({ sub: user.id, role: user.role, email: user.email });
    res.status(201).json({ token, user });
  });

  router.post('/login', authLimiter, (req, res) => {
    const email = safeText(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const row = db
      .prepare(`SELECT id, password_hash, status, role, email FROM users WHERE email = ?`)
      .get(email) as
      | { id: string; password_hash: string; status: string; role: UserRole; email: string }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (row.status === 'suspended') {
      res.status(403).json({
        error: 'Your account is suspended. Contact FleetBridge support for assistance.',
        code: 'ACCOUNT_SUSPENDED',
      });
      return;
    }

    const user = loadAuthUser(db, row.id)!;
    const token = signToken({ sub: user.id, role: user.role, email: user.email });
    const restrictionBanner =
      user.role === 'contractor' ? getContractorRestrictionBanner(db, user.id) : null;

    logAudit(db, {
      actorId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN',
      entityType: 'user',
      entityId: user.id,
      ipAddress: req.ip || null,
    });

    res.json({ token, user, restrictionBanner });
  });

  router.post('/forgot-password', authLimiter, (req, res) => {
    const email = safeText(req.body?.email, 160).toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Valid email is required.' });
      return;
    }
    const user = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email) as
      | { id: string }
      | undefined;

    // Never reveal account existence in production responses; return clean message
    if (user) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
      db.prepare(
        `INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(`pwr_${crypto.randomUUID().slice(0, 10)}`, user.id, tokenHash, expiresAt, new Date().toISOString());

      res.json({
        message: 'If an account matches that email, a password reset link has been prepared.',
        emailConfigured: Boolean(process.env.SMTP_HOST),
        devResetToken: process.env.NODE_ENV !== 'production' ? rawToken : undefined,
      });
      return;
    }

    res.json({
      message: 'If an account matches that email, a password reset link has been prepared.',
      emailConfigured: Boolean(process.env.SMTP_HOST),
    });
  });

  router.post('/reset-password', authLimiter, (req, res) => {
    const token = safeText(req.body?.token, 128);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!token || newPassword.length < 8) {
      res.status(400).json({ error: 'Valid reset token and password (8+ chars) required.' });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const resetRow = db
      .prepare(
        `SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1`
      )
      .get(tokenHash) as Record<string, unknown> | undefined;

    if (!resetRow || Date.now() > Date.parse(String(resetRow.expires_at))) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }

    const nowIso = new Date().toISOString();
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`).run(
      hashPassword(newPassword),
      nowIso,
      String(resetRow.user_id)
    );
    db.prepare(`UPDATE password_resets SET used_at = ? WHERE id = ?`).run(nowIso, String(resetRow.id));

    res.json({ message: 'Password updated successfully. You may now sign in.' });
  });

  router.get('/me', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const ownerProfile = db
      .prepare(`SELECT * FROM owner_profiles WHERE user_id = ?`)
      .get(user.id) as Record<string, unknown> | undefined;
    const contractorProfile = db
      .prepare(`SELECT * FROM contractor_profiles WHERE user_id = ?`)
      .get(user.id) as Record<string, unknown> | undefined;
    const restrictionBanner =
      user.role === 'contractor' ? getContractorRestrictionBanner(db, user.id) : null;
    const unreadNotifications = Number(
      (
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0`)
          .get(user.id) as { cnt: number }
      ).cnt
    );

    res.json({
      user,
      ownerProfile: ownerProfile || null,
      contractorProfile: contractorProfile || null,
      restrictionBanner,
      unreadNotifications,
    });
  });

  router.patch('/profile', requireAuth(db), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const name = safeText(req.body?.name, 120) || user.name;
    const phone = safeText(req.body?.phone, 24) || user.phone;
    const businessName = safeText(req.body?.businessName, 160) || user.businessName;
    const address = safeText(req.body?.address, 260) || user.address;
    const city = safeText(req.body?.city, 80);
    const state = safeText(req.body?.state, 80);
    const gstNumber = safeText(req.body?.gstNumber, 20);
    const upiId = safeText(req.body?.upiId, 80);
    const upiDisplayName = safeText(req.body?.upiDisplayName, 120);
    const bankLast4 = safeText(req.body?.bankLast4, 4);
    const bio = safeText(req.body?.bio, 400);
    const submitForVerification = Boolean(req.body?.submitForVerification);

    if (upiId && !isValidUpiId(upiId)) {
      res.status(400).json({ error: 'Invalid UPI ID format (expected name@handle).' });
      return;
    }

    const nowIso = new Date().toISOString();
    const nextVerificationStatus =
      submitForVerification && user.verificationStatus !== 'approved'
        ? 'pending_verification'
        : user.verificationStatus;

    db.prepare(
      `UPDATE users
       SET name = ?, phone = ?, business_name = ?, address = ?, verification_status = ?, updated_at = ?
       WHERE id = ?`
    ).run(name, phone, businessName, address, nextVerificationStatus, nowIso, user.id);

    if (user.role === 'dumper_owner' || user.role === 'company_manager') {
      db.prepare(
        `UPDATE owner_profiles
         SET business_name = ?, gst_number = COALESCE(NULLIF(?, ''), gst_number),
             city = COALESCE(NULLIF(?, ''), city), state = COALESCE(NULLIF(?, ''), state),
             upi_id = COALESCE(NULLIF(?, ''), upi_id),
             upi_display_name = COALESCE(NULLIF(?, ''), upi_display_name),
             bank_last4 = COALESCE(NULLIF(?, ''), bank_last4),
             is_demo_upi = CASE WHEN ? != '' THEN 0 ELSE is_demo_upi END,
             bio = COALESCE(NULLIF(?, ''), bio)
         WHERE user_id = ?`
      ).run(
        businessName,
        gstNumber,
        city,
        state,
        upiId,
        upiDisplayName,
        bankLast4,
        upiId,
        bio,
        user.id
      );
    }

    if (user.role === 'contractor' || user.role === 'company_manager') {
      db.prepare(
        `UPDATE contractor_profiles
         SET business_name = ?, gst_number = COALESCE(NULLIF(?, ''), gst_number),
             city = COALESCE(NULLIF(?, ''), city), state = COALESCE(NULLIF(?, ''), state)
         WHERE user_id = ?`
      ).run(businessName, gstNumber, city, state, user.id);
    }

    if (submitForVerification) {
      notifyOnce(db, {
        userId: user.id,
        eventType: 'verification_submitted',
        eventKey: `verif_sub_${user.id}_${nowIso.slice(0, 10)}`,
        title: 'Verification Documents Submitted',
        message: 'Your business verification package is queued for platform compliance review.',
        linkPath: '/dashboard/profile',
      });
    }

    logAudit(db, {
      actorId: user.id,
      actorRole: user.role,
      action: 'PROFILE_UPDATED',
      entityType: 'user',
      entityId: user.id,
      details: { submitForVerification, upiUpdated: Boolean(upiId) },
    });

    res.json({ user: loadAuthUser(db, user.id) });
  });

  return router;
}
