# Sprint 4 — Assessment authoring and configuration (Plan)

Status: **IMPLEMENTED, awaiting review** (decisions in §6 answered 2026-12-04, all as recommended; results and deviations in `SPRINT_STATUS.md`).

## 1. Goal

Admins build the assessments for each course stage: course pre-assessment, optional module pre- and post-assessments, and the course post-assessment. Questions are tagged with the course's learning objectives. Each assessment has marks, a pass mark and a pre/post pairing rule. Admins also define the course's benchmarks and KRAs. Publishing freezes a version for good; later edits go into a new version. Learners take assessments from Sprint 5.

## 2. Dependencies

| Dependency                                       | State                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------ |
| Sprint 2 courses and modules                     | Done                                                                     |
| Sprint 3 enrolment                               | Done. Commit `d06a232` on `main`, CI green (run 47337275192, 2026-12-04) |
| D-06 formats and grading, D-14 benchmarks / KRAs | Approved (§6)                                                            |
| D-02, D-03, D-04 attempt, time and release rules | Still OPEN. Proposed defaults are stored read-only on each version (§6)  |
| D-13 sequencing                                  | Still OPEN. Not needed until Sprint 5                                    |

## 3. Stories and acceptance criteria

### S4.1 Learning objectives

- An Admin lists, adds, rewords, archives and reactivates a course's learning objectives. Each change is audited.
- An archived objective stays on questions that already use it. It cannot be added to new questions, and a draft that still uses it cannot be published.

### S4.2 Assessment stages

- The course's Assessments page shows every possible stage: the course pre-assessment, a pre- and a post-assessment for each live module, and the course post-assessment. Each stage shows its state: not set up, draft, published, or published with a newer draft.
- Each stage holds at most one live assessment; the database enforces this. A course stage has no module and a module stage always has one.
- An assessment that was never published can be removed (archived). A published one cannot.

### S4.3 Question formats (D-06)

| Format          | Authoring                                          | Grading (Sprints 5–6)                                            |
| --------------- | -------------------------------------------------- | ---------------------------------------------------------------- |
| Single choice   | 2–10 options, exactly one correct                  | Automatic, all-or-nothing                                        |
| Multiple select | 2–10 options, at least one correct                 | Automatic, all-or-nothing (exact set), no partial credit         |
| True or false   | The correct answer                                 | Automatic                                                        |
| Descriptive     | Optional rubric shown only to the Admin who grades | Graded by an Admin; the result stays `PENDING_REVIEW` until then |

- No negative marking. Each question carries 1–100 whole marks and maps to at least one learning objective.
- Formats are defined in one shared registry (`packages/contracts/src/assessments.ts`) used by the API, the editor and the preview. Adding a format means adding its schema, editor and renderer.
- Admins preview an assessment as learners will see it, without the answers.

### S4.4 Building an assessment

- Within a draft version an Admin adds, edits, reorders and removes questions, and sets the pass mark (1–100 %).
- Every version records the policy in force for D-02, D-03 and D-04: one attempt (an Admin may grant another; the latest graded attempt counts), no time limit, results held until an Admin releases them, correct answers never shown. The builder shows it read-only.
- A post-assessment whose stage has a pre-assessment has a pairing mode:
  - **Same questions:** "Copy questions from the pre-assessment" replaces the draft's questions with copies of the published pre-assessment's questions. At publish time the two sets must match: same questions, content, marks and objectives, in any order.
  - **Equivalent objectives (default):** at publish time the post-assessment must cover every objective the pre-assessment covers.

### S4.5 Versioning and publishing

- Publishing checks:
  - a pass mark is set;
  - there is at least one question;
  - no question uses an archived objective;
  - a module stage's module is still live;
  - the post-assessment pairing rules above hold;
  - the pre-assessment is published before a paired post-assessment.
- The builder lists outstanding problems before the Admin publishes.
- Publishing makes the draft the current version and marks the previous published version `SUPERSEDED`.
- A published or superseded version, its questions and their objective links cannot be changed or deleted. A database trigger enforces this as well as the service, so attempts taken in Sprint 5 always point at exactly what the learner saw.
- "Create new version" copies the current published version into a new draft. Questions keep their question id, so a question can be followed across versions and between pre and post. Version history is listed.

### S4.6 Benchmarks and KRAs (D-14)

- An Admin defines course rules of the form `metric ≥ threshold` (whole numbers, 0–100):
  - **Post-assessment score %:** for the course post-assessment, or for a module's post-assessment.
  - **Improvement:** post score minus pre score, in percentage points, at course or module level.
  - **Objective score %:** the learner's score on one learning objective.
- A rule can be flagged as a KRA. Rules can be edited, archived and reactivated, and every change is audited.
- Rules are evaluated in Sprint 6, which also documents the formulas and rounding. Editing a rule after its first evaluation will create a new row (Sprint 6).

## 4. Technical approach

- **Migration `0005_assessments`:**
  - Tables `learning_objectives`, `assessments`, `assessment_versions`, `assessment_items`, `assessment_item_objectives` and `benchmarks`.
  - Partial unique indexes: one live assessment per stage, one draft and one published version per assessment.
  - Immutability triggers on versions, items and item objectives.
- **Deviations from the Sprint 0 data model:**
  - Questions live on the assessment items of a version, with no separate `questions`/`question_versions` bank. Each item carries a stable `question_id` instead, used when copying versions and for same-question pairing.
  - The pairing mode is stored on the post-assessment version instead of an `assessment_pairings` table, because a stage's counterpart is always the matching pre/post stage.
  - Benchmarks drop `operator` (always ≥) and `supersedes_id` (added in Sprint 6 when evaluations exist).
  - Draft questions are deleted for real: they have no history. Published ones never are.
- **API:**
  - Objectives: `GET/POST /admin/courses/:id/objectives`, `PUT /admin/objectives/:id`, `POST /admin/objectives/:id/{archive,reactivate}`.
  - Assessments: `GET/POST /admin/courses/:id/assessments`, `GET/PUT /admin/assessments/:id`, `POST /admin/assessments/:id/{archive,versions,publish,copy-pre-questions,items}`, `PUT /admin/assessments/:id/draft`.
  - Questions: `PUT/DELETE /admin/assessment-items/:id`, `POST /admin/assessment-items/:id/move`.
  - Benchmarks: `GET/POST /admin/courses/:id/benchmarks`, `PUT /admin/benchmarks/:id`, `POST /admin/benchmarks/:id/{archive,reactivate}`.
- **Concurrency:** every change to an assessment locks its row `FOR UPDATE`. Objectives used by a question are locked `FOR SHARE`.
- **Web:**
  - A course Assessments page (stages, objectives, benchmarks), linked from the course editor.
  - An assessment builder page with a question dialog that has one editor per format, a learner-view preview, a publish checklist and version history.

## 5. Test plan

- **Unit:**
  - Each format's validation (option counts, correct-answer rules, unique option ids).
  - Benchmark rule shape.
  - The publish checks, including both pairing modes.
- **Integration (real Postgres):**
  - Objectives create, archive and reactivate, with audit.
  - One assessment per stage.
  - The draft question lifecycle.
  - Publish and validation errors.
  - New version copies questions.
  - Superseding.
  - The trigger rejects direct SQL updates and deletes on published versions and their items.
  - Copy-from-pre and both pairing modes.
  - Benchmarks.
  - The role matrix for every new route; learners get 403.
- **E2E (desktop, tablet, mobile; axe; no horizontal scroll):**
  - Add objectives.
  - Set up the course pre-assessment with one question of each format.
  - Preview, then publish.
  - Create a new version.
  - Set up a paired post-assessment by copying questions, then publish.
  - Add a KRA benchmark.
  - Keyboard-only question authoring.

## 6. Decisions (answered 2026-12-04)

| Ref  | Question                                 | Answer                                                                                       |
| ---- | ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| D-06 | Question formats and grading             | Auto + descriptive (as §S4.3)                                                                |
| D-14 | Benchmarks and KRAs                      | Threshold rules configured now (as §S4.6), evaluated in Sprint 6                             |
| D-40 | Objectives and pairing                   | Course-level objectives; every question maps to ≥1; pairing modes as §S4.4                   |
| D-41 | Attempt, time and release rules to store | Proposed D-02/D-03/D-04 defaults stored read-only on each version; those decisions stay OPEN |
