# Security Summary

**Reviewed Files**: 40  
**Issues Resolved**: 15  

### Issues Resolved

| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Accountability Rule Bypass | `server/services/accountability.ts` | 144 | Any single historical admin override row caused `activeOverride` to exempt a contractor from all future overdue invoice restrictions, and reconciliation auto-lifted manual admin compliance holds (`triggered_by_invoice_id IS NULL`). | Critical | Fixed | Removed the blanket `activeOverride` check so only individually overridden invoices are excluded, and scoped auto-lifting strictly to invoice-triggered restrictions while preserving manual compliance holds. |
| Missing Role & Tenant Scope on Maintenance | `server/routes/operations.ts` | 382 | `GET /api/maintenance` lacked role gating and failed open for contractors (`where = ''`), exposing all fleet maintenance records across tenants; `company_manager` could not manage company-owned vehicles unless listed as direct owner. | High | Fixed | Enforced `requireRole('dumper_owner', 'company_manager', 'admin')` on `GET /api/maintenance`, scoped company managers to `(v.company_id = ? OR m.owner_id = ?)`, and added company tenant authorization on `POST /api/maintenance`. |
| Cross-Tenant Extension & Dispute Leakage | `server/routes/payments.ts` | 669 | `GET /api/payments/disputes` left `extWhere` empty for `company_manager`, exposing payment extensions from unrelated companies and contractors. | High | Fixed | Scoped both disputes and extensions queries to `(i.company_id = ? OR ...)` for `company_manager` and applied fail-closed `WHERE 1 = 0` defaults for unrecognized roles. |
| Payment Extension Cross-Tenant IDOR & Replay | `server/routes/payments.ts` | 562 | `POST /api/payments/extensions` allowed any `company_manager` to file an extension on any contractor's invoice without checking `company_id`, and `PATCH /api/payments/extensions/:id` allowed re-deciding already settled extensions. | High | Fixed | Enforced strict invoice contractor or matching `company_id` ownership, validated future due dates (`>= today`), and blocked updates unless `ext.status === 'pending'`. |
| Gateway Order Cross-Tenant IDOR | `server/routes/payments.ts` | 418 | `POST /api/payments/gateway/create-order` checked Razorpay configuration before authorization and did not verify the caller belonged to the invoice's contractor/company tenant. | High | Fixed | Enforced role gating (`contractor`, `company_manager`, `admin`) and invoice tenant ownership prior to gateway processing. |
| Webhook Signature Body Integrity & Overpayment | `server/app.ts`, `server/routes/payments.ts` | 15, 465 | Webhook HMAC verification hashed re-serialized JSON (`JSON.stringify(req.body)`) instead of raw HTTP body bytes and did not guard against duplicate `gateway_payment_id` captures or overpayments. | High | Fixed | Captured `req.rawBody` in `express.json({ verify })`, verified HMAC-SHA256 against the raw buffer, checked duplicate `gateway_payment_id` rows, and capped credited amounts to remaining invoice balance. |
| Concurrent UPI Claim Over-Credit & Constraint Handling | `server/routes/payments.ts` | 232, 311 | Multiple pending UPI claims on one invoice could pass pre-submission balance checks and then be approved sequentially to over-credit `invoices.paid_paise`, and concurrent duplicate UTR inserts threw unhandled 500 constraint errors. | High | Fixed | Added transactional balance and payment-status re-verification inside `BEGIN IMMEDIATE` in `POST /api/payments/:id/verify` (`409 EXCEEDS_REMAINING_BALANCE`) and caught `SQLITE_CONSTRAINT` on `upi-submit` to return `409 DUPLICATE_UTR`. |
| Dispute Terminal Lock & Payment Reference Check | `server/routes/payments.ts` | 720, 785 | Disputes could reference arbitrary `paymentId` values from unrelated invoices, and finalized disputes (`resolved_contractor`, `resolved_owner`, `closed`) could be mutated again to re-trigger balance updates. | High | Fixed | Verified any supplied `paymentId` belongs to the disputed `invoiceId`, allowed tenant-scoped `company_manager` dispute filing, and blocked updates on finalized disputes. |
| Booking & Agreement State Machine Bypass | `server/routes/bookings.ts` | 424, 802 | `reject`, `negotiate`, `complete_rental`, `handover`, and `return` lacked status preconditions; cancelling `agreement_pending` left agreements pending; and agreements could be amended after booking confirmation/invoicing. | High | Fixed | Enforced strict status guards across all lifecycle actions, expired open agreements when cancelling, validated positive negotiation totals, and blocked amendments after confirmation or invoice issuance. |
| Company Manager Multi-Tenant Parity | `server/routes/bookings.ts`, `server/routes/payments.ts`, `src/pages/dashboard/{Bookings,Agreements}Page.tsx` | 304, 670, 382 | `company_manager` lacked `company_id` tenant parity across booking cancellations, handovers, returns, rental agreements, and `GET /api/payments`, causing inconsistent behavior for peer managers in the same company. | Medium | Fixed | Aligned `company_id` tenant checks across `bookings.ts`, `payments.ts`, and dashboard booking/agreement UI controls without loosening cross-tenant isolation. |
| Vehicle Validation & Unauthenticated UPI Exposure | `server/routes/vehicles.ts` | 39, 256, 404, 432 | Public marketplace responses exposed `ownerUpiId` to unauthenticated visitors; `POST/PATCH /api/vehicles` accepted `javascript:` image URLs, negative secondary rates, invalid expiry dates, or non-positive primary rates; and `company_manager` lacked `DELETE` parity. | High | Fixed | Masked `ownerUpiId` and `ownerUpiDisplayName` via `optionalAuth`, restricted `imageUrl` to `/src/assets/` or `https://`, enforced finite positive capacity/primary rates, non-negative secondary rates, valid `YYYY-MM-DD` compliance dates, and aligned `DELETE` company permissions. |
| Production Demo Credential Exposure & Example Env Secret | `server/routes/auth.ts`, `server/security.ts`, `.env.example` | 24, 7, 14 | `/api/auth/demo-accounts` returned demo user records regardless of `NODE_ENV`, and `.env.example` contained a literal `JWT_SECRET` value instead of an empty template placeholder. | Medium | Fixed | Returned an empty account list in `production`, added a startup warning if `JWT_SECRET` is missing/short in production, cleared the literal `JWT_SECRET=` value in `.env.example`, and documented `SEED_DEMO_DATA=false`. |
| Missing Rate Limits, Unbounded Map & Non-Seeded Support FK | `server/routes/operations.ts`, `server/routes/bookings.ts`, `server/security.ts` | 220, 443, 539 | Rate limiter map had no expired-bucket eviction, project/maintenance date inputs lacked validation, public `/support-tickets` hardcoded `'usr_admin'` (causing FK 500 errors when `SEED_DEMO_DATA=false`), and UPI notifications linked to `/dashboard/payments`. | Medium | Fixed | Added expired bucket cleanup in `createRateLimiter`, validated project/maintenance dates and budgets, resolved admin dynamically on public support submissions (`503` if uninitialized), and fixed notification `linkPath`. |

### Safeguards Verified

| Area | File | How It's Protected |
|---|---|---|
| Password Storage | `server/security.ts` | Passwords are salted with 16 random bytes and hashed using Node `crypto.scryptSync` with constant-time `crypto.timingSafeEqual` verification. |
| SQL Injection Prevention | `server/routes/*.ts` | All SQLite statements use parameterized placeholders (`?`) without dynamic string interpolation of user-supplied values. |
| DOM XSS Protection | `src/**/*.tsx` | React automatic escaping is used throughout; zero `dangerouslySetInnerHTML`, `innerHTML`, or `eval()` sinks exist. |
| Token & Session Isolation | `src/lib/api.ts`, `server/security.ts` | Auth tokens are stored in memory rather than `localStorage`/`sessionStorage`, eliminating token theft via persisted client storage, and every protected API verifies JWT signatures + active account status. |
| Audit Logging | `server/security.ts`, `server/routes/operations.ts` | Financial approvals, booking status changes, disputes, extensions, and administrative overrides write append-only records to `audit_logs`. |
| Dependency Supply Chain | `package.json`, `bun.lock` | `bun audit` completed with 0 known vulnerabilities across 389 audited packages. |

---

## PoC Verification

### 1. Past Admin Override Permanently Exempting Future Overdue Invoices

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Owner Accountability Logic Bypass |
| Impact | Critical |
| Affected File | `server/services/accountability.ts:144-233` |
| Test Scenario | Contractor 1 has a historical `overridden` restriction referencing `inv_1`, then incurs a brand-new overdue invoice `inv_new_overdue` and attempts `POST /api/bookings` for Owner B's `veh_6`. |

#### How It Was Fixed
Removed the global `activeOverride` lookup that bypassed enforcement whenever any `overridden` record existed, and scoped auto-lifting to `triggered_by_invoice_id IS NOT NULL` so manual compliance holds remain active.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/bookings` calls `assertContractorEligibleForBooking(db, contractorId)` | Enters restriction check |
| 2 | `reconcileInvoiceAndRestrictions()` evaluates all overdue invoices excluding only `triggered_by_invoice_id = row.id AND status = 'overridden'` | `inv_new_overdue` qualifies |
| 3 | `qualifyingOverdue.length > 0` activates restriction and sets `contractor_profiles.is_restricted = 1` | Returns `403 PAYMENT_RESTRICTION_ACTIVE` |

#### Conclusion
**Fix Verified** - Verified in `tests/fleetbridge.test.ts` (11/11 passing) and live port 3000 (`403 PAYMENT_RESTRICTION_ACTIVE`).

---

### 2. Cross-Tenant Maintenance & Payment Extension Leaks / IDORs

#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Access Control & Cross-Tenant Data Exposure |
| Impact | High |
| Affected File | `server/routes/operations.ts:382`, `server/routes/payments.ts:418,562,669` |
| Test Scenario | Contractor calls `GET /api/maintenance`; Company Manager (`comp_bharatbuild`) calls `GET /api/payments/disputes`, `POST /api/payments/extensions`, and `POST /api/payments/gateway/create-order` targeting `inv_4` (Vertex Urban). |

#### How It Was Fixed
Added role enforcement (`requireRole`) to maintenance endpoints and strict tenant matching (`company_id` or counterparty ownership) across maintenance, disputes, extensions, and gateway checkout order creation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Contractor calls `GET /api/maintenance` | Blocked at `requireRole` with `403 FORBIDDEN_ROLE` |
| 2 | Company Manager calls `POST /api/payments/extensions` or `gateway/create-order` with `invoiceId: 'inv_4'` | `inv.company_id !== user.companyId` and `inv.contractor_id !== user.id` triggers `403` |
| 3 | Company Manager calls `GET /api/payments/disputes` | SQL `WHERE` scopes results strictly to `user.companyId` / user participation; `0` cross-tenant rows returned |

#### Conclusion
**Fix Verified** - Verified in `tests/fleetbridge.test.ts` and live port 3000 (`403` confirmed on contractor maintenance probe).

---

### 3. Booking & Agreement State Machine Bypass and Webhook Signature Hardening

#### Summary
| Field | Value |
|---|---|
| Issue Type | Business Workflow Integrity & Webhook Verification |
| Impact | High |
| Affected File | `server/app.ts:15`, `server/routes/bookings.ts:424,816`, `server/routes/payments.ts:479` |
| Test Scenario | Owner sends `complete_rental` on a `requested` booking, `negotiate` on an `agreement_pending` booking, `amend` after invoice issuance, or sends an invalid HMAC webhook signature. |

#### How It Was Fixed
Enforced strict status preconditions on all booking/agreement endpoints and preserved raw request bytes (`req.rawBody`) for `crypto.timingSafeEqual` HMAC-SHA256 verification.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Invalid state transitions reach guards in `server/routes/bookings.ts` | Rejected with HTTP `400` before DB write |
| 2 | Tampered webhook reaches `POST /api/payments/gateway/webhook` | Raw-body HMAC mismatch returns HTTP `401` |
| 3 | Replayed `event_id` or `gateway_payment_id` arrives | Ignored idempotently (`duplicate_ignored`) without double-crediting |

#### Conclusion
**Fix Verified** - Full Vitest suite (`13 passed`, covering over-credit prevention, tenant isolation, input bounds, state guards, and dynamic support routing) and live Chromium + API verification passed cleanly.
