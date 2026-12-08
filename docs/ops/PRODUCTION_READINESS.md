# Production readiness

Status on 2026-12-07. **Not ready to deploy.** Region and plans are decided (D-28, D-29: Render Frankfurt, Spaces fra1, Render Pro workspace). Staging can now be created; staging UAT, the data-residency check and production are still to come. This file records what is done locally, what waits for hosting, and the evidence. Procedures are in [RUNBOOKS.md](RUNBOOKS.md); the step-by-step set-up is in [DEPLOYMENT.md](DEPLOYMENT.md).

## 1. Checklist

| Item                                                                       | State                                           | Evidence or next action                                                                                                                                                                    |
| -------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Admin two-step sign-in (D-35)                                              | Done                                            | Integration and E2E tests. Optional since 2026-12-07, set up from Account (no longer offered at sign-in, 2026-12-08); `ADMIN_MFA_REQUIRED=true` makes it compulsory. Decide before go-live |
| Malware scanning of uploads (D-37)                                         | Done (local)                                    | Unit tests against a fake clamd; integration tests; real ClamAV rejects EICAR; full E2E with ClamAV on                                                                                     |
| Security review (Security.md §10)                                          | Done                                            | Section 4. No critical or high findings open                                                                                                                                               |
| Dependency and secret scanning                                             | Done                                            | `npm audit` (4 moderate, development tool only); gitleaks over the full history: no leaks                                                                                                  |
| Authorisation tests cover sensitive resources                              | Done                                            | Route inventory (section 4) plus integration tests per sprint                                                                                                                              |
| TLS, secure cookies, security headers                                      | Local only                                      | Headers and cookies tested (`app.test.ts`). TLS and `__Host-` cookies verified once a Render domain exists                                                                                 |
| Production debug mode off; error pages do not disclose internals           | Done                                            | API docs only outside production; 500 answers are generic; source maps off                                                                                                                 |
| Backup and restore tested                                                  | Done (local)                                    | Section 6                                                                                                                                                                                  |
| Migration plan and rehearsal                                               | Done (local)                                    | Section 6: Sprint 8 data upgraded to Sprint 9                                                                                                                                              |
| Rollback plan and rehearsal                                                | Done (local)                                    | Section 6: Sprint 8 image on the Sprint 9 database                                                                                                                                         |
| Runbooks: deploy, rollback, backup, incident, rotation, MFA reset, scanner | Done                                            | RUNBOOKS.md                                                                                                                                                                                |
| Load test at the provisional workload (D-22)                               | Done (local), target met with several processes | Section 5.1 (Sprint 10). Hosted measurement waits for staging                                                                                                                              |
| Monitoring and alerting                                                    | Planned                                         | Section 3. Configured when the Render services exist                                                                                                                                       |
| Hosting region and accounts (D-28), plans (D-29)                           | Decided 2026-12-07                              | Render Frankfurt, Spaces fra1, Render Pro workspace; starting plans in the register and `infra/render/render.draft.yaml`. Measure latency from Nigeria before creating services            |
| Staging environment, staging UAT                                           | **Waiting**                                     | Ready to create (DEPLOYMENT.md part A): needs the domain, SendGrid sender and Spaces bucket                                                                                                |
| ClamAV private service on Render                                           | **Waiting**                                     | Defined in `infra/render/render.draft.yaml` on `1c-2g` (2 GB); confirm memory on staging                                                                                                   |
| Data protection: processing terms, retention, privacy notice               | **Waiting**                                     | D-19 (AI); D-28 residency: hosting in Germany is a transfer out of Nigeria (NDPA 2023), to confirm with the data-protection contact before production; audit-log retention to decide       |
| Explicit deployment approval                                               | **Waiting**                                     | After everything above                                                                                                                                                                     |

## 2. Release and rollback plan

- **Release:** runbook 1. Migrations run before the new version starts and stop the deploy if they fail. Every migration is additive (expand), so the previous version keeps working on the new schema. Drops and renames wait for a later release (contract).
- **Rollback:** runbook 2. Redeploy the previous image and leave the database. Restoring a backup is a last resort and loses newer data.
- No claim of zero-downtime deploys: Render replaces instances, but this has not been measured for this app.

## 3. Monitoring and alerting plan

To configure when the Render services exist. Thresholds are starting points, to tune after a month of real traffic.

| Signal                                                                              | Source                                 | Alert when                                                        |
| ----------------------------------------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------- |
| Web service health (`/health/ready`, checks the database)                           | Render health check                    | Failing for 2 minutes (Render restarts the instance and notifies) |
| Worker and ClamAV running                                                           | Render service events                  | Crash or restart loop                                             |
| 5xx responses                                                                       | Logs (`"level":50`, `unhandled error`) | More than 5 in 5 minutes                                          |
| Response time                                                                       | Render metrics                         | p95 over 1 s for 10 minutes                                       |
| Failed sign-ins and codes (`auth.sign_in.failed`, `auth.sign_in.code_failed`)       | Audit trail / logs                     | More than 50 in 15 minutes, or 10 for one account                 |
| Authorisation denials (`authz.denied`)                                              | Audit trail / logs                     | More than 20 in 15 minutes                                        |
| Admin changes (`admin.*`, `user.*`, `auth.two_factor.reset`, `certificate.revoked`) | Audit trail                            | Weekly review; immediate notice for `auth.two_factor.reset`       |
| Queue backlog                                                                       | `pgboss.job` in state created/retry    | More than 100 jobs, or any job older than 30 minutes              |
| Upload scanning (`malware scanner unavailable`, `malware found in upload`)          | Worker logs                            | Any                                                               |
| AI budget                                                                           | Worker logs / System status            | 80 % of the monthly budget                                        |
| Database CPU, memory, storage, connections                                          | Render Postgres metrics                | Over 80 %                                                         |
| Daily backup present                                                                | Render Postgres                        | Missing                                                           |

Logs are structured JSON with a request id, and never contain passwords, cookies, tokens or two-step set-up secrets (unit test).

## 4. Security review (Sprint 9)

Reviewed against Security.md §§2–10 on 2026-12-05.

**Method:**

- An inventory of every route and its declared access level.
- Configuration and code review of authentication, cookies, headers, errors, logging, rate limits, input validation, uploads and secrets.
- `npm audit` and a gitleaks scan of the full history.
- The backup, restore and rollback rehearsals.

**Authorisation coverage.** Every `/api` route must declare its access level, and startup fails otherwise. Routes under `/api/v1/admin/` and `/api/v1/learner/` are forced to the matching role. The only other `/api` routes are these 14, each reviewed:

- **Public (10):** sign-in, two-factor, sign-out, sign-up code, sign-up, forgot password (emails a code), reset password with code, inspect link, set password (invitations), certificate verification. All are rate-limited except sign-out. Sign-up and reset added in Sprint 11 (D-47): codes are hashed with argon2id, single-use, 15 minutes, five tries; requests for a code always answer 202.
- **Signed in (4):** `/me`, change password, two-factor set-up and confirm. Set-up and confirm are for Admins only.

Learner ownership is enforced in queries and answers 404, covered by integration tests in Sprints 2–8.

| #   | Finding                                                                                                                                           | Severity | State                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Admin accounts signed in with a password only                                                                                                     | High     | **Fixed**: authenticator app required (S9.1)                                                                                                                                                                 |
| 2   | Uploads were not scanned for malware                                                                                                              | Medium   | **Fixed**: ClamAV before a file becomes available; fails closed (S9.2)                                                                                                                                       |
| 3   | A changed `AUTH_SECRET` made the Admin code step fail with a bare server error                                                                    | Low      | **Fixed**: clear message, audited; runbooks 3, 5 and 6 explain the reset                                                                                                                                     |
| 4   | Log redaction did not list the current password or two-step set-up fields (not logged today, but unprotected if they ever were)                   | Low      | **Fixed**: added, with a unit test                                                                                                                                                                           |
| 5   | An authenticator code can be reused within its validity window (about 90 s); the library does not record used codes                               | Low      | Accepted: needs the password too, and attempts are limited (5 per sign-in, 10 then a 15-minute lock). Upgrade: store the last used time step per Admin                                                       |
| 6   | Before an Admin sets up the authenticator, someone with their password could set it up instead                                                    | Low      | Accepted: set-up needs the password and is audited (`auth.two_factor.setup_started`). New Admins set it up at first sign-in; existing Admins are stopped at their next Admin screen once the release is live |
| 7   | Sessions opened before an Admin set up the authenticator stay valid until they expire (12 hours at most)                                          | Low      | Accepted                                                                                                                                                                                                     |
| 8   | Rolling back to a release before Sprint 9 turns off the second factor                                                                             | Low      | Accepted: documented in runbook 2                                                                                                                                                                            |
| 9   | `npm audit`: 4 moderate advisories in esbuild through drizzle-kit (development server, used only to generate migrations, never run in production) | Info     | Accepted: no fix without downgrading drizzle-kit                                                                                                                                                             |
| 10  | Alerting on suspicious sign-ins and repeated denials is planned but not live                                                                      | Info     | Waiting for hosting (section 3)                                                                                                                                                                              |

**Checked and found adequate:**

- **Passwords:** argon2id, never logged.
- **Cookies:** HttpOnly, SameSite=Lax, Secure with the `__Host-` prefix on https.
- **Sessions:** sliding 60 minutes, 12 hours at most, revoked on password change, password reset and deactivation.
- **Requests:** CSRF origin check, a 1 MB body limit, a 30 s timeout, Zod validation on every route.
- **Headers:** strict CSP with no inline scripts; HSTS; frame-ancestors none.
- **Uploads:** an allowlist, size and signature checks, generated storage keys, a private bucket, short-lived download links.
- **AI:** off by default, advisory, budget-capped.
- **Secrets:** from the environment only; configuration errors never echo values.
- **Audit trail:** append-only for the runtime role, preserved through backup and restore.

## 5. Load test (S9.3, D-22)

`node infra/scripts/load-test.mjs`.

**Setup:**

- 200 virtual users (190 Learners, 10 Admins) for 120 s against the production build.
- One API process with a pool of 10 database connections.
- Postgres 18 in Docker Desktop on the same Windows 11 machine as the load client.
- 20 published courses left by the E2E suite.
- Learners repeatedly open My courses, a course page, their results and their profile. Admins open the dashboard, course analytics and the users list.

These are local numbers with a database round trip of about 1.1 ms through Docker. They say nothing about Render capacity.

**Mean pause between requests 10 s** (about 18 requests per second):

| Request          | Count | Errors | p50 ms | p95 ms | p99 ms |
| ---------------- | ----: | -----: | -----: | -----: | -----: |
| Admin dashboard  |    45 |     0% |    333 |    702 |    724 |
| Course analytics |    40 |     0% |    101 |    147 |    159 |
| Course page      |   580 |     0% |    151 |    248 |    376 |
| Profile (`/me`)  |   497 |     0% |     21 |     56 |    120 |
| My courses       |   623 |     0% |    133 |    251 |    359 |
| My results       |   552 |     0% |     98 |    165 |    295 |
| Users list       |    39 |     0% |     29 |    122 |    141 |
| **All**          |  2376 | **0%** |    106 |    249 |    376 |

**Mean pause 3 s** (about 58 requests per second): overall p95 764 ms, 0 % errors. Course page p95 989 ms, dashboard 1017 ms.

**Mean pause 1 s** (about 71 requests per second, a stress pattern): overall p95 3059 ms, 0 % errors. Throughput stops rising at about 70 requests per second.

**Findings:**

- No errors at any pace.
- The p95 target of 500 ms is met at 10 s between requests, except for the Admin dashboard (p95 702 ms).
- It is not met when the 200 users together send more than about 20–30 requests per second.
- Under load, one API process saturates its CPU at about 70 requests per second.
- A single request spends about 55 ms waiting for 11–20 database queries (3–6 ms each over Docker's network) and about 20 ms of CPU, a third of it building queries.

**Options** at the end of Sprint 9: more API processes or instances, fewer queries, a staging measurement. The first two were done in Sprint 10.

### 5.1 Sprint 10 re-measurement (S10.4)

Run on 2026-12-05 with the same script, machine and setup, on freshly seeded E2E data (20 published courses). Each run withdraws its own load Learners at the end, so every run sees the same course sizes. The Sprint 9 build was re-run on the same data for a fair comparison.

**What changed (no figure changed: 522 recorded responses identical before and after):**

| Request                            |  SQL queries, Sprint 9 | Sprint 10 |
| ---------------------------------- | ---------------------: | --------: |
| Admin dashboard (21 courses)       |                    238 |        20 |
| My courses, learner on 23 courses  |                    293 |        15 |
| My courses, learner on 1 course    |                     16 |        16 |
| Course page, My results, analytics | unchanged (20, 11, 10) | unchanged |

- The course facts loader reads many courses at once, and sends id lists as one array parameter. Drizzle's `inArray` builds one parameter per id, which cost about 2 ms of CPU per query at 200 ids.
- `WEB_CONCURRENCY` runs several API processes per instance (default 1).

**Mean pause 3 s, one process** (about 58 requests per second):

| Request          | Sprint 9 build p95 ms | Sprint 10 p95 ms |
| ---------------- | --------------------: | ---------------: |
| Admin dashboard  |                  1240 |              460 |
| Course analytics |                   532 |              378 |
| Course page      |                   978 |              528 |
| Profile (`/me`)  |                   119 |               87 |
| My courses       |                   928 |              406 |
| My results       |                   554 |              354 |
| Users list       |                   181 |              126 |
| **All**          |               **751** |          **396** |

**All Sprint 10 runs** (0 % errors in every run):

| Processes | Mean pause | Requests/s | p50 ms | p95 ms | p99 ms | Slowest type, p95 ms |
| --------: | ---------: | ---------: | -----: | -----: | -----: | -------------------- |
|         1 |       10 s |       17.6 |    103 |    187 |    254 | Dashboard 221        |
|         1 |        3 s |       59.7 |    107 |    396 |    637 | Course page 528      |
|         1 |        1 s |       91.0 |   1157 |   2114 |   2511 | Course page 2464     |
|         4 |        3 s |       60.7 |     63 |    173 |    220 | Dashboard 212        |
|         4 |        1 s |      148.5 |    179 |    831 |   1299 | Course page 1108     |

**Findings:**

- One process: p95 under 500 ms for all requests together up to about 60 requests per second (Sprint 9: about 20–30). The course page is just over (528 ms) at that pace. One process now saturates at about 90 requests per second (Sprint 9: about 70).
- Four processes: every request type under 500 ms at about 60 requests per second. At the stress pace (about 150 requests per second) p95 is 831 ms; the database, the load client and the four processes then share the same 8-CPU machine.
- These are local numbers. How many processes a Render instance can run depends on its plan (D-29); measure on staging before choosing.

## 6. Backup, restore, migration and rollback rehearsal (S9.5)

Run on 2026-12-05 against copies of the isolated E2E database: 629 users, 611 enrolments, 18 attempts, 1043 audit events, 6 certificates. The developer database was not touched.

| Rehearsal | Steps                                                                                                                                                        | Result                                                                                                                                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backup    | `backup-db.sh` (custom format)                                                                                                                               | 488 KB archive in 1.8 s, readable                                                                                                                                                                                                            |
| Restore   | New empty database; `restore-db.sh`; `migrate.js` for grants; row counts; smoke check on the Sprint 9 build                                                  | Restored in 2.5 s. All 42 application tables have identical row counts; only pg-boss's own instance list differed. Audit log still append-only for the runtime role. Smoke check passed. A second restore into the same database was refused |
| Migration | Database rebuilt at the Sprint 8 schema with the same data; Sprint 8 image's migrations confirmed it current; Sprint 9 `migrate.js`; row counts; smoke check | Migration 0011 applied in under 3 s. Row counts unchanged; `two_factors` added empty; all 629 users have no second factor, so existing Admins are asked to set it up. Smoke check passed                                                     |
| Rollback  | `elearning:sprint8` image run against the Sprint 9 database                                                                                                  | Started and passed the smoke check without schema changes. It signs Admins in without the second factor (runbook 2)                                                                                                                          |

Smoke check:

1. `/health/ready` answers 200.
2. The Admin password step gives the expected answer.
3. A Learner signs in, sees their course in My courses and opens the course page.

It was run through the API, without a browser.

The rehearsal databases `elearning_rehearsal_restore`, `elearning_rehearsal_s8` and `elearning_rehearsal_upgrade` were left in the local Postgres container. They contain only E2E test data.
