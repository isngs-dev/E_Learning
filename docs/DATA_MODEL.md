# Data Model (Proposed — Sprint 0)

Status: **PROPOSED**, pending approval. Tables are created incrementally by the sprint that first needs them, each through a reviewed SQL migration.

## 1. Conventions

- PostgreSQL 18. Table names `snake_case`, plural. Columns `snake_case`.
- Primary keys: `uuid` generated with PostgreSQL 18 `uuidv7()` (time-ordered, index-friendly, not guessable as sequential integers).
- Every table: `created_at timestamptz not null default now()`; mutable tables also `updated_at`.
- Status columns use PostgreSQL enums or `text` + `CHECK` constraint (chosen per table in migration review).
- **No hard deletes** of learner, attempt, result, certificate or audit data. Lifecycle is expressed with `status` (e.g. `ACTIVE` / `DEACTIVATED`). See D-21.
- Marks are stored as `numeric(8,2)`; percentages as `numeric(5,2)`. Never floating point. Rounding rules live in the scoring module (`docs/SCORING.md`, Sprint 6).
- Published assessment content is **immutable**: edits create a new version row. Attempts reference the exact version they were taken against.
- Single organisation per deployment (D-08): no tenant column.

## 2. Entity relationship overview

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ accounts : "credential (password hash)"
  users ||--o{ enrolments : "learner"
  users ||--o{ audit_events : "actor"

  batches ||--o{ enrolments : groups

  courses ||--o{ modules : contains
  modules ||--o{ topics : contains
  courses ||--o{ learning_objectives : defines
  courses ||--o{ learning_resources : has
  modules |o--o{ learning_resources : "placed in"
  topics  |o--o{ learning_resources : "placed in"
  learning_resources }o--|| file_objects : stores

  courses ||--o{ enrolments : has
  enrolments ||--o{ activity_completions : records

  courses ||--o{ assessments : has
  modules |o--o{ assessments : "module stage"
  assessments ||--o{ assessment_versions : versions
  assessment_versions ||--o{ assessment_items : contains
  assessment_items }o--o{ learning_objectives : "maps to"

  assessment_versions ||--o{ attempts : "taken against"
  enrolments ||--o{ attempts : has
  attempts ||--o{ responses : contains
  responses ||--o{ response_grades : "graded (append-only)"
  attempts ||--o| attempt_results : produces
  attempt_results ||--o{ attempt_objective_results : "per objective"

  courses ||--o{ benchmarks : configures
  benchmarks ||--o{ benchmark_evaluations : evaluated
  enrolments ||--o{ benchmark_evaluations : for

  attempts ||--o{ ai_analyses : "analysed by"
  ai_analyses ||--o{ ai_insights : yields

  certificate_templates ||--o{ course_certificate_settings : used
  courses ||--o| course_certificate_settings : has
  enrolments ||--o| certificates : earns
  certificates }o--|| file_objects : "PDF"
```

## 3. Tables by module

### Identity and audit (Sprint 1, implemented in migrations `0001_identity` and `0002_better_auth_core_schema`)

| Table               | Key columns                                                                                                                                       | Notes                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`             | `email` (citext, unique), `name`, `role` (`ADMIN`\|`LEARNER`), `status` (`INVITED`\|`ACTIVE`\|`DEACTIVATED`), `email_verified`, `last_sign_in_at` | Shared with Better Auth's user model. `INVITED` until the first password is set. `image` exists only for Better Auth's schema. Additional learner attributes pending D-10 |
| `sessions`          | `token` (unique), `user_id`, `expires_at`, `ip_address`, `user_agent`, `created_at`                                                               | Better Auth managed. Token stored as issued (see ADR 0004). Deleted on sign-out, password change/reset, deactivation, idle expiry and the 12-hour limit                   |
| `accounts`          | `user_id`, `provider_id` (`credential`), `account_id`, `password` (argon2id hash)                                                                 | Better Auth managed. OAuth token columns exist for Better Auth's schema and stay null (email + password only, D-16)                                                       |
| `password_tokens`   | `user_id`, `purpose` (`INVITATION`\|`PASSWORD_RESET`), `token_hash` (SHA-256, unique), `expires_at`, `used_at`                                    | Single-use links: invitation 72 h, reset 1 h. Purged 30 days after expiry or use                                                                                          |
| `verifications`     | `identifier`, `value`, `expires_at`                                                                                                               | Required by Better Auth's schema check; unused and empty                                                                                                                  |
| `rate_limits`       | `key` (pk), `count`, `window_started_at`                                                                                                          | Fixed-window counters shared by all API instances. Keys hold hashed emails, never clear-text. Purged after a day                                                          |
| `audit_events`      | `actor_user_id`, `action`, `entity_type`, `entity_id`, `metadata` (jsonb), `request_id`, `ip_address`, `occurred_at`                              | Append-only: the runtime role has `INSERT, SELECT` only (verified by test). Indexes `(entity_type, entity_id)`, `(actor_user_id, occurred_at)`, `(action, occurred_at)`   |
| `platform_settings` | `key` (pk), `value` (jsonb, schema-validated), `updated_by`                                                                                       | Not created yet: added with the first configurable policy that needs it (D-02..D-05, D-19 budget)                                                                         |

### Curriculum and content (Sprint 2, implemented in migration `0003_courses`)

| Table                | Key columns                                                                                                                                                                                                                                                    | Notes                                                                                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `courses`            | `code` (citext, unique), `title`, `summary`, `description` (plain text), `status` (`DRAFT`\|`PUBLISHED`\|`DEACTIVATED`), `published_at` (first publish), `created_by`                                                                                          | Publish checks: ≥1 module, every module ≥1 topic, every topic ≥1 resource, every file `AVAILABLE`. Assessment checks join in Sprint 4. Published stays editable (D-26) |
| `modules`            | `course_id`, `title`, `description`, `position`, `archived_at`                                                                                                                                                                                                 | `unique (course_id, position) DEFERRABLE INITIALLY DEFERRED`. Removal archives (position null, siblings renumbered); check `position_iff_live`                         |
| `topics`             | `module_id`, `title`, `description`, `position`, `archived_at`                                                                                                                                                                                                 | Same ordering and archive rules                                                                                                                                        |
| `file_objects`       | `storage_key` (random UUID, unique), `original_filename` (display only), `mime_type` (from the allowlisted extension, confirmed by signature), `size_bytes`, `status` (`QUARANTINED`\|`AVAILABLE`\|`REJECTED`), `rejection_reason`, `upload_id`, `uploaded_by` | Object at `quarantine/<key>` until verified, then `content/<key>`. Never served unless `AVAILABLE`. Unattached uploads older than 24 h are purged                      |
| `learning_resources` | `topic_id`, `file_object_id` (unique), `title`, `description`, `kind` (`VIDEO`\|`PDF`\|`DOCUMENT`), `is_required`, `position`, `archived_at`                                                                                                                   | Attached to a topic. Same ordering and archive rules. `is_required` feeds progress and certificate rules later                                                         |

Deviations from the Sprint 0 draft: resources belong to a topic only (no course- or module-level placement yet); no `sha256` (nothing uses it, and hashing would mean downloading every video); no `scan_status` until D-37 decides on antivirus; `learning_objectives` moves to Sprint 4, where questions first use it.

### Learners and enrolment (Sprint 3; `enrolments` created early in Sprint 2, D-36)

`enrolments` was created in migration `0003`; migration `0004_enrolment` adds `batches` and `enrolments.batch_id`. Learner pages show only courses with an `ACTIVE` or `COMPLETED` enrolment whose course is `PUBLISHED` or `DEACTIVATED`. Enrolment rows are never deleted: withdrawal sets `WITHDRAWN` and re-assignment restores the same row (D-38). New enrolments need a `PUBLISHED` course, a learner who is not deactivated (invited learners may be enrolled) and, if given, an active batch. `COMPLETED` is set by the progress engine (Sprint 6).

| Table                  | Key columns                                                                                                                         | Notes                                                                                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `batches`              | `name` (citext, unique regardless of case), `description`, `archived_at`                                                            | A named learner cohort (D-09). Archived, never deleted: stays on existing enrolments, not offered for new ones. No `code` column (deviation: the name is the identifier) |
| `enrolments`           | `course_id`, `learner_id`, `batch_id?`, `status` (`ACTIVE`\|`COMPLETED`\|`WITHDRAWN`), `enrolled_by`, `enrolled_at`, `completed_at` | `unique (course_id, learner_id)` prevents duplicates. Index `(learner_id, status)`                                                                                       |
| `activity_completions` | `enrolment_id`, `resource_id`, `completed_at`, `source` (`LEARNER_MARKED`)                                                          | `unique (enrolment_id, resource_id)`. No time, duration or view counts stored                                                                                            |

### Assessments (Sprints 4–5)

Sprint 4 deviations from the Sprint 0 draft: questions live on the items of a version (no separate `questions`/`question_versions` bank); `question_id` follows a question across versions and pre/post copies. The pairing mode sits on the post-assessment version instead of an `assessment_pairings` table, because a stage's counterpart is always the matching pre/post stage. Draft items are deleted for real (they have no history); published ones never are. No `section_title` yet.

| Table                        | Key columns                                                                                                                                                                                                                                                                                                    | Notes                                                                                                                                                                                                                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `learning_objectives`        | `course_id`, `statement`, `archived_at` (archived, never deleted)                                                                                                                                                                                                                                              |
| `assessments`                | `course_id`, `module_id?` (set iff a module stage), `stage` (`COURSE_PRE`\|`MODULE_PRE`\|`MODULE_POST`\|`COURSE_POST`), `title`, `created_by`, `archived_at`; one live assessment per stage (partial unique indexes)                                                                                           |
| `assessment_versions`        | `assessment_id`, `version_no`, `status` (`DRAFT`\|`PUBLISHED`\|`SUPERSEDED`; at most one draft and one published), `pass_mark_percent` (1–100), `pairing_mode?` (`SAME_QUESTIONS`\|`EQUIVALENT_OBJECTIVES`, post stages only), `policy` (jsonb: D-02/D-03/D-04 rules in force), `published_at`, `published_by` |
| `assessment_items`           | `assessment_version_id`, `question_id` (stable across versions and pre/post copies), `position`, `type`, `content` (jsonb validated by the shared format registry: stem, options and answer key, or rubric), `marks` (1–100)                                                                                   |
| `assessment_item_objectives` | `item_id`, `objective_id`                                                                                                                                                                                                                                                                                      |
| `attempts`                   | `assessment_id`, `assessment_version_id` (composite FK keeps the version inside the assessment), `enrolment_id`, `learner_id`, `attempt_no`, `status` (`IN_PROGRESS`\|`PENDING_REVIEW`\|`GRADED`), `started_at`, `deadline_at` (null when the version has no time limit), `submitted_at`, `updated_at`         | `unique (enrolment_id, assessment_id, attempt_no)`; one `IN_PROGRESS` per enrolment and assessment (partial unique); check `deadline_at > started_at`; partial index on `deadline_at` for in-progress attempts (the expiry sweep); trigger: never deleted, status only moves forward |
| `attempt_grants`             | `enrolment_id`, `assessment_id`, `granted_by`, `created_at`                                                                                                                                                                                                                                                    | One row per extra attempt (D-02). Insert-only for the app role                                                                                                                                                                                                                       |
| `responses`                  | `attempt_id`, `assessment_item_id`, `answer` (jsonb, null when unanswered), `saved_at`                                                                                                                                                                                                                         | `unique (attempt_id, assessment_item_id)`; trigger: changes only while the attempt is `IN_PROGRESS`, and only for items of the attempt's version                                                                                                                                     |
| `response_grades`            | `response_id` (unique), `method` (`AUTO`\|`MANUAL`), `awarded_marks` (0..`max_marks`), `max_marks`, `grader_id` (set iff `MANUAL`), `comment`, `rule_version`, `graded_at`                                                                                                                                     | Insert-only for the app role: one grade per response, no regrading yet                                                                                                                                                                                                               |
| `attempt_results`            | `attempt_id` (unique), `raw_marks`, `max_marks`, `percentage` (numeric 5,2, half up), `passed`, `rule_version`, `calculated_at`, `released_at?`                                                                                                                                                                | Written only by the deterministic engine when every response is graded; trigger: only `released_at` may be set, once                                                                                                                                                                 |

Sprint 5 deviations from the Sprint 0 draft:

- Submission is idempotent through the attempt row lock and the forward-only status, so there is no `submission_key` and no separate `SUBMITTED` status. `VOID` is not used yet.
- One grade per response with no `superseded_by` or `rubric_scores`: regrading is not in scope. A regrade would add a superseding row.
- `attempt_objective_results` was deferred to Sprint 6, which computes objective scores on read instead (see Performance).
- `attempt_grants` is new: the allowed attempts are `1 + grants` (D-02).
- `deadline_at` (migration 0007, D-03 revised) is fixed at start from the version's `policy.timeLimitMinutes`. Whether an attempt timed out is derived (`submitted_at >= deadline_at`), not stored.

### Performance (Sprint 6)

| Table                  | Key columns                                                                                                                                                                                              | Notes                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `benchmarks`           | `course_id`, `name`, `is_kra`, `metric` (`POST_SCORE`\|`IMPROVEMENT`\|`OBJECTIVE_SCORE`), `module_id?`, `objective_id?` (iff `OBJECTIVE_SCORE`), `threshold` (0–100), `archived_at`; created in Sprint 4 | Edited in place; the audit event keeps the rule before and after (D-44)              |
| `resource_completions` | `enrolment_id`, `resource_id`, `completed_at`                                                                                                                                                            | `unique (enrolment_id, resource_id)`; undoing deletes the row (D-12). Migration 0008 |

Sprint 6 deviations from the Sprint 0 draft:

- No `benchmark_evaluations`, `supersedes_id` or `attempt_objective_results`. Benchmark results, objective scores and changes are computed when read from `attempt_results`, `response_grades` and `assessment_item_objectives`, which cannot change, so the same inputs always give the same figures (`docs/SCORING.md`). The performance module reads a course in a fixed number of queries.

Pre/post deltas and improvement levels are **computed** by the performance module from `attempt_results`; a materialised snapshot table is added only if load testing shows it is needed.

### AI (Sprint 7)

| Table         | Key columns                                                                                                                                                                                                                                                                                                                                                                           | Notes                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `ai_analyses` | `subject_type`, `subject_id`, `learner_id?`, `status` (`QUEUED`\|`RUNNING`\|`SUCCEEDED`\|`FAILED`\|`INVALID_OUTPUT`), `provider`, `model`, `prompt_version`, `input_hash`, `input_tokens`, `output_tokens`, `estimated_cost_micros`, `output` (jsonb, schema-validated), `error_code`, `visibility` (`ADMIN_ONLY`\|`PENDING_REVIEW`\|`LEARNER_VISIBLE`), `reviewed_by`, `reviewed_at` | Provenance + cost control                                |
| `ai_insights` | `analysis_id`, `kind` (`STRENGTH`\|`WEAKNESS`\|`KNOWLEDGE_GAP`\|`RECOMMENDATION`), `objective_id?`, `topic_id?`, `text`, `priority`                                                                                                                                                                                                                                                   | Normalised for dashboard queries; rendered as plain text |

### Certificates (Sprint 8)

| Table                         | Key columns                                                                                                                                                                                                                                                                       | Notes                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `certificate_templates`       | `name`, `version`, `layout` (jsonb), `background_file_id?`, `status`                                                                                                                                                                                                              |                                                                   |
| `course_certificate_settings` | `course_id` (pk), `template_id`, `criteria` (jsonb, D-07), `enabled`                                                                                                                                                                                                              |                                                                   |
| `certificates`                | `reference` (unique, random, non-sequential, e.g. `EL-7K3P-9QXM-2D4R`), `enrolment_id` (unique), `learner_id`, `course_id`, `learner_name_snapshot`, `course_title_snapshot`, `template_version`, `file_object_id`, `issued_at`, `status` (`ISSUED`\|`REVOKED`), `revoked_reason` | Issued inside the eligibility transaction; PDF rendered by worker |

### Background jobs

`pg-boss` creates and owns its own `pgboss` schema (queues for upload verification, AI analysis, certificate rendering, email). `attempts.expire-overdue` runs every minute and submits in-progress attempts more than 15 seconds past their deadline, at most 500 per run; opening the learner's course or assessment page runs the same check for that learner first.

## 4. Integrity rules enforced in the database

- Unique constraints listed above (duplicate enrolment, duplicate attempt number, idempotent submission, one certificate per enrolment).
- Foreign keys `ON DELETE RESTRICT` for all learner-data relationships.
- Triggers (migration 0005) block any change to a published or superseded `assessment_versions` row (except `PUBLISHED` → `SUPERSEDED`) and any insert, update or delete of its `assessment_items` and `assessment_item_objectives`. Migration 0006 adds `attempt_guard` (attempts are never deleted; status only moves forward), `response_guard` (responses change only while their attempt is in progress) and `attempt_result_guard` (only `released_at` may be set).
- `audit_events`, `response_grades` and `attempt_grants` are insert-only for the application role.
- Separate DB roles: `app_migrator` (DDL) and `app_runtime` (DML only).
