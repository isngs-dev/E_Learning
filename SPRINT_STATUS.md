# Sprint Status

## Current sprint

**Sprint 11: Learner self-service** (branch `sprint-11/learner-self-service`). Status: **CLOSED.** Commit `6607254` on `main`, CI green (run 47779396433, 2026-12-07).

- **Plan, stories and acceptance criteria:** `docs/sprints/SPRINT_11_PLAN.md`.
- **Decisions:** D-16 and D-26 revised, D-47 and D-48 added (`docs/DECISION_REGISTER.md`).
- **Also in commit `6607254`:** the QR code for authenticator set-up (below).

**The platform is still not ready for production.** It needs the hosting decisions (D-28, D-29), staging and staging UAT, and your explicit approval to deploy.

## Exit criteria

| Criterion                                   | State                                                     |
| ------------------------------------------- | --------------------------------------------------------- |
| Every story's acceptance criteria tested    | Done: integration and E2E tests per story (below)         |
| All release-blocking tests pass             | Done locally, 2026-12-07 (below)                          |
| Migration additive and applied cleanly      | Done: `0012` on the test database and your dev database   |
| CI green on the pushed branch               | Done: run 47779396433 (lint, types, tests, build, E2E; secret scan; container image) |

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

Sprint 11 is closed. `Sprints.md` has no Sprint 12: the next sprint needs your scope. Staging and production remain blocked on D-28 and D-29, staging UAT and explicit deployment approval.

## After Sprint 11: modern UI redesign (2026-12-07, in progress)

Branch `redesign/modern-ui` off `main`. **Not committed.** Requested by you: a modern, polished look with charts on the analytics screens and tasteful animation, inside the `CLAUDE.md` design bans. No API, contract or data change; no new metric.

- **Design system:** new tokens (teal brand, dark "ink" for the Admin sidebar, course header and sign-in column, chart and cover tones, shadows, motion). IBM Plex Sans 400–700 only; `@fontsource/ibm-plex-serif` removed. Restyled buttons, fields, banners, status labels, tables, dialogs and menus. Documented in `Design_System.md` §10.
- **Shells:** Admin ink sidebar with group headings and the wordmark on the same column; Learner top bar with underlined tabs; sticky from tablet up. Public pages get an ink column beside the form on wide screens.
- **Learner pages:** course cards with a solid cover (tone from the course code) in a grid; course page with an ink header, progress ring, sticky status column and numbered module panels.
- **Charts:** `design-system/components/Charts.tsx`, HTML and CSS only (no dependency). Admin dashboard, course and learner performance, and the learner's own results. Each chart is a captioned figure beside the existing table (the text alternative); patterns and printed values, not colour alone.
- **Motion:** page and section entrances, bar and ring fills, hover and press states, dialog and menu entrances; all off under `prefers-reduced-motion`.
- **Tests:** the shared axe helper (`e2e/fixtures.ts`) now waits for running animations before measuring contrast. No selector changes were needed.
- **Contrast:** `check-contrast.mjs` now also reads cover tokens and checks 21 more pairs (ink, charts, covers): 56 pairs.

| Command (2026-12-07, local) | Result |
| --- | --- |
| `npm run format:check` | PASS |
| `npm run lint` | PASS (0 warnings) |
| `npm run typecheck` | PASS |
| `npm run check:contrast` | PASS: 56/56 |
| `npm test` (unit) | PASS: 141/141 |
| `npm run test:integration` | PASS: 109/109 |
| `npm run build` | PASS (Vite warns that one chunk is over 500 kB) |
| `npm run test:e2e` (3 viewports) | PASS on the second full run: 104 passed, 5 skipped (keyboard journeys on mobile, as before). The first run had one 30 s timeout at the last step of the desktop password-reset test; `auth.spec.ts` then passed alone (27 passed, 1 skipped) and the full re-run passed. After the screenshot fixes, a third full run: 104 passed, 5 skipped |

- **Files:** `apps/web/src/design-system/` (tokens, base, components, new `Charts.tsx`/`.module.css`), `app/Shell*`, `AdminShell.tsx`, `PublicLayout*`, `main.tsx`, `features/learning/*` (new `CourseCover.tsx`), `features/performance/*`, `features/auth/AuthPage.module.css`, feature CSS modules (shadows, heading weight), `e2e/fixtures.ts`, `infra/scripts/check-contrast.mjs`, `apps/web/package.json`, `package-lock.json`, `Design_System.md`.
- **Screenshots (browser pane, dev stack, 2026-12-07):** you signed in as Aisha Khan, then as Admin. Reviewed at 1280, 1024, 768 and 375 px: My courses, catalogue, course page with results charts, a finished assessment, notifications; Admin dashboard, courses, course editor, course performance, Ben Ortiz's performance with the approved AI analysis, mobile menu. No horizontal scroll at any size checked.
- **Fixed from the screenshots:** table captions left-aligned; learner top bar fits one row at 768 and 1024 px; charts go two-up by available width; chart cards align to the top; metric tiles 3 by 2 with 28 px figures; sortable column headings match the others; a chart title that repeated its section heading renamed; `scroll-padding-top` under the sticky bar.
- **Note:** opening Notifications as Aisha marked her batch notice read (normal behaviour).
- **Open:** The certificate "Download" cause is still unknown (React Router does not intercept plain links; the PDF is sent as an attachment).

## After Sprint 11: AI suggestions during and after a course (2026-12-08)

Requested by you; your answers recorded as a revision of **D-05**.

- **Why nothing showed:** on staging AI is switched off (`AI_ENABLED=false`, no Anthropic key on the worker; D-19). That needs your action in the Render dashboard, after the data-processing terms are accepted. Until then none of the below appears there.
- **During the course:** when a learner's module post-assessment is graded, AI writes study suggestions for that module (prompt v3, `moment: MODULE_FINISHED`). The learner sees them at once as "Study suggestions after <module>", labelled as unchecked AI advice. No course suggestions at this point.
- **After the course:** the course summary now sits at the top of the course **Overview** tab (still on Results too). Its suggested courses are listed under **Recommended next courses** on My courses, linking to the catalogue; joined or unpublished courses drop out.
- Admin's AI section names the module an automatic analysis was written for.
- The sweep skips archived assessments, and learners whose analysis is still being prepared (they no longer take up the sweep's 20 slots).
- **Cost:** one extra small request per graded module post-assessment attempt (Claude Haiku 5.5, well under a cent each), inside the same `AI_MONTHLY_BUDGET_USD` cap.
- **Tests:** integration test for a module-finish analysis (moment, module title, no catalogue, shown at once) and course-finish suggestions on My courses; the E2E tests check the Overview panel and the My courses section, with accessibility checks.

## After Sprint 11: no two-step set-up screen after Admin sign-in (2026-12-08)

Requested by you; D-35 updated.

- After signing in, an Admin without two-step sign-in now goes straight to the page they asked for (the dashboard by default). The set-up screen no longer appears.
- They can still set it up from **Account → Set up two-step sign-in**; the button that leaves set-up is now "Cancel".
- With `ADMIN_MFA_REQUIRED=true` set-up stays compulsory, unchanged: the server still refuses Admin routes until it is done.
- **Tests:** the auth E2E test now checks a new Admin lands on the Admin screens, then sets it up from Account.

## After Sprint 11: deleting published assessments (2026-12-08)

Requested by you; your answer recorded as **D-50**.

- An Admin can now delete any assessment from its builder page: **Delete**, then confirm. Before, only drafts could be removed.
- It is archived, never erased: versions, attempts, results and audit records stay. Learners stop seeing it and it no longer gates content. The stage can be set up again.
- Any attempt in progress is submitted with its saved answers (`closeOpenAttempts`, audited as `attempt.closed`). Written answers still waiting are marked as usual.
- **Limitation:** reports and the learner's results show live assessments only, so the results of a deleted assessment are no longer shown on screen. They are kept in the database.
- **Tests:** a new integration test covers deleting a published pre-assessment that one learner has finished and another is midway through. The existing test now expects a published assessment to be deletable. The builder E2E test deletes a published assessment.
- **Results (2026-12-08):** format, lint and typecheck clean; unit 152/152; integration 113/113; production build OK. E2E: `assessments.spec.ts` 9 passed, 1 skipped (desktop, tablet and mobile). In the full run before the final change the rest of the suite passed; only that spec's last check failed, and it has been fixed.

## After Sprint 11: course player layout and revised gating (2026-12-08)

Requested by you, using a screenshot of a well-known course site as the reference for the layout. Its name, logo and colours were not copied.

- **D-13 revised (your answers, 2026-12-08):**
  - Before the course pre-assessment is submitted, the course page shows only that assessment, not the modules.
  - A module post-assessment opens once its pre-assessment is submitted and every required lesson file in the module is marked complete.
  - The course post-assessment also needs every required lesson in the course to be complete.
  - Optional files (the ITI videos) do not count. The rule is enforced on the server (`attempts/rules.ts` `gating`, fed by `coursesProgress`), not only hidden in the page.
- **Learner course page** (`LearnerCoursePage.tsx`, new `CoursePlayer.module.css`), full width:
  - A dark course bar with the course title and a labelled progress ring.
  - The current lesson on a dark stage: the video plays inline; a PDF or document gets an Open or Download card; an assessment gets a card with its status, result or lock reason and a Start or Continue link.
  - A collapsible "Course content" list beside the stage: modules with a "done / total" count, rows that show whether each item is done, and the current row highlighted.
  - Previous and Next links, and "Mark as complete" under the stage.
  - Overview, Results and Certificate tabs.
  - The address keeps the item shown (`?item=`), so a reload stays on it.
  - Below 64rem the list moves under the player.
  - The shell drops its page gutter for this page only (`data-layout='full'`).
- **Not added**, because they are not in the approved scope: notes, announcements, reviews and ratings, learning reminders, sharing and lecture durations.

## After Sprint 11: five Nigerian ITI trade courses for staging (2026-12-08)

Requested by you. Course content only; creates no users.

- New CLI `apps/api/src/cli/seed-iti-courses.ts` (`node apps/api/dist/cli/seed-iti-courses.js` from the Render web shell; `npm run courses:seed-iti -w @elearning/api` locally). The content is in `iti-courses.ts`. The upload and assessment helpers moved out of `seed-demo-courses.ts` into a shared `course-seeding.ts`.
- Courses: `ELE-101` Electrical Installation and Maintenance, `SOL-102` Solar PV System Installation, `WLD-103` Welding and Fabrication, `PLB-104` Plumbing and Pipe Fitting, `AUT-105` Motor Vehicle Mechanic Works. Each has 4 modules × 3 lessons. Every lesson has a generated A4 PDF of lesson notes: key points, a safety reminder and a note that practical work needs a qualified instructor. The content is written for Nigeria (230 V/50 Hz, NEMSA, SON, Harmattan, boreholes, PMS/AGO).
- Assessments per course: 4 objectives (one per module). Module pre and post assessments have 3 questions and a 10-minute limit. Course pre and post assessments have 4 questions, one from each module, and a 20-minute limit. The pass mark is 70%. Questions are single-choice and true/false only, so they are auto-graded. Post-assessments use the same questions as the pre-assessment. No benchmarks.
- PDFs go through quarantine, the signature check and the ClamAV scan before each course is published, so the worker must be running. Rerunning is safe: a course whose code already exists is skipped.
- **Content not reviewed by a qualified instructor.** Have each trade's instructor check it before learners rely on it.
- **Tests:**
  - Two full runs against a throwaway database (since dropped): all 5 courses published, each with 12 files available and 10 assessments published, in about 130 s.
  - PDF text extracts correctly after ligatures were turned off. Before that, "fi" was lost.
  - Unit 149/149 and integration 112/112 pass. `npm run lint`, `npm run typecheck`, `npm run build` and `npm run format:check` pass.
  - The demo video seed was refactored and typechecks, but its run was not repeated.
- **Lesson videos (added 2026-12-08, on request):**
  - Each of the 60 lessons gets a silent walkthrough video (WebM, 1280×720, about 54 s, about 3.5 MB). It shows the lesson title, then one slide per key point, the course's safety reminder and a recap.
  - The video is added after the lesson notes as an **optional** resource. That way, adding it to the already-published courses does not change completion for anyone enrolled. The lesson notes PDF is the text alternative for the video (WCAG 1.2.1).
  - The hosted image has no browser, so `record-iti-videos.ts` records the videos on a developer machine and uploads them to the bucket's new `imports` area. `seed-iti-courses` then attaches each one through quarantine and the scan, and deletes the staged copy. The `imports` area is never served.
  - **Tests:**
    - A throwaway database run: the first seed, with nothing staged, added PDFs only. After the ELE-101 videos were staged, the next seed attached 12 optional videos, all available, and the staged files were gone. A rerun added nothing.
    - Frames checked visually.
  - All 60 videos are recorded and staged in the staging bucket. They attach when the updated seed runs on staging.

## After Sprint 11: demo video courses and an unenrolled learner (2026-12-07)

Requested by you. Development data only; **not committed**.

- New dev-only CLI `apps/api/src/cli/seed-demo-courses.ts` (`npm run demo:seed -w @elearning/api`). It uses the existing course and upload services, so every video goes through quarantine, the signature check and the scan in the worker before the course is published. Audit rows carry request id `cli:seed-demo-courses`, attributed to the first active Admin.
- Added to `elearning_dev`: `AI-201`, `SEC-110`, `DATA-150`, `CLOUD-120` and `ESG-130`, each published with 6 modules × 3 topics and one required WebM lesson video per topic (90 videos).
- Assessments (added on request the same day): per course, 6 learning objectives (one per module) and 14 published assessments: course pre/post (6 questions, 20 min) and module pre/post for each module (3 questions, 10 min). Single-choice and true/false only (auto-graded); pass mark 70%; post-assessments use same-question pairing, copied from the published pre-assessment. No benchmarks were added.
- Learners: Maya Fernandes, the first seeded learner, had self-enrolled in `SEC-110` and `DATA-150` during testing. You asked for her to be deleted. A hard delete would also remove her audit-log rows. The tool's permission check blocked it at first; when you confirmed it, the database refused, because the runtime role cannot delete from `audit_events` (append-only by design). She stays **deactivated** (cannot sign in, history kept). New learner Daniel Mensah (active, no enrolments); his password is in `.env.demo`, which no longer has Maya's lines.
- Documented in `docs/DEMO_GUIDE.md` Part 2.

## After Sprint 11: staging Blueprint (2026-12-07)

- `render.yaml` at the repo root defines **staging** (test data only): web, worker, ClamAV and Postgres 18 in Frankfurt with the D-29 plans. Per-environment values and secrets are `sync: false`, so Render asks for them when the Blueprint is created; none are in the file. Production gets its own file later, with approval.
- `docs/ops/DEPLOYMENT.md` part A rewritten to match. The earlier steps said Render would ask for secrets kept in the environment group, which Render does not support.
- Not validated by Render before pushing (no Render CLI here). The first Blueprint review in the dashboard is the check.

## After Sprint 11: hosting region and plans decided (2026-12-07)

- **D-28 approved:** Render Frankfurt for every service and the database; Spaces `fra1`. Users are in Nigeria. Neither provider has an African region, and Frankfurt is Render's only European one.
- **D-29 approved:** Render Pro workspace. Starting plans: web `1c-2g`, worker `0.5c-512mb`, ClamAV `1c-2g`, Postgres 18 `1c-2g` with 15 GB storage. Filled into `infra/render/render.draft.yaml`, which is still a draft and not applied.
- **Still open:** data residency under the Nigeria Data Protection Act 2023, to confirm before production; the domain, SendGrid sender and bucket names. Measure latency from Nigeria before creating services. Load test staging before choosing production sizes (D-22).
- **Next permitted step:** create staging (DEPLOYMENT.md part A) once the domain and sender are known.

## After Sprint 11: deployment guide and verified database TLS (2026-12-07)

Requested by the product owner. Nothing deployed; the deployment gate (CLAUDE.md section 8) still applies.

- **Guide:** `docs/ops/DEPLOYMENT.md`, covering Render (part A, from `infra/render/render.draft.yaml`) and DigitalOcean only (part B, from the new draft `infra/digitalocean/app.draft.yaml`). Neither has been run on the platform.
- **`DATABASE_CA_CERT`:** an optional PEM CA certificate. When it is set, every database connection (app, worker, job queue, migrations) verifies the server's certificate and host name against it, and any `sslmode` in the URL is ignored. Needed for DigitalOcean Managed PostgreSQL, whose private CA the driver otherwise rejects. One helper: `apps/api/src/db/tls.ts`. Without the setting, behaviour is unchanged.
- **Tests:** unit 148/148 (new helper and config tests). A manual check against a throwaway TLS Postgres 18 signed by a test CA:
  - no CA: refused
  - CA with matching host: connected over TLS 1.3
  - CA stored on one line with `\n`: connected
  - host not in the certificate: refused

  Also: integration 112/112; `npm run lint`, `npm run typecheck`, `npm run build` and `npm run format:check` passed. E2E was not rerun: connection setup is unchanged when the setting is absent, as it is in E2E.

## After Sprint 11: AI marks written answers, final (2026-12-07)

Requested by the product owner after the risks were explained. **D-49** (`docs/DECISION_REGISTER.md`); `CLAUDE.md` section 4, `Guardrails.md` section 4 and ADR 0007 updated. Built on branch `redesign/modern-ui` (uncommitted).

- **What:** a worker sweep (`ai.grade-written-answers`, every minute) marks each written answer of an attempt waiting for grading against its rubric. The marks are stored as `AI` grades through the attempts service (`applyAiGrades`), and the result is calculated, released and certificates issued exactly as for a manual grade. Admins see "Marked by AI against the rubric (final)" and the AI's comment on the attempt.
- **Fallback:** one try per attempt (`ai_gradings`). If AI is off, over budget, unreachable, refuses or gives a mark outside 0 to the maximum, the attempt stays in the Grading queue for an Admin.
- **Data sent:** question, rubric, maximum marks and the learner's answer, escaped inside `<marking_data>`. No name, email or other answers. Costs count against the same monthly AI budget.
- **Accepted risks:** marking mistakes and manipulation attempts in learner text reach results and certificates unreviewed; grades are append-only, so a wrong AI mark cannot be edited (an Admin can grant another attempt).
- **Migration:** `0014_ai_grading.sql` (additive: `grade_method` gains `AI`, new table `ai_gradings`, new queue). Applied to the test database and your dev database.
- **Tests (local):** `npm run typecheck` passed; ESLint and Prettier clean on changed files; unit 144/144 (marking reply parsing and prompt escaping); integration 112/112 (AI marking applied and released; switched off; out of range, refused and unreachable each leave the attempt to an Admin; one try per attempt); production build passed; Playwright `assessments.spec.ts` and `attempts.spec.ts` on `desktop` 9/9. Full E2E across all projects not rerun.
- **Live check (dev):** Chen Li's "Responding to a fire: check" written answer was marked 2/5 by the worker about a minute after it reloaded ($0.0004). Result 5/8 (62.5%), passed and released.

## After Sprint 11: AI course summary and next-course suggestions on completion (2026-12-07)

Requested by the product owner, built on branch `redesign/modern-ui` (uncommitted). **D-05 revised** (`docs/DECISION_REGISTER.md`, ADR 0007).

- **What:** when a learner's course post-assessment is graded and released (pass or fail), a worker sweep (`ai.queue-course-completions`, every minute) creates one AI analysis for that attempt. When it is ready it is shown on the learner's course page as "Your course summary", without Admin review, labelled as AI-written and unchecked. It compares starting and final results and suggests up to 3 next courses from the published catalogue, with a reason and a link to the course's catalogue card. Admin-requested analyses still wait for review.
- **Safeguards:** the model gets only published courses the learner has not joined (code, title, summary; at most 30). The server keeps only codes it sent, and shows a suggestion only while that course is published and not yet joined. The sweep does nothing while AI is off or over budget, and only covers results released in the last 7 days. Prompt version `v2`.
- **Accepted risk:** without Admin review, an unsuitable or answer-revealing sentence could reach a learner. The prompt rules, strict schema and plain-text rendering remain.
- **Migration:** `0013_ai_course_completion.sql` (additive: `ai_analyses.trigger_attempt_id`, unique index, new queue). Applied to the test database and your dev database.
- **Files:** `packages/contracts/src/ai.ts`; `apps/api/src/db/schema/ai.ts`, `apps/api/drizzle/0013_*`, `apps/api/src/jobs/queues.ts`, `apps/api/src/worker.ts`, `apps/api/src/modules/ai/{rules,service}.ts`; tests `apps/api/src/modules/ai/rules.test.ts`, `apps/api/test/attempts.test.ts`; web `features/performance/{InsightView,AiAnalysisSection}.tsx`, `features/learning/{LearnerCoursePage,CataloguePage}.tsx`.
- **Tests (2026-12-07, local):** `npm run typecheck` passed; ESLint and Prettier clean on changed files; unit 142/142; integration 110/110 (includes the new course-completion test); production build passed; Playwright `attempts.spec.ts` on `desktop` 6/6. Full E2E across all projects not rerun for this change.
- **Live check (dev):** the sweep produced summaries for Aisha, Ben and Chen (FS-101) in about a minute, $0.0034 in total. Aisha and Ben were suggested SEC-110.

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
