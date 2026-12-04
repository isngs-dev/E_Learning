# Sprint Status

## Current sprint

**Sprint 4: Assessment authoring and configuration** (branch `sprint-4/assessments`). Status: **IMPLEMENTED, awaiting review.** All local exit gates pass (below). Not yet committed or pushed; CI has not run on this sprint.

Plan, stories and acceptance criteria: `docs/sprints/SPRINT_4_PLAN.md`. Decisions approved 2026-12-04, all as recommended:

- D-06: auto-graded single choice, multiple select and true/false; descriptive answers graded by an Admin with an optional rubric. No partial credit, no negative marking.
- D-14: benchmarks and KRAs are `metric ≥ threshold` rules, configured now and evaluated in Sprint 6.
- D-40: course-level learning objectives; every question maps to at least one; pairing modes "same questions" and "equivalent objectives".
- D-41: the proposed D-02/D-03/D-04 defaults are stored read-only on every version. D-02, D-03 and D-04 themselves stay OPEN.

## Previous sprints

- **Sprint 3: Learner management and enrolment.** CLOSED. Commit `d06a232` on `main`, CI green (run 47337275192, 2026-12-04). Its full record is in that commit's `SPRINT_STATUS.md`.
- **Sprint 2: Course, curriculum and content.** CLOSED. Commit `ebb34c9`, CI green (run 47319546641).
- **Sprint 1: Application shell and identity.** CLOSED. Commit `56178be`, CI green (run 47295007699).
- **Sprint 0: Foundations.** CLOSED. Commit `0ff6f47`, CI green (run 47283977695).

## Stories

| Story | State | Evidence |
| ----- | ----- | -------- |
| S4.1 Learning objectives | Done | Course Assessments page: add, reword, archive, reactivate. Archived objectives stay on existing questions, cannot be chosen for new ones, and block publishing a draft that still uses them. All changes audited |
| S4.2 Assessment stages | Done | The page lists the course pre-assessment, a pre and post slot per live module, and the course post-assessment, each with its state. One live assessment per stage (partial unique indexes; a clash gives 409). Never-published assessments can be removed (archived); published ones cannot |
| S4.3 Question formats | Done | Single choice (2–10 options, exactly one correct), multiple select (at least one correct), true/false, descriptive (optional rubric). One registry in `packages/contracts/src/assessments.ts` drives API validation, the editor and the renderers. Whole marks 1–100. Learner-view preview without answers |
| S4.4 Building an assessment | Done | Add, edit, reorder and remove draft questions; pass mark 1–100 %. Fixed attempt, time-limit and release rules shown read-only and stored on each version. Post-assessments choose "same questions" (with "Copy questions from pre-assessment") or "equivalent objectives" (default) |
| S4.5 Versioning and publishing | Done | A checklist lists what blocks publishing; publish returns the same problems as a 422. Publishing supersedes the previous version. "Create new version" copies everything, keeping question ids. Database triggers reject any change to published or superseded versions, their questions and their objective links. Version history table |
| S4.6 Benchmarks and KRAs | Done | Rules: post-assessment score (course or module), pre→post improvement in percentage points (course or module), objective score; whole-number thresholds 0–100; KRA flag. Edit, archive, reactivate; all audited. Evaluation is Sprint 6 |

## Tests and results (run 2026-12-04, local, Windows 11)

| Command | Result |
| ------- | ------ |
| `npm run format:check` | PASS |
| `npm run typecheck` | PASS (contracts, API, web) |
| `npm run lint` | PASS (0 warnings) |
| `npm run check:contrast` | PASS: 35/35 |
| `npm test` (unit) | PASS: 84/84 (15 new: format registry and benchmark rule shapes, publish checks including both pairing modes) |
| `npm run test:integration` (Postgres 18.7 + SeaweedFS) | PASS: 72/72 (11 new) |
| `npm run build` | PASS |
| `npm run test:e2e` (3 viewports) | PASS: 80 passed, 5 skipped by design (keyboard journeys on mobile) |
| `npm audit --audit-level=high` | PASS: 0 high or critical; the same 4 moderate dev-only findings |
| gitleaks (directory scan) | Findings only in git-ignored files: `.env` and the per-run E2E credentials file `apps/web/e2e/.auth/admin-credentials.json`. Committed source is clean |
| Docker image | Builds (601 MB, unchanged) |

**Integration tests cover:**

- Objectives: add, reword (trimmed), archive and reactivate, with audit; blank refused; unknown course 404.
- Stages: one live assessment per stage; module stages need a module of the same course; course stages refuse a module; removing an unpublished assessment frees the stage; a published one cannot be removed.
- Every format stored; seven kinds of invalid question refused (400); objectives from another course or archived refused (422); marks and empty objective lists refused.
- Draft questions edited (question id kept), moved and removed (positions renumbered), with audit.
- Publishing: blocked without a pass mark or questions, and with an archived objective; published content returns 409 on add, edit, remove and settings; a new version copies questions with the same question ids; a second draft is refused; republishing supersedes v1.
- Direct SQL as the runtime role cannot update or delete a published version, update, delete or insert its questions, delete its objective links, change other columns while superseding, or move it back to draft.
- Pairing: the pre-assessment must be published first; copy-from-pre; changing a copied question blocks "same questions"; "equivalent objectives" names the missing objective.
- Benchmarks: each metric; invalid combinations (400) and another course's module (422); edit, archive, list, audit.
- Access: learners get 403 and anonymous requests 401 on every new route family, and nothing changes.

**E2E covers:**

- An Admin opens Assessments from the course editor, adds two objectives, sets up the course pre-assessment and adds one question of each format. The server's "exactly one correct option" rule is shown at the field.
- Pass mark, learner-view preview (no rubric or answers shown), publish, then a new version with the history table.
- A post-assessment copies the published pre-assessment's questions in "same questions" mode and publishes; a KRA benchmark is added.
- A true/false question written with the keyboard alone (desktop and tablet).
- axe accessibility checks and a horizontal-scroll check on every new screen and dialog at three viewports.

**Visual check:** screenshots of the Assessments page, the builder and the question dialog at desktop and phone sizes, taken through a temporary Playwright spec against the isolated E2E database. The spec was deleted afterwards. Your local dev data was not touched, apart from applying migration `0005` (six new tables, five enum types, three triggers).

## Bugs found and fixed during the sprint

- **DELETE requests carried a JSON content type with no body.** Fastify rejects that, so the best-effort cancel of an interrupted upload (Sprint 2) was very likely failing silently. The web client now sends a content type only with a body.
- **Two regions with the same name** on the builder (the Version history section and its scrollable table). The table now has its own caption, "Versions of this assessment".
- **Courses nav lost its highlight** inside the builder. The builder now lives under the course: `/admin/courses/:courseId/assessments/:assessmentId`.

## Security, accessibility and performance notes

- **Integrity:** published versions are frozen twice: the service refuses changes (409 `no-draft`), and triggers reject any direct SQL. Each change to an assessment locks its row; objectives used by a question are locked as shared, so they cannot be archived mid-request.
- **Security:** every new route is Admin-only under the deny-by-default rule and covered by tests. Learners cannot reach answer keys: there is no learner endpoint yet, and the Sprint 5 learner view must strip `isCorrect`, `answer` and `rubric` (R-ASM-07).
- **Audit:** every objective, assessment, question, publish, version and benchmark change is audited (identifiers only, never question text).
- **Accessibility:**
  - Option editors are a fieldset with a legend; each "correct" checkbox is named per option.
  - Errors on the option list and objectives use `role="alert"`.
  - Destructive actions use alert dialogs.
  - The preview uses native fieldsets, radios and checkboxes.
- **Bundles:**
  - The entry chunk is about 157 kB gzipped (Sprint 3: about 151 kB). The extra 5–6 kB is the new contract schemas, which the shared contracts barrel pulls into the entry chunk. The raw entry file has crossed Vite's 500 kB warning (514 kB).
  - The new pages load on their own routes: about 4 kB and 6 kB gzipped.

## Files changed

- **Contracts:** `assessments.ts` (new: format registry, objectives, assessments, versions, policy, benchmarks), `index.ts`.
- **API:**
  - Schema `db/schema/assessments.ts` (new) and migration `drizzle/0005_assessments.sql`, hand-edited to make the position unique deferrable and to add the triggers.
  - `modules/assessments/{service,routes,publish-check}.ts` (new); unit tests `publish-check.test.ts` and `formats.test.ts`.
  - `app.ts`; `courses/routes.ts` (`actorOf` exported).
  - `test/assessments.test.ts` (new).
- **Web:**
  - `features/assessments/*` (new: Assessments page, objectives and benchmarks sections, builder, question form, renderers, API, labels, styles).
  - Router; course editor "Assessments" link; `lib/api-client.ts` (`deleteJsonAs`, no content type without a body).
  - E2E: `assessments.spec.ts` (new).
- **Docs:**
  - `docs/sprints/SPRINT_4_PLAN.md` (new).
  - `DECISION_REGISTER.md` (D-06, D-14 approved; D-40, D-41 added; notes on D-02/03/04).
  - `DATA_MODEL.md` (Sprint 4 tables and deviations).
  - `TRACEABILITY.md` (R-ASM-02/03/04 done; R-ASM-01/05/06 and R-PRF-02 partial).

## Deviations from the plan

- Data model deviations are recorded in `DATA_MODEL.md`:
  - no separate question bank (questions live on version items, with a stable `question_id`);
  - the pairing mode is stored on the post-assessment version;
  - benchmarks have no `operator` or `supersedes_id` yet;
  - no question sections.
- **No discarding a draft version.** A draft of v2 or later cannot be discarded (it is harmless: learners use the published version). Add a "Discard draft" action if Admins ask.
- **Read-only older versions.** Older versions are listed with their counts, but their questions cannot be opened yet.
- **Removed modules.** Assessments of a removed module are kept but no longer listed. Publishing a draft whose module was removed is refused.
- **Pairing can drift.** Republishing a pre-assessment does not touch an already published "same questions" post-assessment. Its next draft must copy the questions again, and the publish check enforces this.

## Risks and decisions required

- **D-02, D-03, D-04** (attempts, time limits, result release) and **D-13** (sequencing) must be decided before or during Sprint 5. Today only their proposed defaults are recorded.
- **D-37** antivirus, **D-28** region, **D-30** encryption at rest, **D-35** Admin MFA: before staging or production.
- **D-01** Functional Scope of Work document still not supplied.
- **D-12** (how a resource counts as completed) is needed for Sprint 6.

## Next permitted step

The user reviews Sprint 4 and asks for a commit and push; CI must then pass on GitHub. Sprint 5 (learner assessment experience) starts only after that, and needs D-02, D-03, D-04 and D-13 answered or explicitly deferred.
