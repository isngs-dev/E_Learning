# Sprint Status

## Current sprint

**Sprint 11: Learner self-service** (branch `sprint-11/learner-self-service`). Status: **BUILT AND TESTED LOCALLY, NOT YET COMMITTED.** Waiting for your review, then commit, push and CI.

- **Plan, stories and acceptance criteria:** `docs/sprints/SPRINT_11_PLAN.md`.
- **Decisions:** D-16 and D-26 revised, D-47 and D-48 added (`docs/DECISION_REGISTER.md`).
- **Also in this working tree:** the QR code for authenticator set-up (below), not committed separately.

**The platform is still not ready for production.** It needs the hosting decisions (D-28, D-29), staging and staging UAT, and your explicit approval to deploy.

## Exit criteria

| Criterion                                   | State                                                     |
| ------------------------------------------- | --------------------------------------------------------- |
| Every story's acceptance criteria tested    | Done: integration and E2E tests per story (below)         |
| All release-blocking tests pass             | Done locally, 2026-12-07 (below)                          |
| Migration additive and applied cleanly      | Done: `0012` on the test database and your dev database   |
| CI green on the pushed branch               | Pending: not committed or pushed yet                      |

## Stories

| Story                              | State | Evidence                                                                                                                                                                                       |
| ---------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S11.1 Admin-only invitations       | Done  | API refuses `role: LEARNER` (400); invite dialog has no role field; E2E invites an Admin who sets a password and reaches the Dashboard                                                          |
| S11.2 Learner sign-up with a code  | Done  | User created only after the code is accepted; existing address gets an "account exists" email, same 202; policy checked without using the code; per-address limit. E2E sign-up at 3 viewports |
| S11.3 Password reset with a code   | Done  | Code on the same page; wrong code, 5 tries, expiry, newest code only, single use; all sessions end. E2E reset at 3 viewports                                                                   |
| S11.4 Catalogue and self-enrol     | Done  | Published courses only, live outline only, own state; self-enrol idempotent, no batch, audited; draft 404, closed 409; a withdrawn learner's "Enrol again" restores the same enrolment with its batch (D-26, confirmed 2026-12-07). E2E browse, enrol and enrol again                              |
| S11.5 Batch notifications          | Done  | Notice and email job in the enrolment transaction, on enrol with a batch or a move to a batch only; unread count; mark read; own notices only; no email to a deactivated learner. E2E          |

## Tests and results (run 2026-12-07, local, Windows 11)

| Command                                              | Result                                                                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `npm run format:check`                               | PASS                                                                                    |
| `npm run typecheck`                                  | PASS                                                                                    |
| `npm run lint`                                       | PASS (0 warnings)                                                                       |
| `npm run check:contrast`                             | PASS                                                                                    |
| `npm test` (unit)                                    | PASS: 141/141                                                                           |
| `npm run test:integration` (Postgres 18 + SeaweedFS) | PASS: 109/109 (was 99; new sign-up, reset-code, catalogue and notification tests)       |
| `npm run build`                                      | PASS                                                                                    |
| `npm run test:e2e` (3 viewports)                     | PASS: 104 passed, 5 skipped (keyboard journeys skipped on mobile, as before)            |
| `npm audit --audit-level=high --omit=dev`            | PASS: 0 high or critical; the same 4 moderate findings (esbuild through drizzle-kit)    |
| gitleaks (changed and new files)                     | PASS: no leaks                                                                          |

After you confirmed that withdrawn learners may enrol again (2026-12-07): enrolment integration tests 14/14 and `enrolments.spec.ts` 9 passed, 1 skipped, at three viewports, after a fresh build.

The first E2E run had 11 failures, all fixed and re-run:

- Your local `.env` now has `AI_ENABLED=true`, which the E2E servers picked up. The E2E config now sets `AI_ENABLED=false`.
- The four-item Learner menu was 191 px too wide on phones. It now wraps onto a second line.
- One new test looked for the Admin menu, which is behind a button on narrow screens.

**Migration:** `0012_learner_self_service` adds the `email_codes` and `notifications` tables and two enums. Nothing existing changes. Applied to your dev database `elearning_dev` with `npm run db:migrate`.

## Security, accessibility and performance notes

- **Security:**
  - Four new public endpoints, all rate-limited: sign-up code, sign-up, forgot password, reset password.
  - Code requests always answer 202. Sign-up for a registered address sends an "account exists" email instead of a code, so the screen never reveals who has an account.
  - Codes come from `crypto.randomInt` in the worker, are never queued or logged, and are stored only as an argon2id hash. They last 15 minutes, only the newest works, and 5 wrong tries end one (a wrong try is committed even though the request fails).
  - A reset ends every session. Two-step sign-in, where on, is still asked at the next sign-in.
  - The invite API accepts Admins only. Notification and catalogue routes are learner-only and return the caller's own data.
- **Accessibility:**
  - Sign-up, reset, catalogue and notifications pass axe (WCAG 2.2 AA) at three viewports with no horizontal scroll.
  - The unread count is announced as "N unread". The course outline uses a native `<details>`. Enrol buttons name their course.
- **Performance:**
  - The catalogue loads in 4 queries whatever the number of courses.
  - Notifications show the latest 50, with an index on `(user_id, created_at)`. The unread count refreshes every 60 s.

## Files changed

- **Contracts:** `auth.ts`, `users.ts`, `courses.ts` (catalogue), `notifications.ts` (new), `index.ts`.
- **API:**
  - Identity: `identity/routes.ts`, `identity/email-codes.ts` (new), `identity/password-service.ts`, `identity/emails.ts`, `identity/jobs.ts`.
  - Users and enrolments: `users/service.ts`, `enrolments/service.ts`, `enrolments/routes.ts`, `enrolments/catalogue.ts` (new).
  - Notifications: `notifications/` (new).
  - Wiring: `jobs/queues.ts`, `worker.ts`, `app.ts`.
  - Database: schema `identity.ts`, `notifications.ts` (new), migration `0012`.
- **Web:**
  - Auth: `SignUpPage.tsx` (new), `ForgotPasswordPage.tsx`, `SignInPage.tsx`, `AuthPage.module.css`.
  - Learning: `CataloguePage.tsx` and `NotificationsPage.tsx` (new), `MyCoursesPage.tsx`, `learning/api.ts`, `Learning.module.css`.
  - Shell and routes: `LearnerShell.tsx`, `Shell.tsx`, `Shell.module.css`, `router.tsx`.
  - Users: `InviteUserDialog.tsx`, `UsersPage.tsx`.
- **Tests:**
  - API: `identity.test.ts`, `enrolments.test.ts`.
  - E2E: `support.ts` (`createLearner` now signs up by code), `auth.spec.ts`, `users.spec.ts`, `enrolments.spec.ts`; `playwright.config.ts` (AI off).
- **Docs:** `Sprints.md`, `SPRINT_11_PLAN.md` (new), `DECISION_REGISTER.md`, ADR 0004, `DATA_MODEL.md`, `TRACEABILITY.md`, `PRODUCTION_READINESS.md`, `DEMO_GUIDE.md`.

## Risks and decisions required

- **Open sign-up:** anyone with an email address can create a learner account and see every published course outline. This is what you chose. If you later need a limit, an allowed-domain list would be a small change.
- **Email delivery:** sign-up and reset now depend on email arriving. Staging needs the SendGrid sender domain (already listed for D-17).
- **The shared user guide doc** still describes inviting learners and reset links; it has not been changed.
- Still open from before: D-22, D-28, D-29, D-46, D-24, D-19, D-30, D-01, `ADMIN_MFA_REQUIRED` for production, the rehearsal databases, and the leftover worktree `.claude/worktrees/friendly-kalam-7519f3`, which holds copies of local secrets.

## Next permitted step

Review Sprint 11, then commit, push and confirm CI is green. After that the sprint can be closed. Staging and production remain blocked on D-28 and D-29, staging UAT and explicit deployment approval.

## After Sprint 10: AI suggestions switched on locally (2026-12-05)

- The Sprint 7 AI analysis needed no code change. The request shape (`claude-haiku-5-5`, structured output, medium effort, refusal handling) matches the current API.
- Live check with your key, on the isolated test database only (synthetic learners): two analyses, one through the worker directly and one from the Admin screen. Both came back valid and waiting for review, about 7 s and $0.0006 each.
- `AI_ENABLED=true` added to your local `.env`; your key stays there and out of git.
- Staging and production keep AI off until your organisation accepts Anthropic's data-processing terms (D-19).

## After Sprint 10: Admin two-step sign-in made optional (2026-12-07)

- At your request, Admins are no longer forced to set up two-step sign-in. After sign-in, an Admin without it sees the set-up screen with **Not now**; it is offered again at the next sign-in, and **Account > Two-step sign-in** sets it up at any time.
- `ADMIN_MFA_REQUIRED` now defaults to false and production no longer refuses false. Set it to true to make two-step compulsory again (D-35 revised).
- Risk: an Admin account protected by a password alone. Recommended: decide before go-live whether production sets `ADMIN_MFA_REQUIRED=true`.
- Files: `config/env.ts` and its test, `identity/access.ts`, contracts `auth.ts` (`twoFactorEnabled` on the current user), web `AdminShell.tsx`, `Shell.tsx`, `TwoFactorSetup.tsx`, `AccountPage.tsx` and its CSS, `e2e/auth.spec.ts`, `e2e/setup.ts`, `.env.example`, `render.draft.yaml`, D-35, ADR 0004, PRODUCTION_READINESS, TRACEABILITY.
- Tests (2026-12-07): typecheck, lint and format PASS; unit 141/141; integration 99/99; build PASS; E2E `auth.spec.ts` 24 passed, 1 skipped (mobile keyboard, as before) at three viewports.

## After Sprint 10: QR code for authenticator set-up (2026-12-07)

- The set-up screen shows a QR code to scan, with the typed key and the "open the authenticator app" link kept as alternatives.
- Drawn in the browser from the set-up address, so the key is not sent anywhere else. New dependency `uqr` 0.1.3 (MIT, no dependencies of its own), pinned in the web app; chosen over `qrcode`, which brings three more packages.
- Files: `TwoFactorSetup.tsx`, new `QrCode.tsx`, `AccountPage.module.css`, `apps/web/package.json`, `package-lock.json`, `e2e/auth.spec.ts`.
- Tests (2026-12-07): typecheck, lint and format PASS; build PASS; E2E `auth.spec.ts` 24 passed, 1 skipped (as before), with a check that the QR code is shown; screenshot reviewed. Not yet checked by scanning with a phone.

## Previous sprints

- **Sprint 10: Performance.** CLOSED. Commit `774f0e6` on `main`, CI green (run 47523876360, 2026-12-05). Plan `docs/sprints/SPRINT_10_PLAN.md`; evidence in `docs/ops/PRODUCTION_READINESS.md` §5.1.
- **Sprint 9: Hardening and production readiness.** CLOSED. Commit `321072c` on `main`, CI green (run 47513023400, 2026-12-05).
- **Sprint 8: Dashboards, reporting and certificates.** CLOSED. Commit `38e165b`, CI green (run 47505345308).
- **Sprint 7: AI-assisted analysis.** CLOSED. Commit `df87989`, CI green (run 47498263568).
- **Sprint 6: Progress, scoring and benchmarks.** CLOSED. Commit `4065e0b`, CI green (run 47492862500).
- **Sprint 5: Learner assessment experience.** CLOSED. Commit `a945b65`, CI green (run 47482602867).
- **Sprint 4: Assessment authoring and configuration.** CLOSED. Commit `b38c311`, CI green.
- **Sprint 3: Learner management and enrolment.** CLOSED. Commit `d06a232`, CI green.
- **Sprint 2: Course, curriculum and content.** CLOSED. Commit `ebb34c9`, CI green.
- **Sprint 1: Application shell and identity.** CLOSED. Commit `56178be`, CI green.
