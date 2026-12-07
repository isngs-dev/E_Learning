# ADR 0004: Authentication: Better Auth, email + password, database sessions

- Status: Accepted; implemented in Sprint 1 (see Implementation notes)
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Context

D-16 approved email + password. Security.md requires a maintained library, adaptive hashing, revocable sessions and CSRF protection.

## Decision

- Better Auth 1.7 with the Drizzle adapter. Sessions are stored in the database. Accounts are created by Admins only; there is no self-registration.
- Passwords are hashed with argon2id (`@node-rs/argon2`).
- Cookie: `__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Lax`.
- Sessions rotate on sign-in and are revoked on password reset, deactivation and role change.
- CSRF: the SPA and API share one origin. State-changing requests must be JSON and pass an `Origin` / `Sec-Fetch-Site: same-origin` check, in addition to SameSite cookies.
- Authentication endpoints are rate-limited with database-backed counters.

## Consequences

SSO can be added later through Better Auth plugins without changing the session model.

## Implementation notes (Sprint 1)

- **Better Auth runs behind our own routes.** Its HTTP router is not mounted. The platform's routes (`/api/v1/auth/*`, `/api/v1/me`) call `auth.api.signInEmail`, `getSession` and `signOut` on the server and forward the session cookie. This keeps one validation, error format (problem details), rate-limit and audit path for every endpoint, and exposes no unused Better Auth endpoints (its own sign-up, OAuth, email verification).
- **Invitation and reset links do not use Better Auth's `verifications` table.** The worker generates a 32-byte random token, stores only its SHA-256 hash in `password_tokens`, and emails the raw token. The raw token is never queued, logged or stored. Links put the token in the URL fragment (`/set-password#token=…`), which browsers never send to the server, and the page removes it from the address bar on load. Links are single-use; a new link invalidates older ones of the same kind. `verifications` exists only because Better Auth's schema check requires it, and stays empty.
- **Session tokens are stored as issued.** Better Auth keeps the session token in `sessions.token` and authenticates the cookie with an HMAC signature using `AUTH_SECRET`. A database read therefore exposes live session tokens. Mitigations: the runtime role is the only application role with access, sessions last at most 12 hours, and every session can be revoked by deleting its row. Hashing session tokens would need a Better Auth customisation and is listed as a hardening item before production.
- **Session lifetime (D-34).** Idle timeout 60 minutes (`expiresIn`), refreshed at most every 5 minutes of activity. The 12-hour absolute limit is checked on every request by the access-control hook, which deletes the session when exceeded. The cookie cache is disabled, so revocation (deactivation, password change or reset) takes effect on the next request.
- **Cookie name.** `__Host-el.session` when `PUBLIC_ORIGIN` is https (Secure, Path=/, no Domain); `el.session` on plain-HTTP local development.
- **Deny by default.** Every `/api` route must declare `config.access` (`public`, `authenticated`, `admin`, `learner`); a route without one stops the server at startup, and `/api/v1/admin/*` and `/api/v1/learner/*` must use `admin` and `learner`. One request hook enforces the declaration. 401 means not signed in; 403 means wrong role and writes an `authz.denied` audit row.
- **No account enumeration.** Unknown email, wrong password and invited-but-not-set-up accounts return the same 401 body; Better Auth hashes a dummy password for unknown emails so timing is similar. Forgot-password always answers 202. A deactivated account is only revealed (403) after the correct password.
- **Rate limits** (fixed window in `rate_limits`, shared by all instances): sign-in 30 per IP and 10 per email per 15 minutes; reset requests 10 per IP and 3 emails per address per hour; link checks 30 per IP per 15 minutes; password change 10 per user per 15 minutes; resend invitation 5 per target per hour.
- **First Admin.** `admin:create` CLI (once per environment; refuses when an Admin who is not deactivated exists). It sends a normal invitation; no password is ever set, printed or seeded.
- **Admin second factor (Sprint 9, D-35).** Better Auth's `twoFactor` plugin, TOTP only, through our own routes:
  - **Sign-in:** an Admin with an authenticator gets `{ twoFactorRequired: true }` and no session until `POST /api/v1/auth/two-factor` accepts a 6-digit code or a recovery code. Limits: 30 codes per IP per 15 minutes; 5 per password step; a 15-minute lock after 10 wrong codes in a row.
  - **Set-up:** optional by default (D-35 revised 2026-12-07): an Admin without one is offered set-up after sign-in, with "Not now", and can start it later from Account. With `ADMIN_MFA_REQUIRED=true`, such an Admin is refused on every `admin` route (`403 mfa-setup-required`) until set-up (`/api/v1/me/two-factor/setup` with the password, then `/confirm` with the first code).
  - **Storage and switches:** keys and the 10 recovery codes are encrypted with `AUTH_SECRET`. Devices are never trusted. `ADMIN_MFA_REQUIRED` (default false) makes set-up compulsory.
  - **Recovery:** the operator reset is `admin:reset-mfa`, audited.
  - **Known limits:** a code can be reused within its ~90 s window; rotating `AUTH_SECRET` invalidates every authenticator.
- **Learner sign-up and reset by emailed code (Sprint 11, D-16 revised, D-47).**
  - **Who:** learners create their own accounts; only Admins are invited (`POST /api/v1/admin/users` accepts `role: ADMIN` only). Invitation links above are unchanged.
  - **Sign-up:** `POST /api/v1/auth/sign-up/code` then `POST /api/v1/auth/sign-up` with name, email, code and password. The user row (LEARNER, ACTIVE, email verified) is created only after the code is accepted, then signed in. An address that already has an account gets an "account exists" email instead of a code; the API answers 202 either way.
  - **Reset:** `POST /api/v1/auth/password/forgot` emails a code (202 always; nothing is sent to unknown or deactivated addresses); `POST /api/v1/auth/password/reset` takes email, code and the new password on the same page and ends every session. Invited users who reset this way become ACTIVE.
  - **Codes (`email_codes`):** 6 digits from `crypto.randomInt`, generated by the worker so they are never queued, stored only as an argon2id hash. 15 minutes; only the newest per address and purpose works; 5 wrong tries end it (the failed try is committed even though the request fails). Purged after a day.
  - **Limits:** sign-up codes 10 per IP and 3 per address per hour; code checks 30 per IP and 10 per address per 15 minutes.
- **Open:** hashing session tokens at rest, role change (no role-change feature exists yet; when added it must revoke sessions).
