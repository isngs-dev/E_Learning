# Sprint 3 — Learner management and enrolment (Plan)

Status: **IMPLEMENTED, awaiting review** (decisions in §6 answered 2026-12-04, all as recommended; results and deviations in `SPRINT_STATUS.md`).

## 1. Goal

Admins manage learner accounts, group learners into batches and assign them to courses. Admins can see who is enrolled where and withdraw or restore enrolments without losing history. Each learner sees only their own courses.

## 2. Dependencies

| Dependency                                      | State                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------ |
| Sprint 1 users (invite, list, deactivate)       | Done                                                                     |
| Sprint 2 courses and `enrolments` table (D-36)  | Done. Commit `ebb34c9` on `main`, CI green (run 47319546641, 2026-12-04) |
| D-26 enrol only into published courses          | Approved in Sprint 2                                                     |
| D-09 batch, D-10 learner fields, D-38, D-39     | Approved (§6)                                                            |
| D-12 resource completion, enrolment `COMPLETED` | Not needed: completion is set by the progress engine (Sprint 6)          |

## 3. Stories and acceptance criteria

### S3.1 Learner details (Admin)

- A user page shows name, email, role, status, invitation and last sign-in, and for learners their enrolments.
- An Admin can change a user's name (D-39). Email stays fixed. The change is audited.
- Invite, deactivate, reactivate and resend invitation (Sprint 1) are available on the user page too.

### S3.2 Batches (Admin)

- Create, rename and describe a batch; the name is unique regardless of case.
- Archive a batch: it can no longer be chosen for new enrolments but stays on existing ones. An archived batch can be reactivated.
- The list shows each batch's enrolment count. Every change is audited.

### S3.3 Assign courses

- An Admin enrols one or many learners (up to 100 at a time) into a published course, with an optional active batch. This works from the Enrolments page (choose a course, then learners) and from a learner's page (choose a course).
- Invited learners who have not set a password yet can be enrolled. Admins, deactivated learners, draft or deactivated courses and archived batches are refused, with a clear message per learner.
- Duplicates are never created (unique constraint). A learner already enrolled is reported as "already enrolled", not as an error. A withdrawn learner is restored to the same enrolment, keeping its history (D-38).
- The whole request succeeds or fails as one; concurrent requests cannot create duplicates.

### S3.4 Enrolment overview and withdrawal

- The Enrolments page lists enrolments with learner, course, batch, status and date. It can be searched by learner name or email, filtered by course, batch and status, sorted and paged.
- Withdraw an active enrolment (with confirmation): the course disappears from the learner's pages and its files stop being served; history is kept. Change an enrolment's batch.
- The course editor links to that course's enrolments. Every action is audited.

### S3.5 Learner course landing

- "My courses" and the course page show when the course was assigned. A deactivated course shows a notice that it is read-only. A withdrawn course is not listed and its pages answer 404.

## 4. Technical approach

- **Migration `0004_enrolment`:** `batches` (`name` with a unique index on `lower(name)`, `description`, `archived_at`, timestamps). `enrolments.batch_id` (nullable, foreign key to `batches`).
- **API:**
  - `GET/PUT /admin/users/:id`.
  - `GET/POST /admin/batches`, `PUT /admin/batches/:id`, `POST /admin/batches/:id/{archive,reactivate}`.
  - `GET /admin/enrolments`, `POST /admin/courses/:id/enrolments`, `PUT /admin/enrolments/:id`, `POST /admin/enrolments/:id/withdraw`.
- **Bulk enrolment:**
  - One transaction locks the course row (`FOR SHARE`, so it cannot be deactivated mid-request) and the learners' existing enrolment rows.
  - It inserts new rows with `ON CONFLICT DO NOTHING` and restores withdrawn ones. It returns counts: enrolled, restored, already enrolled.
- **Learner data isolation:** learner routes take no learner id; every query is scoped to the signed-in learner (unchanged pattern, re-tested).
- **Web:**
  - Admin pages: Enrolments, Batches and the user details page.
  - An "Enrol learners" dialog with learner search and multi-select (selection kept across searches).
  - A "Assign course" dialog on the learner page.
  - Admin navigation gains Enrolments and Batches.

## 5. Test plan

- **Unit:** bulk-enrolment outcome classification.
- **Integration (real Postgres):**
  - Name edit and audit.
  - Batch CRUD with case-insensitive uniqueness and archive rules.
  - Bulk enrolment:
    - new enrolments, already enrolled, restore of withdrawn;
    - refusal of Admins, deactivated learners, unknown ids, draft or deactivated courses and archived batches;
    - all-or-nothing behaviour;
    - two concurrent requests creating no duplicates.
  - Withdrawal hides the course and its files.
  - Enrolment list filters, search, sorting and paging.
  - The role matrix over every new route.
  - Learner isolation: learner A never sees learner B's courses or files.
- **E2E (3 viewports, axe):**
  - An Admin creates a batch, enrols two learners into a published course from the Enrolments page, sees the duplicate reported on a second try, and withdraws one learner.
  - The withdrawn learner no longer sees the course; the other still does.
  - Rename a learner from their page.
  - Assign a course from a learner's page with the keyboard.
- **Full gate at sprint end:** format, typecheck, lint, contrast, unit, integration, build, E2E, audit, gitleaks, Docker image.

## 6. Decisions (answered 2026-12-04)

| ID   | Question                                   | Answer                                                                                                          |
| ---- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| D-09 | What is a batch                            | A named learner cohort, built now. An enrolment may belong to one batch (optional)                              |
| D-10 | Learner profile fields                     | Name and email only. Add fields later only for a confirmed reporting need                                       |
| D-38 | Withdrawal and re-assignment               | Withdrawal hides the course and keeps all history. Re-assigning restores the same enrolment. Nothing is deleted |
| D-39 | What an Admin may change on a user account | Name only. Email is the sign-in identity; if it changes, deactivate the old account and invite the new address  |

Not in scope this sprint (not requested): bulk import of learners from a file, learner self-enrolment, enrolment due dates (excluded: no fixed deadlines).
