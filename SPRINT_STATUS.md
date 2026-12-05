# Sprint Status

## Current sprint

**Sprint 9: Hardening and production readiness** (branch `sprint-9/hardening`). Status: **IMPLEMENTED, awaiting review.** Not yet committed or pushed; CI has not run on this sprint.

- **Plan, stories and acceptance criteria:** `docs/sprints/SPRINT_9_PLAN.md`.
- **Evidence:** `docs/ops/PRODUCTION_READINESS.md`.
- **Procedures:** `docs/ops/RUNBOOKS.md`.

Decisions answered 2026-12-05:

- **D-28:** hosting is not ready, so prepare locally. Staging, UAT and production wait.
- **D-35:** an authenticator app is required for Admins.
- **D-37:** ClamAV scans uploads.
- **D-22:** provisional target of 200 concurrent users, p95 under 500 ms.

**The platform is not ready for production.** It still needs the hosting decisions (D-28, D-29), staging and staging UAT, the Render services, and your explicit approval to deploy.

## Exit criteria

| Criterion                                                    | State                                                                                                                                                                                              |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin accounts protected by a second factor                  | Done: integration and E2E tests; production refuses to turn it off                                                                                                                                 |
| Uploads scanned before they become available, failing closed | Done locally: unit, integration, real ClamAV with EICAR, full E2E with ClamAV on                                                                                                                  |
| Load measured at the provisional workload                    | Done locally. **Target only partly met:** p95 249 ms at about 18 requests/s, but p95 764 ms at about 58 requests/s, and one process saturates at about 70 requests/s. Admin dashboard p95 702 ms even at the light pace |
| Security review with critical and high findings fixed        | Done: 1 high and 1 medium fixed (Admin MFA, scanning), 2 low fixed, 4 low accepted (documented)                                                                                                     |
| Backup, restore, migration and rollback rehearsed            | Done locally on copies of the E2E database                                                                                                                                                          |
| Runbooks, monitoring plan, readiness checklist               | Done; monitoring is configured when Render services exist                                                                                                                                          |

## Previous sprints

- **Sprint 8: Dashboards, reporting and certificates.** CLOSED. Commit `38e165b` on `main`, CI green (run 47505345308, 2026-12-05).
- **Sprint 7: AI-assisted analysis.** CLOSED. Commit `df87989` on `main`, CI green (run 47498263568).
- **Sprint 6: Progress, scoring and benchmarks.** CLOSED. Commit `4065e0b`, CI green (run 47492862500).
- **Sprint 5: Learner assessment experience.** CLOSED. Commit `a945b65`, CI green (run 47482602867).
- **Sprint 4: Assessment authoring and configuration.** CLOSED. Commit `b38c311`, CI green.
- **Sprint 3: Learner management and enrolment.** CLOSED. Commit `d06a232`, CI green.
- **Sprint 2: Course, curriculum and content.** CLOSED. Commit `ebb34c9`, CI green.
- **Sprint 1: Application shell and identity.** CLOSED. Commit `56178be`, CI green.

## Stories

| Story                       | State                                  | Evidence                                                                                                                                                                                                                                                                                         |
| --------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S9.1 Admin two-step sign-in | Done (QR code pending, see risks)      | Better Auth two-factor plugin through our own routes. Admins without it see only the set-up screen, and the API refuses Admin routes. Set-up: password, key, 10 recovery codes, first code. Sign-in code step accepts a code or a recovery code. Limits and lock. `admin:reset-mfa` CLI. Every step audited |
| S9.2 Malware scanning       | Done locally                           | `lib/malware-scan.ts` (clamd INSTREAM) in upload verification: infected means rejected and deleted; no verdict means retry and stay quarantined. Production worker refuses `MALWARE_SCAN=off`. Optional ClamAV service in the dev compose file; Render private service drafted                       |
| S9.3 Load test              | Done locally; target partly met        | `infra/scripts/load-test.mjs`; results and analysis in PRODUCTION_READINESS.md §5                                                                                                                                                                                                                 |
| S9.4 Security review        | Done                                   | PRODUCTION_READINESS.md §4: route inventory, findings and fixes                                                                                                                                                                                                                                   |
| S9.5 Backup and rollback    | Done locally                           | `backup-db.sh`, `restore-db.sh`, `db-row-counts.sql`; rehearsal results in PRODUCTION_READINESS.md §6                                                                                                                                                                                             |
| S9.6 Runbooks and checklist | Done                                   | RUNBOOKS.md (9 runbooks); monitoring plan and checklist in PRODUCTION_READINESS.md                                                                                                                                                                                                                |

## Tests and results (run 2026-12-05, local, Windows 11)

| Command                                              | Result                                                                                                                                                         |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run format:check`                               | PASS                                                                                                                                                           |
| `npm run typecheck`                                  | PASS (contracts, API, web)                                                                                                                                     |
| `npm run lint`                                       | PASS (0 warnings)                                                                                                                                              |
| `npm run check:contrast`                             | PASS                                                                                                                                                           |
| `npm test` (unit)                                    | PASS: 141/141 (10 new: scanner protocol ×6, MFA and scanning configuration, MFA rule, log redaction)                                                          |
| `npm run test:integration` (Postgres 18 + SeaweedFS) | PASS: 99/99 (9 new: 7 Admin two-step sign-in, 2 scanning)                                                                                                      |
| `npm run build`                                      | PASS                                                                                                                                                           |
| `npm run test:e2e` (3 viewports, ClamAV on)          | PASS: 98 passed, 5 skipped (viewport-specific skips, as before)                                                                                                                                                        |
| Manual ClamAV check (real `clamav/clamav:1.5`)       | EICAR found (`Eicar-Test-Signature`); a clean file and 30 MiB of data passed; unreachable scanner fails with "malware scanner unavailable"                     |
| Load test (200 users, 120 s)                         | 0 % errors at every pace. p95 249 ms (10 s think time), 764 ms (3 s), 3059 ms (1 s)                                                                            |
| Backup, restore, migration, rollback rehearsal       | PASS (PRODUCTION_READINESS.md §6)                                                                                                                              |
| `npm audit --audit-level=high --omit=dev`            | PASS: 0 high or critical; the same 4 moderate findings (esbuild through drizzle-kit)                                                                          |
| gitleaks (full history)                              | PASS: no leaks                                                                                                                                                 |
| Docker image                                         | PASS: `elearning:sprint9` built, 658 MB (same as Sprint 8)                                                                                                                                                        |
| `npm run db:migrate` (your dev database)             | Applied `0011` (new table `two_factors`, new column `users.two_factor_enabled` default false); no data changed                                                 |

## Security, accessibility and performance notes

- **Security:**
  - Findings, fixes and accepted risks are in PRODUCTION_READINESS.md §4.
  - The second factor is enforced on the server for every Admin route. The web screen only explains it.
  - Authenticator keys and recovery codes are encrypted at rest with `AUTH_SECRET`, so rotating it means resetting every Admin's factor (runbook 5).
  - Scanning fails closed.
  - Logs never contain set-up secrets (unit test).
- **Accessibility:** axe passes on the code step and the set-up screen. The keyboard-only sign-in test types the code, and focus moves to the code field. The set-up key is a labelled `<code>` grouped in fours. Recovery codes are a labelled list with a copy button and a polite status message.
- **Performance:** see the load-test analysis. The main costs are the number of queries behind My courses, the course page and the dashboard, and one API process per instance.

## Files changed

- **Contracts:** `auth.ts`: sign-in response union, two-step request and response schemas, `mfaSetupRequired` on the current user.
- **API:**
  - Schema `db/schema/identity.ts`; migration `drizzle/0011_admin_mfa.sql`.
  - Identity: `identity/auth.ts` (plugin), `access.ts` (set-up gate), `routes.ts` (sign-in step, code, set-up, confirm), `mfa-reset.ts` (new), `jobs.ts` (purge); `cli/reset-mfa.ts` (new) and `package.json` scripts.
  - Uploads: `lib/malware-scan.ts` (new), `courses/uploads.ts`, `worker.ts`.
  - Configuration and logging: `config/env.ts`, `lib/logger.ts`, `app.ts`.
  - Tests: `malware-scan.test.ts`, `logger.test.ts`, `test/totp.ts` (new); identity, courses and configuration tests; MFA turned off in other integration suites.
- **Web:** `features/account/TwoFactorSetup.tsx` (new); `SignInPage.tsx` (code step); `AdminShell.tsx` and `Shell.tsx` (set-up gate); styles; E2E `setup.ts`, `support.ts` (TOTP helper, enrolment), `auth.spec.ts`.
- **Infra and scripts:** `infra/docker/compose.dev.yml` (optional ClamAV); `infra/render/render.draft.yaml` (ClamAV private service, MFA and scanning settings); `infra/scripts/load-test.mjs`, `backup-db.sh`, `restore-db.sh`, `db-row-counts.sql` (new); `.env.example`.
- **Docs:** `docs/ops/RUNBOOKS.md`, `docs/ops/PRODUCTION_READINESS.md`, `SPRINT_9_PLAN.md` (new); `DECISION_REGISTER.md` (D-22, D-28, D-35, D-37); `TRACEABILITY.md` (R-AUTH-03 added; R-CNT-01, R-NFR-02, R-NFR-03); `DATA_MODEL.md`; ADRs 0004 and 0005.

## Deviations from the plan

- **No QR code on the set-up screen.** It shows the key to type in, and a link that opens the authenticator on the same device. A QR code needs a new dependency (`qrcode`), which needs your go-ahead to download.
- **Load test** uses a Node script instead of k6, so nothing new is downloaded (as planned). The p95 target is not met at the stress pace.
- **Migration rehearsal** used a Sprint 8 state rebuilt from the E2E copy (0011 reversed by hand), not a backup taken under Sprint 8. Your dev database was not copied.
- **E2E runs without ClamAV by default.** The production configuration check allows `off` only on a loopback address, as with plain http. With `MALWARE_SCAN=clamav` set, E2E scans for real (done for this sprint's runs).

## Risks and decisions required

- **D-22 workload:**
  - The target holds only at a light pace. Decide the expected usage pattern.
  - Then choose: more API processes or instances, query reduction on the learner pages and the dashboard, or both.
  - Then measure on staging.
- **QR code** for authenticator set-up: approve adding `qrcode` (about 50 KB, MIT licence), or keep key entry.
- **D-28 region and accounts, D-29 plans**: needed for staging, staging UAT, Render services (including ClamAV memory) and production.
- **Existing Admins** must set up an authenticator once this release is live. On your dev database, your own Admin account will ask for it at the next sign-in unless `ADMIN_MFA_REQUIRED=false` is in `.env`.
- **Rehearsal databases** `elearning_rehearsal_restore`, `elearning_rehearsal_s8` and `elearning_rehearsal_upgrade` remain in the local Postgres container (E2E test data only). They can be dropped with your say-so.
- Still open from before:
  - D-46 (completion means a certificate, proposed).
  - D-24 branding.
  - D-19 AI provider terms.
  - D-30 encryption at rest.
  - D-01 scope document.
  - The leftover worktree `.claude/worktrees/friendly-kalam-7519f3`, which holds copies of local secrets.

## Next permitted step

The user reviews Sprint 9 and asks for a commit and push; CI must then pass on GitHub. Staging and production remain blocked on D-28 and D-29, staging UAT and explicit deployment approval.
