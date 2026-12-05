# Sprint Status

## Current sprint

**Sprint 5: Learner assessment experience** (branch `sprint-5/learner-assessments`). Status: **IMPLEMENTED, committed and pushed on its branch.** All local exit gates pass (below). CI runs once the branch reaches `main` or a pull request.

Plan, stories and acceptance criteria: `docs/sprints/SPRINT_5_PLAN.md`. Decisions approved 2026-12-04:

- D-02: one attempt per assessment; an Admin may allow another (audited); the latest graded attempt counts.
- D-03: first answered "no time limit", then revised the same day: every assessment has an Admin-set time limit (1–480 minutes, required to publish). When it runs out, the server submits the saved answers. New versions only.
- D-04: results show as soon as an attempt is fully graded, so at once for automatic-only assessments. Correct answers are never shown. Versions published in Sprint 4 recorded "held until released" (D-41) and keep that rule: an Admin releases each of their results.
- D-13: pre-assessments gate content; modules in any order; the course post-assessment comes after every module post-assessment.

## Previous sprints

- **Sprint 4: Assessment authoring and configuration.** CLOSED. Commit `b38c311` on `main`, CI green (run 47346421482, 2026-12-04). Its full record is in that commit's `SPRINT_STATUS.md`.
- **Sprint 3: Learner management and enrolment.** CLOSED. Commit `d06a232`, CI green (run 47337275192).
- **Sprint 2: Course, curriculum and content.** CLOSED. Commit `ebb34c9`, CI green (run 47319546641).
- **Sprint 1: Application shell and identity.** CLOSED. Commit `56178be`, CI green (run 47295007699).
- **Sprint 0: Foundations.** CLOSED. Commit `0ff6f47`, CI green (run 47283977695).

## Stories

| Story | State | Evidence |
| ----- | ----- | -------- |
| S5.1 Gating | Done | The course page lists assessments where they belong (course pre first, module pre and post around their module, course post last), each with its state and the reason it is locked. Locked modules come from the server without topics or resources, and their files answer 404. Only assessments with a published version are shown |
| S5.2 Taking an assessment | Done | Start, or continue the attempt in progress (idempotent; concurrent starts make one attempt). Questions are served without correct flags, answers or rubrics. Each answer saves at once (typed answers after a 1 s pause or on leaving the box) with a visible save status and retry. Submitting asks for confirmation with the unanswered count; repeating a submission changes nothing. No new attempts or answers on a deactivated course or a withdrawn enrolment |
| S5.3 Attempts | Done | One attempt across versions; an Admin can allow one more per grant, audited. Attempts stay on the version they started on. Earlier attempts are kept |
| S5.4 Grading and results | Done | Automatic grading at submission (all-or-nothing, unanswered and blank descriptive = 0). Answered descriptive questions put the attempt in "needs grading". Result: percentage rounded half up to 2 decimals; pass = marks × 100 ≥ pass mark × maximum (no rounding). Release follows the version's rule |
| S5.5 Admin grading and attempts | Done | New Grading page (oldest first) and grading screen with the learner's answer, the answer key or rubric, the automatic marks, and marks (0–max) plus an optional comment. The builder's new Attempts section lists every attempt with Grade or Review, Release result, and Allow another attempt |
| S5.6 Time limits (added after approval) | Done | Required "Time limit (minutes)" in the builder; publish blocked without one; new versions carry the previous limit. The learner sees the limit before starting and a countdown during the attempt (announced at 5 and 1 minutes left). At zero, waiting answers are sent and the attempt submitted. The server fixes the deadline at start, refuses saves more than 15 s after it (`409 time-up`) and submits overdue attempts at their deadline: from a job every minute, and before the learner's course or assessment page loads. Older untimed versions are unchanged |

## Tests and results (rerun 2026-12-05 after adding time limits, local, Windows 11)

| Command | Result |
| ------- | ------ |
| `npm run format:check` | PASS (the gate run flagged one test file before it was formatted; rerun passes) |
| `npm run typecheck` | PASS (contracts, API, web) |
| `npm run lint` | PASS (0 warnings) |
| `npm run check:contrast` | PASS: 35/35 |
| `npm test` (unit) | PASS: 105/105 (21 new: gating matrix, learner question redaction, answer checks, automatic marks, rounding and pass boundary, deadline and grace) |
| `npm run test:integration` (Postgres 18 + SeaweedFS) | PASS: 82/82 (10 new, 3 of them for time limits) |
| `npm run build` | PASS |
| `npm run test:e2e` (3 viewports) | PASS: 89 passed, 5 skipped by design (keyboard journeys on mobile) |
| `npm audit --audit-level=high --omit=dev` | PASS: 0 high or critical; the same 4 moderate findings |
| gitleaks | Git history: no leaks. Directory scan: findings only in git-ignored `.env` and `apps/web/e2e/.auth/admin-credentials.json` |
| Docker image | Builds (602 MB; Sprint 4: 601 MB) |
| `npm run db:migrate` (your dev database) | Applied `0007` (one nullable column, one check, one partial index on `attempts`); no data changed |


**Integration tests cover:**

- Gating end to end: course pre → module pre → module post → course post, with module locks and the locked file answering 404, then 302 once open. A draft-only assessment is hidden. Starting a locked assessment gives 409.
- Starting twice at once makes one attempt. Learner responses contain no `isCorrect` or `rubric`, and true/false questions carry no answer.
- Answers of the wrong format or with unknown options give 422; another version's question gives 404; clearing an answer works; answers survive leaving and returning.
- Another learner's attempt is 404 for saving and submitting.
- Submit once: the second submit returns the same result and writes no second audit event. Saving after submit gives 409; a further start gives 409 `no-attempts-left`.
- As the runtime role, direct SQL cannot change responses after submission, update grades, delete attempts, change results, or move an attempt back to in progress.
- Deactivated course: the state is closed, and saving and submitting give 409. Withdrawn enrolment: 404.
- Descriptive grading: the queue, the answer key shown to the Admin, marks above the maximum (422 at `/grades/0/awardedMarks`), regrading an automatic answer (422), and a second grading (409). Result 6/7 = 85.71 %, passed, released at once and visible to the learner.
- Held results (a Sprint 4 version): hidden from the learner until released; releasing twice audits once.
- Grants: refused while an attempt remains (409); one grant allows exactly one more attempt; attempt 1 stays on version 1 after republishing, and attempt 2 runs on version 2.
- Time limits: the deadline is set at start; a save within 15 s after it is accepted, later ones get 409 `time-up` and the attempt is submitted at the deadline (audited with no user) and graded; the minute job and opening the course page submit overdue attempts; an older version without a limit stays untimed; publishing needs a limit; 0 and 481 minutes are refused; new versions carry the limit.
- Roles: learners get 403 on the Admin routes, Admins 403 on learner routes, anonymous requests 401, and a learner not enrolled 404.

**E2E covers (desktop, tablet, phone):**

- Fixed in all forms: correcting a field error and then clicking the button below it now submits. Before, the error line disappeared on blur and the button moved up under the pointer. The error now keeps its space, hidden, until the press is released (`TextField.tsx`, `Field.module.css`, new `usePointerPressed.ts`). The builder test clicks Save after a refused value.

- The Admin is told to set a time limit before publishing; 481 minutes is refused at the field; 90 minutes shows as "1 hour 30 minutes". The learner sees the limit before starting and a countdown during the attempt. With the browser clock moved past the limit, the saved answer is submitted and the result shown (1 of 2 marks).

- A learner sees the module locked behind the course pre-assessment. They start it and answer by keyboard only (arrow keys and Space), see "All answers saved", reload and find their answers kept, then submit through the confirmation dialog by keyboard. Focus moves to the result: 1 of 2 marks, 50.00 %, passed. The module content and the course post-assessment are then open.
- A learner submits a descriptive answer. The Admin grades it from the Grading page; a too-high mark is refused at the field. The learner then sees 4 of 5 (80.00 %). The Admin allows another attempt from the builder, and the learner sees "New attempt available".
- axe and horizontal-scroll checks on every new screen and dialog.

**Visual check:** screenshots of the course page (locked and open), the attempt, the submit dialog, the result, the grading screen and the builder's Attempts section, at desktop and phone sizes. They were taken through a temporary copy of the E2E spec against the isolated E2E database; the copy was deleted afterwards. Your local dev data was not touched, apart from applying migration `0006` (five new tables, two enum types, three triggers, one unique constraint on `assessment_versions`).

## Security, accessibility and performance notes

- **Answer keys:** learner endpoints build questions through one function that keeps only type, stem and option text (R-ASM-07). Questions are sent only with an attempt in progress. Admin comments are never sent to learners.
- **Authority:** marks and pass/fail come only from the deterministic rules in `modules/attempts/rules.ts` (rule version `v1`, stored on every grade and result). Grades are insert-only for the app role; results can only gain a release time.
- **Concurrency:** starting locks the enrolment row; saving, submitting, grading and releasing lock the attempt row. The response trigger also locks the attempt, so no answer can land after submission.
- **Access:** every new route sits under the deny-by-default rule. A learner's attempt is looked up by id and learner, so someone else's attempt is 404.
- **Audit:** attempt started, submitted, graded, result released and attempt granted (identifiers and counts only, never answer or comment text). Saving an answer is not audited; responses keep `saved_at`.
- **Accessibility:** questions are native fieldsets with radios, checkboxes and labelled text boxes. The save status is a polite live region. The submit dialog states the unanswered count. Focus moves to the result after submitting. Statuses carry both text and an icon.
- **Bundles:** entry chunk about 159 kB gzipped (Sprint 4: about 157 kB). New routes: learner assessment 2.9 kB, grading screen 2.5 kB, grading queue 0.9 kB gzipped.
- **Performance:** the course page and resource links now compute the learner's progress (five small indexed queries per request). The grading queue is not paginated (marked in code).

## Files changed

- **Contracts:** `attempts.ts` (new: learner questions, answers, attempts, results, Admin grading); `assessments.ts` (result release `HELD_UNTIL_RELEASED | AFTER_GRADING`, new default `AFTER_GRADING`); `courses.ts` (module locks and assessments on the learner course); `index.ts`.
- **API:**
  - Schema `db/schema/attempts.ts` (new); `db/schema/assessments.ts` (unique `(id, assessment_id)` for the composite key); migration `drizzle/0006_attempts.sql`, hand-edited: constraint order and the three triggers.
  - Migration `drizzle/0007_attempt_deadlines.sql` (time limits: `attempts.deadline_at`, check, partial index).
  - `db/migrate.ts` (`response_grades` and `attempt_grants` insert-only); `jobs/queues.ts` and `worker.ts` (`attempts.expire-overdue`, every minute).
  - `modules/attempts/{rules,service,routes}.ts` and `rules.test.ts` (new); `courses/delivery.ts` (locks, assessments, 404 for locked files); `app.ts`.
  - `test/attempts.test.ts` (new).
- **Web:**
  - Learner: `features/learning/LearnerAssessmentPage.tsx` and `labels.ts` (new); course page with assessments and locked modules; API calls; styles.
  - Admin: `features/grading/*` (new: Grading page, grading screen, Attempts section, API, labels); Grading in the Admin nav; builder rules text and Attempts section.
  - Shared: `QuestionView.tsx` (`QuestionInput` replaces the preview and serves learners too; `LearnerAnswer` for grading). Router.
  - E2E: `attempts.spec.ts` (new).
- **Docs:** `SPRINT_5_PLAN.md`; `DECISION_REGISTER.md` (D-02, D-03, D-04 and D-13 approved; D-41 note); `DATA_MODEL.md` (Sprint 5 tables, triggers and deviations); `TRACEABILITY.md` (R-ASM-01, 05, 06 and 07 done).

## Deviations from the plan

- Recorded in `DATA_MODEL.md`: no `submission_key` and no `SUBMITTED` or `VOID` status (submission is idempotent through the row lock and forward-only status); one grade per response with no regrading; `attempt_objective_results` deferred to Sprint 6; `attempt_grants` added.
- **Gating counts submissions, not scores**, as D-13 was answered. A failed pre-assessment still opens the content.
- **In-progress attempts on a closed course stay in progress** when untimed. If a course is deactivated, a learner is withdrawn, or an assessment is removed mid-attempt, the learner can no longer submit. A timed attempt is still submitted by the server at its deadline, so it is graded and kept.
- **Time limits run on the clock from the start**, not on time spent on the page (time-on-task tracking is out of scope). A timed-out attempt is audited as `attempt.expired` with no user (the system), unless the learner's own page submitted it at zero (`attempt.submitted`). Either way the grading screen shows it was submitted when time ran out.
- **Admin comments are private.** Learners see marks, percentage and pass/fail only.

## Risks and decisions required

- **D-12** (how a resource counts as completed) and per-objective scoring are needed for Sprint 6.
- **D-37** antivirus, **D-28** region, **D-30** encryption at rest, **D-35** Admin MFA: before staging or production.
- **D-01** Functional Scope of Work document still not supplied.

## Next permitted step

Sprint 5 reaches `main` (merge or pull request, on the user's go-ahead) and CI passes on GitHub. Sprint 6 (performance analytics) starts only after that.
