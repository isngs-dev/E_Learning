# Sprint 2 — Course, curriculum and content (Plan)

Status: **IMPLEMENTED, awaiting review** (see `SPRINT_STATUS.md` for results and deviations) (decisions in §6 answered 2026-12-04, all as recommended: D-20, D-26, D-36 approved; antivirus deferred as D-37).

## 1. Goal

An Admin can build a course (modules, topics and learning resources), upload files securely and publish the course. Learners see only published courses that are assigned to them, and can open those resources only through short-lived, authorised links.

## 2. Dependencies

| Dependency                                  | State                                                                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Sprint 1 identity, RBAC, audit, worker      | Done. Commit `56178be` on `main`, CI green (run 47295007699, 2026-12-04)                                     |
| D-27 DigitalOcean Spaces, ADR 0005          | Approved. Locally and in CI an S3-compatible emulator runs in Docker; no hosted bucket is needed this sprint |
| D-20 file types, sizes, malware scanning    | Approved, D-20 and D-37 (§6)                                                                                 |
| Enrolment (Sprint 3) for "assigned" courses | Approved, D-36 (§6)                                                                                          |
| D-26 lifecycle after publish and deactivate | Approved, D-26 (§6)                                                                                          |
| D-28 region, D-30 encryption at rest        | Open. They block creating hosted buckets (staging), not local development                                    |
| D-12 how a resource counts as completed     | Not needed: completion recording needs enrolments and belongs to Sprints 3 and 6                             |

## 3. Stories and acceptance criteria

### S2.1 Course list and lifecycle (Admin)

- Create and edit a course: code (unique, case-insensitive), title, summary, description (plain text with line breaks; no HTML rendered).
- List courses with search, status filter, sorting and pagination.
- Lifecycle `DRAFT → PUBLISHED → DEACTIVATED` (and back to `PUBLISHED`), following §6 Q4.
- Publishing checks that the course is complete: at least one module, every module has at least one topic, every topic has at least one resource, and every resource file is ready (not still being checked, not rejected). Each failure is listed with a link to the item. Assessment checks are added in Sprint 4.
- Every create, edit, publish, deactivate and reactivate is audited.

### S2.2 Modules and topics (Admin)

- Add, rename, describe and remove modules and topics; reorder them with Move up and Move down buttons (keyboard and screen-reader friendly; no drag and drop).
- Order is stored as positions that stay unique and gap-free (checked by the database).
- Removal follows §6 Q4.

### S2.3 Resource upload (Admin)

- Add a resource to a topic: title, optional description, required or optional, and one file.
- The browser uploads straight to private storage through presigned multipart URLs into a quarantine area. The API refuses up front any file whose declared type or size is outside the allowlist (§6 Q1).
- The worker then checks the real size, the file signature (magic bytes) against the extension and type, computes SHA-256, optionally scans it (§6 Q2), and moves it to the content area. Status shown to the Admin: Checking, Ready, or Rejected with a plain reason.
- Upload progress, cancel and retry. The original filename is kept for display only; storage keys are random.
- Abandoned quarantine objects and incomplete uploads are removed by a scheduled worker job (the bucket lifecycle rule does the same on Spaces).

### S2.4 Authorised delivery

- An Admin can preview any ready file. A Learner gets a link only if the course is visible to them (§6 Q3, Q4) and the file is ready. Otherwise the answer is 404 (no hint that the resource exists).
- Links are presigned GET URLs valid for 5 minutes, with the content type taken from the detected type and a safe `Content-Disposition` filename. PDF and video open in the browser; Office files download.
- The video player asks for a fresh link when one expires mid-playback. Nothing about playback is recorded (no watch time).

### S2.5 Learner course pages

- "My courses": the published courses visible to the learner, with empty, loading and error states.
- Course page: modules, topics and resources in order, with the type and size of each file and an Open or Download action.

## 4. Technical approach

- **Schema** (migration `0003_courses`): `courses`, `modules`, `topics`, `file_objects`, `learning_resources` as in `docs/DATA_MODEL.md`, with resources attached to a topic. Positions use deferrable unique constraints so a reorder is one transaction. Learning objectives move to Sprint 4, where questions first use them.
- **Storage adapter** `apps/api/src/lib/storage.ts` over AWS SDK v3 (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`): create and complete multipart uploads, presign part and GET URLs, head, ranged read, copy and delete. One implementation; tests run against the emulator.
- **Worker job** `verify-upload` with retries; `purge-stale-uploads` on a schedule.
- **Config**: `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_FORCE_PATH_STYLE`; added to `.env.example`, the Render draft and CI.
- **Local and CI**: a pinned S3-compatible emulator added to `compose.dev.yml` and CI services, with bucket CORS for browser uploads.
- **CSP**: `connect-src`, `media-src` and `frame-src` allow only the configured storage origin.
- **Web**: Admin "Courses" (list, course editor with curriculum tree, resource dialog with upload progress) and Learner "My courses" (list, course page, viewer). React Aria components, existing design tokens.

## 5. Test plan

- **Unit**: signature detection for every allowed type and for mismatches (for example an executable renamed `.pdf`), filename sanitising for `Content-Disposition`, position reordering, publish validation.
- **Integration** (real Postgres and emulator): course CRUD and lifecycle, the role matrix over every new Admin route, a learner cannot get a link for an unassigned, draft or other course's resource (404), quarantined and rejected files are never served, oversize and wrong-type uploads are refused at start and caught again by the worker, presigned links expire, abandoned uploads are purged, CSRF on the new routes, audit rows.
- **E2E** (3 viewports, axe): Admin builds a course, uploads a PDF and a small video, waits for Ready, publishes; publish blocked with a clear list when incomplete; Learner sees only the assigned published course and opens the PDF; Learner is refused a direct link to another course's resource; keyboard-only reordering.
- Full gate at sprint end: format, typecheck, lint, contrast, unit, integration, build, E2E, audit, gitleaks, Docker image.

## 6. Decisions (answered 2026-12-04)

- **Q1 (D-20)**: MP4, WebM, PDF, DOCX, PPTX, XLSX; video up to 2 GB, documents up to 100 MB.
- **Q2 (D-37)**: no antivirus in Sprint 2; type, size and signature checks with quarantine. Decide scanning before production.
- **Q3 (D-36)**: `enrolments` table created now; Learner pages filter by it; Admin assignment screens in Sprint 3.
- **Q4 (D-26)**: published courses stay editable (add, edit, reorder; removed items archived, not deleted); no return to draft. Deactivated: hidden from new enrolment, read-only for enrolled learners.
