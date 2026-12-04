# Sprint Status

## Current sprint
**Sprint 1: Application shell and identity** (branch `sprint-1/identity`)
Status: **IMPLEMENTED, committed and pushed to `main` at your request; awaiting CI and your review.** Every local quality gate passes (results below).

Sprint 0 is closed: committed and pushed as `0ff6f47`, and CI was green on GitHub (run 47283977695, 2026-12-04). D-23 (GitHub + GitHub Actions) is approved.

Plan, stories and acceptance criteria: `docs/sprints/SPRINT_1_PLAN.md`. Decisions: D-32 invitation email, D-33 password policy, D-34 60 min idle / 12 h absolute, all approved; D-35 Admin MFA deferred to before production.

## Stories
| Story | State | Evidence |
|---|---|---|
| S1.1 First Admin bootstrap | Done | `npm run admin:create -w @elearning/api -- --email … --name …` refuses when an Admin exists (advisory-locked) and sends a normal invitation. No seeded or default credentials. Used by the E2E setup on every run |
| S1.2 Sign in / sign out | Done | Same 401 body for unknown email, wrong password and not-yet-set-up accounts, with similar timing (measured: about 50–130 ms each once warm). Deactivated users refused. Sign-out deletes the session and expires the cookie. `__Host-el.session` cookie on https (integration test), `el.session` on local http. DB-backed rate limits |
| S1.3 Session lifetime | Done | 60 min idle and 12 h absolute, both tested. Sessions revoked on password change (other sessions), reset, and deactivation. No role-change feature exists yet; when one is added it must revoke sessions (noted in ADR 0004) |
| S1.4 Password recovery and set-password | Done | Forgot-password always answers 202 with the same page. Single-use hashed tokens: 1 h reset, 72 h invitation; a new link invalidates older ones. Token in the URL fragment, removed from the address bar on load. Live length guidance; server rejects common passwords and the email address. Emails sent by the pg-boss worker with retries; SendGrid click tracking disabled |
| S1.5 Server-side authorisation | Done | Deny by default: a route without `config.access` stops the server at startup; `/api/v1/admin/*` must be `admin`, `/api/v1/learner/*` must be `learner`. Role matrix test runs over every Admin route in the OpenAPI document (401 anonymous, 403 Learner, `authz.denied` audit row each). `assertOwnsResource` built and unit-tested (answers 404). CSRF origin check |
| S1.6 User administration | Done | Invite, list (search, role and status filters, sorting, pagination), deactivate (with confirmation), reactivate, resend invitation. Self-deactivation refused; concurrent mutual deactivation of the last two Admins leaves exactly one (tested). Case-insensitive duplicate email shown inline. Every action audited |
| S1.7 Account | Done | Profile view; change password needs the current password and signs out other sessions |
| S1.8 Application shells | Done | Admin shell: sidebar (Users, System status, Account), compact top bar with name and sign-out, collapses to a menu below 1024 px. Learner shell: top navigation with Account only. `/` redirects by role. Sign-in, Admin and Learner screens load as separate bundles. Loading, empty, error, success and disabled states on every screen. If an API call finds the session gone, the user is sent to sign-in with a "session has ended" notice |

## Tests and results (run 2026-12-04, local, Windows 11, from a clean build)
| Command | Result |
|---|---|
| `npm run format:check` | PASS |
| `npm run typecheck` | PASS (contracts, API, web) |
| `npm run lint` | PASS (0 warnings) |
| `npm run check:contrast` | PASS: 35/35 token pairs meet WCAG 2.2 AA (9 pairs added for this sprint) |
| `npm test` (unit) | PASS: 50/50 (password policy, hashing, tokens, route access rules, ownership, config) |
| `npm run test:integration` (real Postgres 18.7) | PASS: 32/32, of which 26 are new identity tests (see below) |
| `npm run build` | PASS |
| `npm run test:e2e` (production build + worker + Mailpit, 3 viewports) | PASS: 59 passed, 2 skipped by design (keyboard journeys on the mobile viewport) |
| `npm audit --audit-level=high` | PASS: 0 high/critical; the same 4 moderate findings in drizzle-kit's dev-only esbuild as in Sprint 0 |
| gitleaks (directory scan) | Findings only in git-ignored local files: `.env`, generated E2E credentials, Playwright traces. Committed source is clean |
| Docker image | Builds (575 MB, up from 423 MB because of the auth and mail libraries). argon2 native binary loads and verifies in the Linux image. The `create-admin` CLI is included |

Integration tests cover: sign-in success, identical failures, deactivated refusal, sign-out revocation, the per-email rate limit, the `__Host-` cookie on https, idle expiry, the 12 h limit, revocation on deactivation, invitation single use, expired links, links kept usable after a policy failure, revocation on reset, forgot-password answers and queueing, the reset email limit, the email job (fresh token, older link invalidated, only the hash stored, ineligible users skipped), change password, the Admin role matrix, the cross-site request block, invite and duplicate, list filters and LIKE escaping, the self-deactivation block, the concurrent last-Admin race, reactivation states, resend rules, and that the runtime role cannot UPDATE, DELETE or TRUNCATE the audit table.

E2E covers: the first-Admin bootstrap through the real CLI, invitation email (read from Mailpit) → set password (with a common password rejected first) → Learner sign-in → Learner shell only → Admin screens redirect and Admin API returns 403 → sign-out. Also: forgot-password end to end, deactivation signing an active user out, duplicate email, invalid link, keyboard-only sign-in, return to the requested page after sign-in, and axe at 3 viewports on sign-in, set-password, Users (and its dialogs), both Account pages and System status.

## Bugs found and fixed during the sprint
- 202 responses sent the literal body `null`; they now send no body (caught by an integration test).
- Better Auth 1.7 refuses to run unless its full core schema exists; migration `0002` adds the unused columns and the `verifications` table.
- Production refused plain SMTP and plain HTTP even on loopback, which blocked local E2E. Both now allow loopback only; any real host still needs https and TLS.
- Mobile Users page scrolled sideways: a visually hidden header label escaped the table's scroll area, and the grid cell grew to the table's width.
- A password-policy error was shown twice (banner and field); it is now shown only at the field.

## Security, accessibility and performance notes
- Passwords: argon2id (19 MiB, t=2, p=1). Invitation and reset tokens: 32 random bytes, only SHA-256 stored, never queued or logged.
- **Session tokens are stored as issued** (Better Auth design; the cookie is HMAC-signed). This is recorded in ADR 0004 as a hardening item to consider before production.
- Audit rows never contain passwords, tokens or clear-text attempted emails (failed sign-ins store an email hash).
- Accessibility: every page sets a unique document title; forms use labelled fields, inline errors, and focus moves to the first invalid field; dialogs trap focus and restore it; destructive actions use an alert dialog; status uses text plus icon. axe excludes only React Aria's off-screen announcer, whose entries can briefly point at removed error text (comment in `e2e/fixtures.ts`).
- Bundles: the entry chunk is about 155 kB gzipped (Sprint 0: about 150 kB). The Users screen adds 53 kB gzipped, loaded only by Admins. Vite warns that the entry chunk is just over 500 kB unminified; not acted on.

## Files changed
- API: `src/db/schema/{identity,types}.ts`, migrations `0001_identity`, `0002_better_auth_core_schema`; `src/modules/identity/*` (auth, access control, routes, password service, policy, hashing, tokens, emails, jobs), `src/modules/users/*`, `src/modules/audit/record.ts`; `src/plugins/csrf.ts`; `src/lib/{mailer,rate-limit,errors}.ts`; `src/jobs/{queue,queues}.ts`; `src/cli/create-admin.ts`; `src/{app,server,worker}.ts`; `src/config/env.ts` (API and worker configs split); `src/db/{client,migrate}.ts` (transactions, queue creation, append-only grants); tests.
- Contracts: `auth.ts`, `users.ts`.
- Web: `src/app/*` (public layout, Admin and Learner shells, route guard, lazy router), `src/features/{auth,users,account}/*`, design-system components `TextField`, `Select`, `Dialog`, `Banner`, `ActionMenu`, `Pagination`, `cx`, Button variants (tertiary, danger), `useDocumentTitle`; `src/lib/api-client.ts`; `src/main.tsx` (session-expiry handling); E2E `setup.ts`, `support.ts`, `auth.spec.ts`, `users.spec.ts`, updated `system-status.spec.ts` and `fixtures.ts`; `playwright.config.ts` (worker server, setup project).
- Infra: Mailpit in `compose.dev.yml` and CI; Render draft env vars (`PUBLIC_ORIGIN`, `AUTH_SECRET`, SendGrid SMTP); `dev.mjs` also runs the worker; `.claude/launch.json` for the preview; `.env.example`; contrast pairs.
- Docs: ADR 0004 implementation notes, `DATA_MODEL.md` identity tables, `DECISION_REGISTER.md` (D-23, D-32 to D-35), `TRACEABILITY.md`, `README.md` (first Admin, Mailpit), `docs/sprints/SPRINT_1_PLAN.md`.

## Deviations from the plan
- The plan named `verifications` for link tokens. Tokens live in `password_tokens` (hash only); `verifications` exists only for Better Auth's schema check.
- `platform_settings` is not created yet (YAGNI until the first configurable policy needs it).
- Status `INVITED` was added to users, so the Users list can tell pending invitations from active accounts.
- E2E runs with `NODE_ENV=production` on loopback http; production config allows plain http and plain SMTP only for loopback addresses.

## Risks and decisions required
- **SendGrid sender-domain DNS (SPF, DKIM, DMARC)** is needed before staging can send email. Not needed locally.
- **D-28** (Render and Spaces region, permanent) is still needed before any hosted resource is created.
- **D-35** Admin MFA: decide before production.
- **D-01** Functional Scope of Work document still not supplied.
- Hardening backlog (before production): hash session tokens at rest; decide whether to show Admins a user's audit history (no UI yet).

## Next permitted step
Confirm CI is green on `main` for the Sprint 1 commit, then review Sprint 1. Sprint 2 (courses, curriculum and content) does not start until Sprint 1 is approved and CI is green.
