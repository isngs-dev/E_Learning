# Sprint 6 plan: progress, scoring and benchmarks

Status: **IMPLEMENTED** (branch `sprint-6/performance-analytics`, started 2026-12-05 after Sprint 5 CI passed on `main`). Results: `SPRINT_STATUS.md`.

## 1. Goal

Learners mark resources complete and see their progress. Admins see each learner's progress, pre/post change, strong and weak objectives and benchmark results, and the same figures across a course or batch. Every figure comes from deterministic, documented formulas (`docs/SCORING.md`).

| Dependency                                                                                       | State                                                      |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Sprint 5 attempts, grades and results                                                            | Done (`a945b65`, CI green)                                 |
| D-12 resource completion, progress formula, D-15 improvement labels, strong/weak rule (R-PRF-03) | Answered 2026-12-05 (§6)                                   |
| D-14 benchmark metrics                                                                           | Approved 2026-12-04; rules configured in Sprint 4          |
| Dashboards and learner-facing performance views                                                  | Sprint 8 (R-DSH-01, R-DSH-02); this sprint builds the data |

## 2. Stories and acceptance criteria

### S6.1 Resource completion (D-12)

- On the course page, each resource in an open module has "Mark as complete", which the learner can undo. Opening or downloading a resource records nothing.
- Only for a current enrolment on a published course and an open module; a deactivated course is read-only (409); anything else is 404.
- Only the time of marking is stored. No watch-time, time-on-task or attendance data.

### S6.2 Progress (R-PRG-01)

- Course progress = (required resources marked complete + published assessments submitted) ÷ (required resources + published assessments), as a whole percentage rounded down, so 100% means everything is done. Module progress uses the module's required resources and its pre- and post-assessments.
- Shown on the learner's course page (course and each module) and to Admins.
- Optional resources can be marked but do not count. Archived content and unverified files do not count.

### S6.3 Scoring and pre/post comparison (R-PRF-01)

- The latest graded attempt of each assessment counts (D-02).
- Change = post % − pre % in percentage points, 2 decimals, shown signed ("+18.00 points"), for the course and for each module with both a graded pre and post result. No band labels (D-15).

### S6.4 Objectives (R-PRF-03)

- Objective score = marks earned ÷ marks available on the questions mapped to the objective, pooled over the latest graded attempts of the course's post-assessments (module and course). A question mapped to two objectives counts fully in both. The same is shown for pre-assessments as the starting point.
- Strong when the score is 80% or more, weak when below 60%, otherwise neither (exact comparison, no rounding).

### S6.5 Benchmarks and KRAs (R-PRF-02, D-14)

- Each active benchmark is evaluated per learner: met when the value is at or above the threshold; "not measured yet" when its inputs are missing. Post score uses the module's or course's post-assessment; improvement uses the pre/post change; objective score uses S6.4.

### S6.6 Analytics services and Admin views

- `GET /admin/enrolments/:id/performance`: one learner's progress, results, change, objectives and benchmarks.
- `GET /admin/courses/:id/performance?batchId=`: one row per current enrolment, plus course figures: learners, average progress, average pre, post and change, post-assessment passes, and for each benchmark how many learners were measured and met it.
- Admin pages: course Performance (summary, batch filter, learner table) and a learner's performance in that course.
- Withdrawn enrolments are excluded. Admin views use all graded results, released or not.

## 3. Out of scope

Dashboards and charts (Sprint 8); learner-facing results and strengths views beyond progress (Sprint 8); AI analysis (Sprint 7); stored snapshot tables (only if load testing needs them); automatic enrolment completion.

## 4. Implementation

- **API:** migration `0008_resource_completions`; `modules/performance/{rules,service,routes}.ts`. One loader reads a course's facts in a fixed number of queries; pure functions compute every figure, so the individual and course views agree.
- **Contracts:** `performance.ts`; `courses.ts` gains progress and resource completion on the learner course.
- **Web:** course page progress and "Mark as complete"; `features/performance/` with the two Admin pages; a Performance link on the course editor.
- **Docs:** `docs/SCORING.md` with every formula and rounding rule; decision register; data model; traceability.

## 5. Test plan

- **Unit:** progress rounding and empty courses; percentage parsing and signed change; objective pooling with shared questions; strong/weak boundaries (59.99, 60, 79.99, 80); benchmark boundaries for each metric; averages and rounding.
- **Integration:** completion rules (locked module, deactivated course, withdrawn, another course's resource); progress counts; latest graded attempt wins after a grant; pre/post change; objective scores from manual and automatic grades; benchmark met and not measured; course aggregates and batch filter reconcile with the individual view; role matrix; nothing collected from opening a resource.
- **E2E (3 viewports, axe):** a learner marks resources complete and progress changes; an Admin opens course performance, filters by batch, and opens a learner's performance with change, objectives and benchmarks.

## 6. Decisions (answered 2026-12-05)

| Ref      | Question             | Answer                                                                                                    |
| -------- | -------------------- | --------------------------------------------------------------------------------------------------------- |
| D-12     | Resource completion  | The learner marks a resource complete and can undo it; opening or downloading does not count              |
| —        | Progress %           | Required resources and published assessments count once each; an assessment counts when submitted         |
| D-15     | Improvement labels   | Change in percentage points only; no bands                                                                |
| R-PRF-03 | Strong/weak          | Fixed for every course: strong at 80% or more, weak below 60%                                             |
| D-44     | Benchmark rule edits | Results use the current rule; the audit event records the rule before and after (asked during the sprint) |
