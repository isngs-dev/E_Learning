# Sprint 5 — Learner assessment experience (Plan)

Status: **IMPLEMENTED, awaiting review** (decisions in §6 answered 2026-12-04). Results and deviations: `SPRINT_STATUS.md`.

## 1. Goal

Learners take the published assessments of their courses in the agreed order. Answers are saved as they go, and the server takes each submission exactly once. Automatic formats are graded at submission; descriptive answers are graded by an Admin. Learners see results as the release rule allows, never the correct answers.

## 2. Dependencies

| Dependency                                   | State                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| Sprint 4 authoring, versions, immutability   | Done. Commit `b38c311` on `main`, CI green (run 47346421482, 2026-12-04) |
| D-02 attempts, D-03 time, D-04 release, D-13 | Approved (§6)                                                            |
| D-12 resource completion                     | Not needed: gating uses assessment submissions only                      |

## 3. Stories and acceptance criteria

### S5.1 Gating (D-13)

- A course's module content opens only after the learner submits the course pre-assessment, if one is published.
- A module with a published pre-assessment opens (content and post-assessment) only after that pre-assessment is submitted.
- Modules can be done in any order.
- The course post-assessment opens after every published module post-assessment is submitted, and after the course pre-assessment.
- Locked content is enforced by the server: locked modules come without topics or resources, and their files answer 404. The learner sees why a module or assessment is locked.
- Only assessments with a published version are shown to learners.

### S5.2 Taking an assessment

- A learner starts an attempt on the current published version. The attempt stays on that version even if a newer one is published.
- Questions are shown without correct answers, rubrics or answer keys (R-ASM-07).
- Each answer is saved to the server as it is given, with a visible save status. Leaving and returning continues the same attempt. Each assessment has a time limit set by the Admin; a countdown is shown, and when it runs out the saved answers are submitted (D-03, revised).
- Submitting asks for confirmation and states how many questions are unanswered. Submission is accepted once; repeating it changes nothing.
- No new attempt on a deactivated course or withdrawn enrolment.

### S5.3 Attempts (D-02)

- One attempt per assessment, across versions. An Admin can allow one more attempt for a learner whose attempts are used up; each grant is audited.
- The latest graded attempt is the score of record. Earlier attempts are kept.

### S5.4 Grading and results (D-04, D-06)

- At submission, automatic formats are graded deterministically: all-or-nothing, unanswered = 0. A blank descriptive answer gets 0 automatically.
- An attempt with an answered descriptive question is `PENDING_REVIEW` until an Admin grades every such answer (0 to the question's marks, optional comment). Grades are append-only.
- When every answer is graded, the result is calculated:
  - `percentage` = marks ÷ maximum × 100, rounded half up to 2 decimals.
  - `passed` = marks × 100 ≥ pass mark × maximum (exact integer comparison, no rounding).
- Release follows the version's policy:
  - Versions published from Sprint 5 use `AFTER_GRADING`: the result shows as soon as the attempt is fully graded, so at once for automatic-only assessments.
  - Versions published in Sprint 4 recorded `HELD_UNTIL_RELEASED` (D-41) and need an Admin to release each result.
- Learners see marks, percentage and pass/fail, never the correct answers.

### S5.5 Admin grading and attempts

- A Grading page lists attempts waiting for review, oldest first.
- The grading screen shows each question with the learner's answer, the answer key or rubric, and the automatic marks.
- Each assessment's builder lists its attempts (learner, version, status, score, released) with actions: grade, release, allow another attempt.

## 4. Technical approach

- **Migration `0006_attempts`:**
  - `attempts`: `assessment_id` plus `assessment_version_id`, with a composite foreign key so the version belongs to the assessment. One in-progress attempt per enrolment and assessment; unique attempt number.
  - `attempt_grants`, `responses` (unique per attempt and item), `response_grades` (append-only for the app role), `attempt_results` (unique per attempt).
  - Triggers:
    - Responses change only while their attempt is `IN_PROGRESS` and only for items of the attempt's version.
    - Attempts move only forward (`IN_PROGRESS` → `PENDING_REVIEW` → `GRADED`).
    - Results never change except setting `released_at` once.
- **Policy:** `resultRelease` becomes `HELD_UNTIL_RELEASED | AFTER_GRADING`; new versions get `AFTER_GRADING`. Stored policies are never rewritten.
- **Pure, unit-tested modules:** gating, answer validation, automatic grading, result calculation.
- **Concurrency:**
  - Starting locks the enrolment row, so two starts cannot create two attempts.
  - Saving and submitting lock the attempt row.
  - Grading locks the attempt row.
- **API:**
  - Learner: `GET /learner/courses/:id` (adds assessments and module locks), `GET /learner/assessments/:id`, `POST /learner/assessments/:id/attempts`, `PUT /learner/attempts/:id/responses/:itemId`, `POST /learner/attempts/:id/submit`.
  - Admin: `GET /admin/grading`, `GET /admin/attempts/:id`, `POST /admin/attempts/:id/grades`, `POST /admin/attempts/:id/release`, `GET /admin/assessments/:id/attempts`, `POST /admin/assessments/:id/attempt-grants`.
- **Web:**
  - Learner: assessments on the course page, with locked modules; an assessment page (start, answer with autosave, submit, result).
  - Admin: Grading page and grading screen; Attempts section on the builder.
  - One question renderer shared by the Admin preview and learners.

## 5. Test plan

- **Unit:** gating matrix; answer validation per format; automatic grading; percentage rounding and pass boundary.
- **Integration (real Postgres):**
  - Gating and file 404s for locked modules.
  - Start is idempotent; concurrent starts make one attempt.
  - Autosave, and answers checked against the item.
  - Redaction: no answer keys in learner responses.
  - Submit once, grading, results and release per policy.
  - Grade and release by an Admin; the attempt grant allows exactly one more attempt.
  - Attempts stay on their version after republish.
  - Triggers reject edits after submission and any change to grades and results.
  - Withdrawn or deactivated refusals.
  - Role matrix and learner isolation (another learner's attempt is 404).
- **E2E (3 viewports, axe):**
  - The full learner journey: course pre-assessment unlocks content, then module post, then course post with a result.
  - Admin grades a descriptive answer and the learner sees the result.
  - An Admin allows another attempt.
  - Keyboard-only answering.

## 6. Decisions (answered 2026-12-04)

| Ref  | Question       | Answer                                                                                                                                                   |
| ---- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-02 | Attempts       | One per assessment; an Admin may grant another (audited); the latest graded attempt counts                                                               |
| D-03 | Time limit     | Revised the same day: set per assessment by the Admin (1–480 minutes, required to publish); at expiry the saved answers are submitted; new versions only |
| D-04 | Result release | Immediate when fully graded (automatic-only assessments at once; with descriptive questions after grading); correct answers never shown                  |
| D-13 | Sequencing     | Pre-assessments gate content; modules in any order; course post after every module post                                                                  |

## 7. Added after approval: time limits (2026-12-04)

Requested after the sprint was implemented; D-03 was revised.

- **Admin:** the builder's "Scoring and rules" has a required "Time limit (minutes)", 1–480. A draft can't be published without one. A new version starts with the previous version's limit. Published versions are not changed.
- **Learner:** the start panel states the limit. During the attempt a countdown stays in view and announces when 5 minutes and 1 minute are left. When it reaches zero, waiting answers are sent and the attempt is submitted; the result shows as for any submission.
- **Server:** the deadline is fixed at start (`deadline_at`). Saves are refused with `409 time-up` more than 15 seconds after it, and that refusal submits the attempt. A background job every minute, and each visit to the learner's course or assessment page, submits overdue attempts at their deadline even if the learner closed the tab. These are audited as `attempt.expired` by the system.
- **Admin review:** the grading screen shows the limit and "Submitted automatically when time ran out".
- **Tests:** unit (deadline, seconds left, grace); integration (deadline at start, save within grace, refusal and expiry after it, sweep and page-visit expiry, untimed older versions unaffected, publish blocked without a limit, 0 and 481 refused); E2E (setting the limit in the builder, the countdown, and automatic submission when the clock runs out, at 3 viewports).
