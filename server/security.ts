import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { AuthUser, UserRole } from '../shared/types.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
let warnedMissingJwtSecret = false;

function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production' && !warnedMissingJwtSecret) {
    warnedMissingJwtSecret = true;
    console.warn(
      '[FleetBridge Security] JWT_SECRET is missing or < 16 chars in production; using an ephemeral process secret. Configure JWT_SECRET in environment variables.'
    );
  }
  return EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export interface TokenPayload {
  sub: string;
  role: UserRole;
  email: string;
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '12h' });
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as TokenPayload;
    if (!decoded || typeof decoded.sub !== 'string') return null;
    return decoded;
  } catch {
    return null;
  }
}

export interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

export function loadAuthUser(db: DatabaseSync, userId: string): AuthUser | null {
  const row = db
    .prepare(
      `SELECT u.*, cp.is_restricted, cp.restriction_reason
       FROM users u
       LEFT JOIN contractor_profiles cp ON cp.user_id = u.id
       WHERE u.id = ?`
    )
    .get(userId) as Record<string, unknown> | undefined;

  if (!row) return null;

  let completion = 35;
  if (String(row.business_name || '').trim()) completion += 15;
  if (String(row.address || '').trim()) completion += 15;
  if (Number(row.email_verified) === 1) completion += 10;
  if (Number(row.phone_verified) === 1) completion += 10;
  if (row.verification_status === 'approved') completion += 15;

  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    phone: String(row.phone),
    role: row.role as UserRole,
    businessName: String(row.business_name || ''),
    address: String(row.address || ''),
    verificationStatus: row.verification_status as AuthUser['verificationStatus'],
    verificationNotes: row.verification_notes ? String(row.verification_notes) : null,
    status: row.status as AuthUser['status'],
    emailVerified: Number(row.email_verified) === 1,
    phoneVerified: Number(row.phone_verified) === 1,
    companyId: row.company_id ? String(row.company_id) : null,
    isRestricted: Number(row.is_restricted || 0) === 1,
    restrictionReason: row.restriction_reason ? String(row.restriction_reason) : null,
    profileCompletion: Math.min(100, completion),
    createdAt: String(row.created_at),
  };
}

export function requireAuth(db: DatabaseSync) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }
    const user = loadAuthUser(db, payload.sub);
    if (!user) {
      res.status(401).json({ error: 'User account not found.' });
      return;
    }
    if (user.status === 'suspended') {
      res.status(403).json({
        error: 'Your account has been suspended by platform administration.',
        code: 'ACCOUNT_SUSPENDED',
      });
      return;
    }
    req.authUser = user;
    next();
  };
}

export function optionalAuth(db: DatabaseSync) {
  return (req: AuthedRequest, _res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const payload = verifyToken(authHeader.slice(7).trim());
      if (payload) {
        const user = loadAuthUser(db, payload.sub);
        if (user && user.status === 'active') {
          req.authUser = user;
        }
      }
    }
    next();
  };
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${roles.join(' or ')}.`,
        code: 'FORBIDDEN_ROLE',
      });
      return;
    }
    next();
  };
}

export function requireVerifiedUser() {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role !== 'admin' && req.authUser.verificationStatus !== 'approved') {
      res.status(403).json({
        error:
          'Account verification is required before performing this action. Current status: ' +
          req.authUser.verificationStatus,
        code: 'VERIFICATION_REQUIRED',
      });
      return;
    }
    next();
  };
}

export function logAudit(
  db: DatabaseSync,
  params: {
    actorId: string | null;
    actorRole: string | null;
    action: string;
    entityType: string;
    entityId: string;
    details?: Record<string, unknown>;
    ipAddress?: string | null;
  }
): void {
  const id = `aud_${crypto.randomUUID().slice(0, 12)}`;
  db.prepare(
    `INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, details_json, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.actorId,
    params.actorRole,
    params.action,
    params.entityType,
    params.entityId,
    JSON.stringify(params.details || {}),
    params.ipAddress || null,
    new Date().toISOString()
  );
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_RATE_LIMIT === 'true') {
      next();
      return;
    }
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    if (rateBuckets.size > 500) {
      for (const [bucketKey, existing] of rateBuckets.entries()) {
        if (now > existing.resetAt) rateBuckets.delete(bucketKey);
      }
    }
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
      return;
    }
    next();
  };
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
}

export function safeText(input: unknown, maxLen = 500): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isValidUpiId(upiId: string): boolean {
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/.test(upiId);
}

export function isValidIsoDate(dateStr: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr) && !Number.isNaN(Date.parse(dateStr));
}
