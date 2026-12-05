# Sprint Status

## Current sprint

**Sprint 8: Dashboards, reporting and certificates** (branch `sprint-8/dashboards-certificates`). Status: **IMPLEMENTED, awaiting review.** Local exit gates below. Not yet committed or pushed; CI has not run on this sprint.

Plan, stories and acceptance criteria: `docs/sprints/SPRINT_8_PLAN.md`. Decisions approved 2026-12-05:

- D-07: the system issues a certificate automatically when every required resource is marked complete and the latest graded course post-assessment passed and was shown to the learner. An Admin may revoke one with a reason.
- D-11: reports stay on-screen only (ADR 0010).
- D-25: public verification shows reference, learner name, course title, issue date and status only.
- Template: one neutral built-in design until branding (D-24) is supplied.

Proposed, needs your confirmation: **D-46**, course completion on dashboards means a valid certificate. The enrolment status is not changed, because a completed enrolment would close the learner's remaining assessments.

## Exit criteria

| Criterion | State |
| --- | --- |
| Dashboard metrics reconcile with source records | Done: integration test compares every total with SQL counts and every course row with the course analytics page |
| Certificates are issued only when configured criteria are met | Done: unit tests for every eligibility branch; integration tests for fail, held result, missing post-assessment, release, undo and redo; a database trigger blocks edits and deletes |
| Learners cannot access another learner's report or certificate | Done: integration tests (other learner 404, signed-out 401, wrong role 403, results only through own enrolment) |

## Previous sprints

- **Sprint 7: AI-assisted analysis.** CLOSED. Commit `df87989` on `main`, CI green (run 47498263568, 2026-12-05).
- **Sprint 6: Progress, scoring and benchmarks.** CLOSED. Commit `4065e0b` on `main`, CI green (run 47492862500, 2026-12-05).
- **Sprint 5: Learner assessment experience.** CLOSED. Commit `a945b65`, CI green (run 47482602867).
- **Sprint 4: Assessment authoring and configuration.** CLOSED. Commit `b38c311`, CI green.
- **Sprint 3: Learner management and enrolment.** CLOSED. Commit `d06a232`, CI green.
- **Sprint 2: Course, curriculum and content.** CLOSED. Commit `ebb34c9`, CI green.
- **Sprint 1: Application shell and identity.** CLOSED. Commit `56178be`, CI green.

## Stories

| Story | State | Evidence |
| --- | --- | --- |
| S8.1 Admin dashboard | Done | `/admin/dashboard` (now the Admin home): totals for learners, courses, enrolments, certificates and grading; one row per published or deactivated course built from the course analytics summary, linking to course, batch and individual figures |
| S8.2 Learner dashboard | Done | My courses shows progress, assessments open now and the certificate. The course page adds "Your results" (before/after and objective strengths) from released results only, and the certificate panel |
| S8.3 Certificate issuance | Done | Checked after resource completion, full grading and result release, in the same transaction; once per enrolment; random reference; name and title kept as at issue; audited |
| S8.4 Certificate access | Done | Learner downloads their own PDF; Admin sees, downloads and revokes (reason, audited, final); public `/verify` page with five fields, 30 checks a minute per address |
| S8.5 Reports | Done (not built by decision) | D-11: on-screen only |

## Tests and results (run 2026-12-05, local, Windows 11)

| Command | Result |
| --- | --- |
| `npm run format:check` | PASS |
| `npm run typecheck` | PASS (contracts, API, web) |
| `npm run lint` | PASS (0 warnings) |
| `npm run check:contrast` | PASS |
| `npm test` (unit) | PASS: 131/131 (11 new) |
| `npm run test:integration` (Postgres 18 + SeaweedFS) | PASS: 90/90 (4 new) |
| `npm run build` | PASS |
| `npm run test:e2e` (3 viewports) | PASS: 95 passed, 5 skipped by design. Earlier full runs found two Admin-home assertions still expecting Courses, and a dashboard that loaded too slowly once the test database held many courses (fixed, below); one Sprint 4 tablet test hit a teardown timeout once and passed on rerun |
| `npm audit --audit-level=high --omit=dev` | PASS: 0 high or critical; the same 4 moderate findings |
| gitleaks (all 53 changed files) | PASS: no findings |
| Docker image | Builds: 658 MB (Sprint 7: 640 MB; PDFKit and the font files). A certificate renders inside the image |
| `npm run db:migrate` (your dev database) | Applied `0010` (one new table, `certificates`, and its guard trigger); no data changed |

**Unit tests cover:** each eligibility rule (all met, no required resources, a resource missing, no post-assessment, not graded, failed, held, withdrawn); reference format, randomness and alphabet; normalising a typed reference and rejecting injection text; font-run splitting; a one-page A4 landscape PDF for names in Latin, Polish, Greek, Cyrillic and Vietnamese scripts.

**Integration tests cover:** progress and open assessments on My courses; no certificate after passing until the last required resource is done; issued once, kept when a resource is undone and redone; PDF download headers and bytes; other learner 404, signed out 401, Admin on learner route 403, learner on Admin routes 403; public check returns exactly the five fields, 404 for unknown or malformed references; revoke (reason required, final, audited), revoked PDF refused to the learner and shown as revoked publicly; database refuses edits and deletes. Held post result: no certificate and hidden from the learner's figures until released, then issued; failed learner gets none; course without a post-assessment issues none; outsider 404 on results. Rate limit returns 429. Dashboard: totals against SQL, course rows against the course analytics page, draft course excluded, withdrawn and deactivated counted correctly, 401 and 403.

**E2E covers (desktop, tablet, phone):** My courses card before and after; the learner passes, marks the last material with the keyboard, sees the certificate, downloads `certificate-EL-….pdf`; "Your results" shows the objective as a strength; a signed-out visitor checks the reference (valid, no email shown), then an unknown one; the Admin lands on the dashboard, sees the course row, opens the learner and revokes with a reason; the public check and the learner card then show revoked. axe and horizontal-scroll checks on each new screen. The Admin sign-in landing test now expects the dashboard.

## Security, accessibility and performance notes

- **Access:** learner certificate download is scoped by a join on the learner's own enrolment (404 otherwise); Admin routes stay behind the URL-prefix rule; the public route is the only new unauthenticated endpoint and returns five fields, rate-limited per address and `no-store`.
- **Integrity:** certificate rows cannot be edited or deleted (trigger); revocation is the only change. Issuance runs in the transaction that completes the criteria; a unique index makes a second certificate impossible.
- **Privacy:** no email, scores or results on the public check; the PDF holds name, course, date and reference only. Learner figures leave out results an Admin has not released.
- **Accessibility:** tables with captions and row headers; progress bars labelled; download links name the file type and course; revoke is an alert dialog with a required reason; the PDF has no ligatures, so its text reads correctly in search and screen readers.
- **Performance:** PDFs render on request (font files read once per process); nothing is stored. Render time not yet measured. Admin dashboard loads course analytics once per course, concurrently: measured 1.2 s for 23 courses one after another, 0.25–0.3 s concurrently (local, warm). My courses runs a few queries per course. Both marked `ponytail:` with the upgrade path, for the Sprint 9 load tests.

## Files changed

- **Contracts:** `certificates.ts`, `dashboard.ts` (new); `courses.ts` (learner course progress, open assessments, certificate); `performance.ts` (learner results); `index.ts`.
- **API:**
  - Schema `db/schema/certificates.ts` (new); migration `drizzle/0010_certificates.sql` with the guard trigger.
  - `modules/certificates/{rules,pdf,service,routes}.ts` with `rules.test.ts` and `pdf.test.ts` (new); `modules/performance/dashboard.ts` (new); `performance/service.ts` (released-only figures, certificate facts); `performance/routes.ts`; `courses/delivery.ts` and `courses/routes.ts` (learner dashboard, results, issuance on completion); `attempts/service.ts` (issuance on grading and release); `app.ts`; `config/env.ts` (`CERTIFICATE_ISSUER_NAME`, optional).
  - Dependencies: `pdfkit` 0.21.0, `@fontsource/ibm-plex-sans` 5.3.0 (already used by the web app), `@types/pdfkit` 0.17.7 (dev), all exact.
  - Tests: `test/attempts.test.ts` (certificates and dashboards).
- **Web:** `features/performance/AdminDashboardPage.tsx`, `CertificateSection.tsx`; `features/learning/CertificatePanel.tsx`, `MyResults.tsx`; `features/certificates/VerifyCertificatePage.tsx` (all new); My courses and course pages; learner performance page; router, Admin nav and sign-in home; `api.ts` files; styles; `e2e/attempts.spec.ts`, `e2e/auth.spec.ts`.
- **Config and docs:** `.env.example`; `infra/render/render.draft.yaml`; `SPRINT_8_PLAN.md`; `DECISION_REGISTER.md` (D-07, D-11, D-25 approved; D-46 proposed); `TRACEABILITY.md`; `DATA_MODEL.md`; ADR 0010 update.

## Deviations from the plan

- One table; no template or per-course settings tables (one template until D-24; criteria fixed by D-07).
- PDFs are rendered on request in the API, not by the worker into object storage: same output every time, nothing to store or clean up. The Sprint 0 draft planned a worker job.
- Certificates issued only from Sprint 8 onwards: no backfill for criteria met earlier (no production data yet).

## Risks and decisions required

- **D-46** (proposed): course completion means a valid certificate. Confirm or say otherwise.
- **D-24** branding: organisation name (`CERTIFICATE_ISSUER_NAME`), logo and colours for the certificate.
- **Names in other scripts:** Latin, Latin-extended, Cyrillic, Greek and Vietnamese render; Chinese, Japanese, Korean, Arabic and similar would show as boxes. A wider font can be embedded if learners need it.
- **Provider terms (D-19):** AI stays off until accepted.
- **Leftover worktree:** `.claude/worktrees/friendly-kalam-7519f3` still holds copies of git-ignored local secrets; can be removed with your say-so.
- **D-37** antivirus, **D-28** region, **D-30** encryption at rest, **D-35** Admin MFA, **D-22** workload: before staging or production (Sprint 9).
- **D-01** Functional Scope of Work document still not supplied.

## Next permitted step

The user reviews Sprint 8 and asks for a commit and push; CI must then pass on GitHub. Sprint 9 (hardening and production readiness) starts only after that.
