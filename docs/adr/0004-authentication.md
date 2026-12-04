# ADR 0004: Authentication: Better Auth, email + password, database sessions

- Status: Accepted (implementation in Sprint 1)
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
