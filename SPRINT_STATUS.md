# Sprint Status

## Current sprint

**Sprint 6: Progress, scoring and benchmarks** (branch `sprint-6/performance-analytics`). Status: **IMPLEMENTED, awaiting review.** All local exit gates pass (below). Not yet committed or pushed; CI has not run on this sprint.

Plan, stories and acceptance criteria: `docs/sprints/SPRINT_6_PLAN.md`. Formulas and rounding: `docs/SCORING.md`. Decisions approved 2026-12-05:

- D-12: the learner marks a resource complete and can undo it; opening or downloading does not count.
- D-42: progress counts required resources marked complete and published assessments submitted, once each; whole percent rounded down.
- D-15: no improvement bands; the change in percentage points is shown signed.
- D-43: strong at 80% or more, weak below 60%, for every course.
- D-44: benchmark results are computed from the current rule; an edit is audited with the rule before and after.

## Exit criteria

| Criterion | State |
| --- | --- |
| Formula definitions and rounding rules documented | Done: `docs/SCORING.md` |
| Boundary cases and aggregate calculations tested | Done: 9 unit tests (boundaries at 59.99/60/79.99/80, exact versus rounded, signs, averages); course figures reconciled with the individual view in integration |
| No attendance or watch-time data collected | Done: only the time a learner marks a resource is stored; an integration test checks that opening a file stores nothing |

## Previous sprints

- **Sprint 5: Learner assessment experience.** CLOSED. Commit `a945b65` on `main`, CI green (run 47482602867, 2026-12-05). Its full record is in that commit's `SPRINT_STATUS.md`.
- **Sprint 4: Assessment authoring and configuration.** CLOSED. Commit `b38c311`, CI green.
- **Sprint 3: Learner management and enrolment.** CLOSED. Commit `d06a232`, CI green.
- **Sprint 2: Course, curriculum and content.** CLOSED. Commit `ebb34c9`, CI green.
- **Sprint 1: Application shell and identity.** CLOSED. Commit `56178be`, CI green.

## Stories

| Story | State | Evidence |
| --- | --- | --- |
| S6.1 Resource completion | Done | Each resource in an open module has a "Completed" checkbox the learner can undo. Repeating either way changes nothing. Locked module, other course or withdrawn enrolment: 404; deactivated course: 409 `course-closed` and the checkbox is disabled |
| S6.2 Progress | Done | "Your progress" on the learner's course page (text and bar) and per module. Optional resources, archived content and unverified files do not count |
| S6.3 Scoring and change | Done | Latest graded attempt per assessment; change for the course and each module with both results, signed, in points |
| S6.4 Objectives | Done | Pre and post objective scores pooled over the questions mapped to each objective; strong and weak labels |
| S6.5 Benchmarks and KRAs | Done | Met, not met, or not measured yet, per learner; counts per rule for the course |
| S6.6 Analytics services and Admin views | Done | `GET /admin/courses/:id/performance?batchId=` and `GET /admin/enrolments/:id/performance`. New Performance page (summary, batch filter, benchmarks, learner table) linked from the course, and a learner page (progress, pre/post change, results, objectives, benchmarks) |

## Tests and results (run 2026-12-05, local, Windows 11)

| Command | Result |
| --- | --- |
| `npm run format:check` | PASS on rerun. The gate run flagged one API file and the files inside a leftover session worktree in `.claude/worktrees/`; the file was formatted and `.claude/` is now ignored by Prettier and ESLint |
| `npm run typecheck` | PASS (contracts, API, web) |
| `npm run lint` | PASS (rerun after the ignore change) |
| `npm run check:contrast` | PASS: 35/35 |
| `npm test` (unit) | PASS: 114/114 (9 new) |
| `npm run test:integration` (Postgres 18 + SeaweedFS) | PASS: 84/84 (2 new journeys, plus the benchmark audit check) |
| `npm run build` | PASS |
| `npm run test:e2e` (3 viewports) | PASS: 92 passed, 5 skipped by design (keyboard journeys on mobile) |
| `npm audit --audit-level=high --omit=dev` | PASS: 0 high or critical; the same 4 moderate findings |
| gitleaks | Git history: no leaks |
| Docker image | Builds (602 MB, unchanged) |
| `npm run db:migrate` (your dev database) | Applied `0008` (one new table, `resource_completions`); no data changed |

**Integration tests cover:**

- Completion: locked module 404; opening the file stores nothing; mark and undo are repeatable; optional resources can be marked but do not count; stored columns are only enrolment, resource and time; not enrolled 404; Admin 403; deactivated course 409; withdrawn 404.
- Progress 0/3 → 1/3 (33%) after submitting → 2/3 (66%) after marking; module progress, and a module with nothing to count shows no percentage.
- Scores: pre 1/3 = 33.33%, post 2/3 = 66.67%, change +33.34; objectives pooled with strong and weak labels; a 67% post-score rule not met at 66.67% (exact comparison); an improvement rule met; a module rule with no module post-assessment not measured. After an extra attempt the latest graded one counts (100.00%, +66.67).
- Course view: the row matches the individual view; averages over learners with each figure; benchmark counts; batch filter; withdrawn learner left out; 401, 403, 404 and 400 for a bad batch id.
- Benchmark edit audited with the rule before and after.

**E2E covers (desktop, tablet, phone):** a learner's progress moves from 0% to 33% after the pre-assessment and to 66% after marking a resource by keyboard, and the mark survives a reload. The Admin opens Performance from the course, sees the learner's row and the benchmark counts, filters to an empty batch, then opens the learner after the post-assessment: +100.00 points, the objective strong, the KRA met. axe and horizontal-scroll checks on each screen.

**Visual check:** screenshots of the learner course page, course Performance and learner performance at desktop and phone sizes, through a temporary copy of the E2E spec against the isolated E2E database; the copy was deleted. One change followed: "0 of 0 with a result" now shows a dash.

## Security, accessibility and performance notes

- **Access:** the new Admin routes and the learner completion routes sit under the deny-by-default rule. Completion uses the same lookup as opening a file, so it only works for resources the learner can see.
- **Data collected:** only the time a learner marks a resource. No watch-time, time-on-task or attendance data.
- **Authority:** every figure comes from `modules/performance/rules.ts` and the Sprint 5 result rules; integer arithmetic and exact comparisons.
- **Accessibility:** the completion control is a labelled checkbox ("Completed: <title>"); progress has text as well as a native progress bar; tables have captions and scroll in a focusable region; statuses carry text and an icon.
- **Performance:** a course's figures are read in a fixed number of queries whatever the number of learners, then computed in memory (marked `ponytail:` in code: page or snapshot if load tests need it). New routes: course performance 1.8 kB, learner performance 1.9 kB gzipped; entry chunk about 160 kB gzipped.

## Files changed

- **Contracts:** `performance.ts` (new); `courses.ts` (progress, resource completion); `index.ts`.
- **API:**
  - Schema `db/schema/progress.ts` (new) and migration `drizzle/0008_resource_completions.sql`.
  - `modules/performance/{rules,service,routes}.ts` and `rules.test.ts` (new); `courses/delivery.ts` and `courses/routes.ts` (completion, progress on the learner course); `attempts/rules.ts` (shared assessment order); `assessments/service.ts` (benchmark edit audit); `app.ts`.
  - Tests: `test/attempts.test.ts` (progress, scores and course figures), `test/assessments.test.ts` (benchmark audit).
- **Web:** `features/performance/*` (new: two pages, API, labels, styles); learner course page progress and completion; `lib/api-client.ts` (`putJson` without a body schema); `assessments/labels.ts` (shared rule text); Performance link on the course; router; `e2e/attempts.spec.ts`.
- **Tooling:** `.prettierignore` and `eslint.config.js` ignore `.claude/`.
- **Docs:** `docs/SCORING.md` (new); `SPRINT_6_PLAN.md`; `DECISION_REGISTER.md` (D-12, D-15 approved; D-42 to D-44 added); `DATA_MODEL.md`; `TRACEABILITY.md` (R-PRG-01, R-PRF-01 to 03 done).

## Deviations from the plan

- No `benchmark_evaluations`, `supersedes_id` or `attempt_objective_results` tables (D-44, `DATA_MODEL.md`): figures are computed from records that cannot change.
- Progress counts **required** resources only; optional resources are by definition not required. Learners can still mark optional ones.
- Learner-facing results, strengths and course list progress are left to the Sprint 8 dashboards; the learner sees progress on the course page now.

## Risks and decisions required

- **Leftover worktree:** `.claude/worktrees/friendly-kalam-7519f3` (branch `claude/friendly-kalam-7519f3`) is still on disk after its session was archived. Everything in it is already in this branch. It can be removed with `git worktree remove`; not done without your say-so.
- **D-37** antivirus, **D-28** region, **D-30** encryption at rest, **D-35** Admin MFA: before staging or production.
- **D-05, D-19** AI review flow and provider: needed for Sprint 7.
- **D-01** Functional Scope of Work document still not supplied.

## Next permitted step

The user reviews Sprint 6 and asks for a commit and push; CI must then pass on GitHub. Sprint 7 (AI-assisted analysis) starts only after that, and needs D-05 and D-19.
