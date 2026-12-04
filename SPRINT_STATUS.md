# Sprint Status

## Current sprint

**Sprint 2: Course, curriculum and content** (branch `sprint-2/courses`). Status: **IMPLEMENTED, awaiting review.** All local exit gates pass (below). Not yet committed or pushed. CI has not run on this sprint.

Plan, stories and acceptance criteria: `docs/sprints/SPRINT_2_PLAN.md`. Decisions approved 2026-12-04: D-20 (file types and sizes), D-26 (lifecycle after publish), D-36 (enrolments table now, Admin assignment UI in Sprint 3). D-37 (antivirus) is deferred to before production.

## Previous sprints

- **Sprint 1: Application shell and identity.** CLOSED. Commit `56178be` on `main`; CI green (run 47295007699, 2026-12-04). Its full status record is in that commit's `SPRINT_STATUS.md`.
- **Sprint 0: Foundations.** CLOSED. Commit `0ff6f47`; CI green (run 47283977695).

## Stories

| Story                                  | State | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S2.1 Course list and lifecycle (Admin) | Done  | Create and edit a course; codes are unique regardless of case (409 shown at the field). List with search, status filter, sorting, pagination and module counts. Draft → Published → Deactivated → Published; repeating the current status is a no-op, and any other transition gets 409. Publishing an incomplete course gets 422 with every problem listed and linked (no modules, empty module, empty topic, file not ready). Published courses stay editable (D-26). Every change is audited                                              |
| S2.2 Modules and topics (Admin)        | Done  | Add, edit, Move up and Move down from an action menu (keyboard tested, focus returns to the item), and remove. Removal archives the item and renumbers its siblings. Positions are 1..n under `UNIQUE … DEFERRABLE` plus a check constraint. The parent row is locked, so concurrent moves stay consistent (tested)                                                                                                                                                                                                                      |
| S2.3 Resource upload (Admin)           | Done  | The API refuses the wrong type or size before any upload starts. The browser uploads 16 MiB parts directly to `quarantine/`, three at a time, using 15-minute presigned URLs, with progress and cancel. The worker checks the real size and the file signature (PDF, MP4, WebM, and Office ZIP structure; macro-enabled Office files are refused), then moves the file to `content/` or rejects it with a plain reason. Admins see Checking, Ready or Rejected. An hourly job removes abandoned uploads after 24 h                                |
| S2.4 Authorised delivery               | Done  | `…/resources/:id/file` returns a 302 to a presigned GET valid for 5 minutes, with `Cache-Control: no-store`, the detected content type and an RFC 6266 filename. PDF and video open in the browser; Office files download. Learners get 404 unless the course is published or deactivated, they have an active or completed enrolment, every parent is live, and the file is ready. The video player fetches a fresh link when one expires (at most 3 times) and resumes where it stopped. Nothing about playback is recorded |
| S2.5 Learner course pages              | Done  | "My courses" (with empty, loading and error states) and a course page listing modules, topics and resources in order, each with type and size and an Open PDF, Play video or Download action. Deactivated courses stay readable for learners already assigned (D-26). The Learner home is now `/learner/courses`                                                                                                                                                                                                                           |

## Tests and results (run 2026-12-04, local, Windows 11)

| Command                                                                                 | Result                                                                                                                                                       |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run format:check`                                                                  | PASS                                                                                                                                                         |
| `npm run typecheck`                                                                     | PASS (contracts, API, web)                                                                                                                                   |
| `npm run lint`                                                                          | PASS (0 warnings)                                                                                                                                            |
| `npm run check:contrast`                                                                | PASS: 35/35                                                                                                                                                  |
| `npm test` (unit)                                                                       | PASS: 67/67 (17 new: file signatures, macro detection, `Content-Disposition`, storage config)                                                                |
| `npm run test:integration` (Postgres 18.7 + SeaweedFS 4.56)                             | PASS: 51/51 (19 new course tests; the role matrix now also covers PUT and DELETE across ≥ 25 Admin routes)                                                   |
| `npm run build`                                                                         | PASS                                                                                                                                                         |
| `npm run test:e2e` (production build + worker + Mailpit + SeaweedFS, 3 viewports)       | PASS: 67 passed, 3 skipped by design (keyboard journeys on mobile). Run twice, and again after the mobile header fix                                       |
| `npm audit --audit-level=high`                                                          | PASS: 0 high or critical. Same 4 moderate dev-only findings as Sprint 1                                                                                     |
| gitleaks (directory scan)                                                               | Findings only in git-ignored local files (`.env`, `apps/web/e2e/.auth/admin-credentials.json`). Committed source is clean                                   |
| Docker image                                                                            | Builds (601 MB, up from 575 MB because of the AWS SDK). In the Linux image the SDK loads and `storage-setup` is included |

Integration tests cover: course create and duplicate codes, list filters and counts, the publish checklist, every lifecycle transition, editing after publish, moves and gap-free removal, concurrent moves, refusal at upload start (type and size), worker verify and promote, rejection of a renamed executable and of a macro-enabled file, cancel and purge, a learner link that expires within 5 minutes and serves the exact bytes, Office files sent as attachments, 404 for unassigned, draft, archived, quarantined, rejected and other-course resources, deactivated-course access, learner routes refused to anonymous users and to Admins, and cross-site upload requests blocked.

E2E covers: an Admin builds a course in the UI, is shown the publish checklist, uploads a PDF and an MP4, waits for Ready and publishes. A new Learner sees "No courses yet"; after enrolment they open the course and get the PDF through the redirect (exact bytes and type checked). The Learner is refused the Admin API (403). A wrong-type file is refused in the browser, and a file whose content doesn't match its extension is rejected by the worker with its reason shown. Modules are reordered with the keyboard. axe and a horizontal-scroll check run on each new screen at three viewports.

Visual check in the dev preview (desktop and 375 px): the Admin course list, the editor (Ready and Rejected rows, publish checklist), the resource dialog, My courses and the Learner course page.

## Bugs found and fixed during the sprint

- Presigned part uploads failed with 400 because the AWS SDK added checksum headers to signed URLs. Checksums are now sent only when the service requires them.
- Module counts in the course list were always 0: Drizzle left the column unqualified inside the subquery.
- Learner header on phones: the product name collapsed into a narrow column and overlapped the "My courses" tab. Below 768 px the Learner navigation now sits on its own row.
- Earlier E2E specs still expected the old home pages. Updated for Courses and My courses.

## Security, accessibility and performance notes

- Files never pass through the API. Storage keys are random UUIDs; the original filename is for display only. Nothing is served from `quarantine/`. The download link is a 302 to a 5-minute presigned URL, sent with `no-store`. The content type comes from the detected file type, not from the browser's declared type.
- The type check is by signature, not antivirus (D-37). Macro-enabled Office files are refused.
- CSP: only the configured storage origin is added, and only to `connect-src` and `media-src`.
- Production config requires https for the storage endpoint (loopback excepted, tested).
- Every Admin mutation writes an audit row. Learner reads are not audited (they aren't policy events, and nothing about viewing is tracked).
- Accessibility:
  - Reordering uses menu items, not drag and drop, and focus returns to the moved item.
  - Upload progress uses a labelled progress bar, and status is text plus icon.
  - Publish problems appear in an alert with links to each item.
- Bundles:
  - The entry chunk is about 150 kB gzipped, unchanged from Sprint 1.
  - The course editor adds 6 kB gzipped and the Learner course page 3 kB, each loaded only on its route.
  - The shared list-page chunk is 34 kB.

## Files changed

- **Contracts:** `courses.ts` (new), `index.ts`.
- **API:**
  - Schema: `src/db/schema/courses.ts`. Migration `drizzle/0003_courses.sql`, hand-edited to make the position constraints deferrable.
  - Courses module: `src/modules/courses/*` (`service`, `uploads`, `delivery`, `file-signature`, `routes`, unit tests).
  - Storage: `src/lib/storage.ts` and `src/cli/storage-setup.ts`.
  - Wiring and config: `src/jobs/queues.ts`, `src/worker.ts`, `src/app.ts`, `src/plugins/security.ts`, `src/config/env.ts`.
  - Tests: `test/courses.test.ts`, `test/files.ts`, plus updates to `test/{env,global-setup,identity,database}.ts`, `app.test.ts` and `env.test.ts`.
  - `package.json`: AWS SDK, `storage:setup` scripts.
- **Web:**
  - New features: `src/features/courses/*` (Admin) and `src/features/learning/*` (Learner).
  - Design system: `Checkbox`; `TextField` gains a `multiline` prop; field styles; `ListPage.module.css` (moved from `features/users`).
  - App shell and routing: `router.tsx`, both shells, `Shell.module.css`, `session.ts` (home paths).
  - API client: `api-client.ts` (PUT, DELETE).
  - E2E: `courses.spec.ts`, plus updates to `setup.ts`, `support.ts`, `auth.spec.ts`, `users.spec.ts`, `system-status.spec.ts` and `playwright.config.ts`.
- **Infra:**
  - SeaweedFS in `compose.dev.yml` and CI.
  - `STORAGE_*` settings in `.env.example` and the Render draft.
- **Docs:**
  - `docs/sprints/SPRINT_2_PLAN.md` (new).
  - `DATA_MODEL.md` (curriculum tables).
  - ADR 0005 implementation notes.
  - `DECISION_REGISTER.md` (D-20, D-26, D-36, D-37).
  - `TRACEABILITY.md` (R-CRS-01/02, R-CNT-01/02).
  - `README.md` (storage emulator and setup).

## Deviations from the plan

- **SHA-256 is not computed.** Nothing uses it yet, and computing it means streaming up to 2 GB through the worker. Add it when integrity checks or de-duplication need it.
- **No `frame-src` for storage.** PDFs open in a new tab, not in a frame.
- **Purge job name:** `courses.purge-abandoned-uploads`, not `purge-stale-uploads`.
- **Bucket lifecycle rule:** `storage:setup` sets only the bucket and its CORS. On Spaces, the rule that aborts incomplete multipart uploads must be added when the bucket is created; the hourly job covers it until then.
- **Coverage moved from E2E to integration:**
  - "Learner refused another course's resource" is tested at the API level (404 cases), not in E2E.
  - Video playback is not exercised end to end. The test MP4 passes the signature check but isn't playable; E2E checks only that the Play control is shown.
- **Enrolment in E2E is a direct database insert.** The Admin assignment screens arrive in Sprint 3 (D-36).

## Risks and decisions required

- **D-37** antivirus scanning: decide before production.
- **D-28** region and **D-30** encryption at rest: these block creating hosted buckets (staging).
- **D-35** Admin MFA and the SendGrid DNS records are still open from Sprint 1.
- **D-01** Functional Scope of Work document still not supplied.
- **Incomplete published courses:** archiving an item can leave a published course incomplete. This is allowed by D-26. The publish checklist runs only when a course is published or reactivated.

## Next permitted step

The user reviews Sprint 2 and asks for a commit and push; CI must then pass on GitHub. Sprint 3 (enrolment and assignment) starts only after that.
