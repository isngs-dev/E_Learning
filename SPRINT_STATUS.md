# Sprint Status

## Current sprint

**Sprint 3: Learner management and enrolment** (branch `sprint-3/enrolment`). Status: **IMPLEMENTED, awaiting review.** All local exit gates pass (below). Not yet committed or pushed; CI has not run on this sprint.

Plan, stories and acceptance criteria: `docs/sprints/SPRINT_3_PLAN.md`. Decisions approved 2026-12-04:

- D-09: a batch is a named learner cohort.
- D-10: learner records hold name and email only.
- D-38: withdrawal keeps history, and re-assigning restores the same enrolment.
- D-39: Admins can change a user's name only.

## Previous sprints

- **Sprint 2: Course, curriculum and content.** CLOSED. Commit `ebb34c9` on `main`, CI green (run 47319546641, 2026-12-04). Its full record is in that commit's `SPRINT_STATUS.md`.
- **Sprint 1: Application shell and identity.** CLOSED. Commit `56178be`, CI green (run 47295007699).
- **Sprint 0: Foundations.** CLOSED. Commit `0ff6f47`, CI green (run 47283977695).

## Stories

| Story | State | Evidence |
| ----- | ----- | -------- |
| S3.1 Learner details (Admin) | Done | New user page (`/admin/users/:id`) shows role, status, last sign-in, the date added and, for learners, their courses. "Edit name" changes the name only; email is fixed (D-39). Audited as `user.renamed`. Names on the Users list link to this page |
| S3.2 Batches (Admin) | Done | Batches page: create, edit name and description (unique regardless of case; a clash shows at the field), archive, reactivate. Archived batches stay on existing enrolments but are not offered for new ones. Each row shows its enrolment count, linking to the filtered enrolment list. All changes audited |
| S3.3 Assign courses | Done | "Enrol learners" dialog: choose a published course, an optional active batch, and up to 100 learners (search, with the selection kept across searches). The same dialog assigns a course from a learner's page. Invited learners can be enrolled. The whole request is refused, with one message per learner, if any learner is an Admin, deactivated or unknown. Draft or deactivated courses and archived batches are refused. Results are reported as enrolled, restored and already enrolled; no duplicates are created, including under concurrent requests |
| S3.4 Enrolment overview and withdrawal | Done | Enrolments page: search by learner name or email; filter by course, batch and status; sort by learner, course or date; paging. Withdraw an active enrolment (with confirmation); records are kept. Change an enrolment's batch. The course editor links to the course's enrolments. Completed enrolments cannot be withdrawn |
| S3.5 Learner course landing | Done | "My courses" and the course page show the assignment date. Deactivated courses keep the read-only notice from Sprint 2. A withdrawn course disappears at once and its pages and files answer 404. Learner routes take no learner id; every query is scoped to the signed-in learner |

## Tests and results (run 2026-12-04, local, Windows 11)

| Command | Result |
| ------- | ------ |
| `npm run format:check` | PASS |
| `npm run typecheck` | PASS (contracts, API, web) |
| `npm run lint` | PASS (0 warnings) |
| `npm run check:contrast` | PASS: 35/35 |
| `npm test` (unit) | PASS: 69/69 (2 new: enrolment classification, learner refusal rules) |
| `npm run test:integration` (Postgres 18.7 + SeaweedFS) | PASS: 61/61 (10 new; the role matrix now covers the 11 new Admin routes automatically) |
| `npm run build` | PASS |
| `npm run test:e2e` (3 viewports) | PASS: 72 passed, 4 skipped by design (keyboard journeys on mobile). Final full run after the fixes below |
| `npm audit --audit-level=high` | PASS: 0 high or critical; the same 4 moderate dev-only findings |
| gitleaks (directory scan) | Findings only in the git-ignored `.env`. Committed source is clean |
| Docker image | Builds (601 MB, unchanged) |

**Integration tests cover:**

- Viewing a user, and renaming one (whitespace trimmed, email ignored, blank refused, audit row written).
- Batch create, rename, archive and reactivate, with name clashes regardless of case.
- Bulk enrolment: new, already enrolled and restored. Invited learners accepted. All-or-nothing refusal with a message per learner. Duplicate ids and empty lists refused.
- Course status rules (draft and deactivated courses get 409; unknown course gets 404). Archived and unknown batches refused.
- Two concurrent enrolment requests for the same learners create exactly one row each.
- Enrolment list: filters, search with literal `%`, sorting and paging.
- Changing and clearing an enrolment's batch.
- Repeated withdrawal does nothing more; completed enrolments refuse withdrawal; unknown enrolment gets 404.
- Learner isolation: a learner sees only their own courses, sees nothing after withdrawal, and is refused (403) by every new Admin route.

**E2E covers:**

- An Admin creates a batch and enrols two invited-then-registered learners from the course-filtered Enrolments page.
- A second attempt is reported as "already enrolled".
- One learner is withdrawn with confirmation. The remaining learner sees the course with its assignment date; the withdrawn learner sees "No courses yet" and cannot open the course.
- A learner is renamed from their page, and a course is assigned by keyboard.
- axe accessibility checks and a horizontal-scroll check on the new screens at three viewports.

**Visual check:** screenshots at desktop, tablet and phone sizes of Enrolments, the Enrol dialog, Batches, the user page and My courses, taken through a temporary Playwright spec against the isolated E2E database. The spec was deleted afterwards. Your local dev data was not touched, apart from applying migration `0004` (one new table and one new column).

## Bugs found and fixed during the sprint

- **E2E suite near the rate limit.** Every E2E request comes from 127.0.0.1, so the suite was already at about 28 of the 30 password-link requests allowed per IP every 15 minutes. Any new learner flow tipped it over (HTTP 429). A test fixture now clears only the per-IP buckets before each test. The production limits are unchanged and stay covered by integration tests.
- **Batches not reset between E2E runs.** The reset clears `users … cascade`, which does not reach `batches`. Batches are now included in the reset.
- **Course field looked empty while loading.** In the Enrol dialog, the Course field was blank while courses loaded, so a fast keyboard user saw an empty list. It now shows "Loading courses…".
- **Uneven filter rows.** The filter grid assumed three filters; with four, the last wrapped onto its own row. It now fits any number of filters.
- **Slow E2E journey.** The Users invite journey (email round trip, two password saves, sign-in) went over the 30 s default under full-suite load. It now has a 60 s timeout, like the course journey.
- **Search escaping nearly broken.** While moving the shared search helper into `lib/sql.ts`, the shell stripped its backslashes. The type checker caught it before any test ran, and the integration test for a literal `%` covers it.

## Security, accessibility and performance notes

- **Security:**
  - Every new route is Admin-only, by the deny-by-default access rule, and covered by the role-matrix test.
  - Bulk enrolment locks the course, batch and learner rows as shared, so none can be deactivated or archived mid-request. The unique `(course, learner)` constraint absorbs concurrent requests.
  - Every create, restore, withdraw, batch change and rename is audited.
  - Nothing is ever deleted.
- **Data minimisation:** no new personal fields (D-10).
- **Accessibility:**
  - The learner picker is a labelled fieldset with checkboxes and a live "N selected" count.
  - Withdrawal uses an alert dialog.
  - Action menus are named per row, e.g. "Actions for Robin in Forklift Safety".
  - Tables are labelled regions; sortable headers set `aria-sort`.
- **Bundles:**
  - The entry chunk is about 151 kB gzipped (Sprint 2: about 150 kB).
  - The new Admin pages are 1–3 kB each, loaded on their own routes.
- **Refactor:**
  - The URL-backed list state and sortable headers, previously copied into Users and Courses, are now shared (`lib/list-query.ts`, `SortHeader`), so the three list pages share one implementation.
  - The duplicated LIKE escaping and unique-violation checks moved to `apps/api/src/lib/sql.ts`.

## Files changed

- **Contracts:** `enrolments.ts` (new: batches, enrolments, rename); `courses.ts` (`enrolledAt` on learner courses).
- **API:**
  - `src/modules/enrolments/{service,routes,service.test}.ts` (new).
  - Users service and routes (get, rename).
  - `courses/delivery.ts` (assignment date).
  - `lib/sql.ts` (new, shared).
  - Schema `courses.ts` (`batches`, `enrolments.batch_id`) and migration `drizzle/0004_enrolment.sql`.
  - `app.ts`.
  - `test/enrolments.test.ts` (new).
- **Web:**
  - `features/enrolments/*` (new: Enrolments and Batches pages, Enrol dialog, enrolment table, API, labels, styles).
  - `features/users/UserPage.tsx` (new), plus Users list links and API.
  - Learner pages (assignment date).
  - Course editor ("View enrolments").
  - Router and Admin navigation (Enrolments, Batches).
  - Shared `lib/list-query.ts`, `SortHeader`, `queryString`.
  - `ListPage.module.css` (filter grid).
  - E2E: `enrolments.spec.ts` (new), plus `fixtures.ts` (per-IP rate-limit reset), `setup.ts` (batches reset) and `users.spec.ts` (timeout).
- **Docs:**
  - `docs/sprints/SPRINT_3_PLAN.md` (new).
  - `DECISION_REGISTER.md` (D-09, D-10 approved; D-38, D-39 added).
  - `DATA_MODEL.md`.
  - `TRACEABILITY.md` (R-LRN-01, R-ENR-01 done; R-CNT-02 row corrected).

## Deviations from the plan

- **User page actions.** Deactivate, reactivate and resend invitation stay on the Users list only, not on the user page. This avoids a second copy of those flows. Add them to the page if Admins ask.
- **No batch code.** `batches` has no `code` column (the data model draft listed one); the case-insensitive unique name is the identifier.
- **Not paged:**
  - The batch list is not paged (expected in the tens).
  - The course choices in the dialog and filters show the first 100 courses by title.
  - Both are marked in code for a searchable picker if needed.
- **Re-assignment keeps the original date.** Restoring a withdrawn enrolment keeps the original enrolment date and enrolling Admin. The restore is recorded in the audit log.

## Risks and decisions required

- **D-37** antivirus scanning: before production.
- **D-28** region and **D-30** encryption at rest: these block hosted buckets (staging).
- **D-35** Admin MFA and the SendGrid DNS records are still open.
- **D-01** Functional Scope of Work document still not supplied.
- **D-12** (how a resource counts as completed) is needed for Sprint 6 progress, not before.

## Next permitted step

The user reviews Sprint 3 and asks for a commit and push; CI must then pass on GitHub. Sprint 4 (assessment authoring and configuration) starts only after that.
