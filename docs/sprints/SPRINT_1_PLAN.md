# Sprint 1 — Application shell and identity (Plan)

Status: **IMPLEMENTED, awaiting review** (decisions in §6 answered 2026-12-04: Q1–Q3 as recommended → D-32, D-33, D-34; Q4 deferred → D-35). Results and deviations: `SPRINT_STATUS.md`.

## 1. Goal

Users can securely sign in, stay signed in for a bounded session, sign out and recover their password. Every protected API operation is authorised on the server by role. Admins can invite, list, deactivate and reactivate users. Admin and Learner each get their own responsive shell, containing only destinations that actually work.

## 2. Dependencies

| Dependency                                  | State                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| Sprint 0 foundation, CI green on GitHub     | Met (run 47283977695, 2026-12-04)                                      |
| D-16 email + password                       | Approved                                                               |
| D-17 SendGrid (SMTP)                        | Approved. Mailpit locally; SendGrid only needed for staging            |
| SendGrid sender-domain DNS (SPF/DKIM/DMARC) | **Needed before Sprint 1 exit for staging**, not for local development |
| Decisions in §6                             | Answered (D-32 to D-34 approved, D-35 deferred)                        |

## 3. Stories and acceptance criteria

### S1.1 First Admin bootstrap

- A one-time CLI command (`npm run admin:create -w @elearning/api -- --email … --name …`) creates the first Admin and sends them a set-password link. It refuses to run if an active Admin already exists. No seeded or default credentials exist in any environment.

### S1.2 Sign in / sign out

- Sign-in with email + password; an unknown email or a wrong password returns the same generic error and takes similar time (no account enumeration).
- Deactivated users cannot sign in, and their existing sessions are revoked immediately.
- Sign-out revokes the session server-side and clears the cookie.
- Session cookie: `__Host-` prefix, `HttpOnly`, `Secure` (except plain-HTTP localhost), `SameSite=Lax`. The session token is rotated at sign-in.
- Rate limiting on sign-in and password-reset endpoints, using database-backed counters that are shared across instances.

### S1.3 Session lifetime

- Idle timeout and absolute lifetime as decided in §6 (Q3), enforced on the server.
- Every session is revoked on password change or reset, deactivation and role change.

### S1.4 Password recovery and set-password

- "Forgot password" always shows the same confirmation, whether or not the account exists.
- The reset link is single-use and short-lived (1 hour); invitation links expire after 72 hours. Tokens are stored hashed.
- Password policy as decided in §6 (Q2), validated on the server, with live inline guidance in the form.
- Emails are sent by the worker (pg-boss) with retries. Click tracking is disabled.

### S1.5 Server-side authorisation (RBAC)

- Deny by default: every route under `/api/v1/admin/*` requires `ADMIN`, every route under `/api/v1/learner/*` requires `LEARNER`, and `/api/v1/me` requires any active session.
- Ownership helpers (`assertOwnsResource`) are built and unit-tested now, ready for learner resources in later sprints.
- Access denials return 401/403 problem details, and are audit-logged and rate-observable.
- An automated route-inventory test fails if any `/api/v1` route lacks a guard.

### S1.6 User administration foundation (Admin)

- Admin can **invite** a user (name, email, role `ADMIN` or `LEARNER`), **list** users with search, role/status filters and pagination, **deactivate**, **reactivate**, and **resend** an invitation.
- An Admin cannot deactivate themselves or the last active Admin.
- Duplicate emails (case-insensitive) are rejected with a clear message.
- Every action writes an `audit_events` row.
- Learner profile details, batches and enrolment remain in Sprint 3.

### S1.7 Account (all users)

- View own profile; change password (requires the current password; other sessions are revoked).

### S1.8 Application shells

- **Admin shell**: sidebar with _Users_, _System status_ and _Account_, plus a compact top bar showing the user's name and a sign-out control. It collapses to a menu on mobile.
- **Learner shell**: top navigation with _Account_. _My learning_ is added in Sprint 2/3, when it is real; no placeholder links.
- `/` redirects to sign-in, or to the role's home after sign-in. The Sprint 0 status page moves into the Admin shell.
- Route guards in the web app are for convenience only; the server enforces everything.
- Every screen has loading, empty, error, success and disabled states, is keyboard operable, and passes axe at three viewports.
- Route-level code splitting: the Admin and Learner bundles load separately.

## 4. Data model (first migration of the sprint)

`users` (with `role`, `status`, `last_sign_in_at`), `sessions`, `accounts`, `verifications`, `rate_limits`, `audit_events` — following `docs/DATA_MODEL.md`. `audit_events` is insert-only for the runtime role.

## 5. Test plan

- **Unit**: password policy, RBAC policy helpers, ownership helper, last-admin rule, audit payload sanitising.
- **Integration (real Postgres)**:
  - sign-in success and failure, with identical failure responses
  - deactivated-user denial and session revocation
  - sign-out revocation
  - reset token single use and expiry
  - rate-limit trigger
  - role-matrix test: every admin route returns 403 for a Learner and 401 anonymously
  - route-inventory guard test
  - duplicate-invite handling
  - audit rows written
  - audit table cannot be updated or deleted by the runtime role
- **E2E (Playwright + axe, 3 viewports)**:
  - Admin bootstrap → set password → sign in → invite Learner → Learner sets password from the email (read from Mailpit) → Learner signs in and sees only the Learner shell
  - Learner calling Admin API URLs directly is refused
  - forgot-password flow
  - deactivation signs the user out
  - keyboard-only sign-in
- **Quality gate**: format, typecheck, lint, contrast, unit, integration, build, E2E, audit, CI green.

## 6. Decisions needed before implementation

| #   | Question                                   | Recommendation                                                                                                             |
| --- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Q1  | How do new users get their first password? | Invitation email with a set-password link (Admins never know user passwords)                                               |
| Q2  | Password policy                            | Minimum 12, maximum 128 characters; no composition rules; block common passwords using a bundled list (no external lookup) |
| Q3  | Session lifetime                           | Sign out after 60 minutes idle; absolute maximum 12 hours                                                                  |
| Q4  | Multi-factor authentication for Admins     | Record as a hardening decision now; implement before production if approved (Admins can see all learner data)              |

## 7. Files likely to change

- `apps/api/src/modules/identity/*`, `modules/users/*`, `modules/audit/*`, `plugins/auth.ts`, `db/schema/*`, `jobs/email.ts`, `apps/api/drizzle/0001_*.sql`
- `apps/web/src/app/*` (shells, route guards), `features/auth/*`, `features/users/*`, `features/account/*`, new design-system components (TextField, Dialog, Table, Pagination, Banner, Menu)
- `infra/docker/compose.dev.yml` (Mailpit), `.env.example`, CI workflow (Mailpit service)
- `packages/contracts/src/{auth,users}.ts`
