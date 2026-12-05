# Sprint 8 plan: dashboards, reporting and certificates

Status: **IMPLEMENTED** (branch `sprint-8/dashboards-certificates`, started 2026-12-05 after Sprint 7 CI passed on `main`). Results: `SPRINT_STATUS.md`.

## 1. Goal

Admins get one overview of learners, courses, enrolments, results and certificates, and every figure on it matches the course and learner analytics built in Sprint 6. Learners get a dashboard of their own courses, progress, results, strengths and areas to work on, and certificates. The system issues a certificate automatically when a learner meets the course criteria. Anyone can check a certificate reference on a public page.

| Dependency                              | State                                                                |
| --------------------------------------- | -------------------------------------------------------------------- |
| Sprint 6 figures, Sprint 7 AI insight   | Done (`df87989`, CI green)                                           |
| D-07 certificate eligibility and fields | Answered 2026-12-05: automatic on criteria, Admin may revoke (§6)    |
| D-11 learner report download            | Answered 2026-12-05: on-screen only (ADR 0010 stands)                |
| D-25 public verification fields         | Answered 2026-12-05: reference, name, course, issue date, status     |
| D-24 branding                           | Still open. Neutral built-in template; organisation name from config |

## 2. Stories and acceptance criteria

### S8.1 Admin dashboard (R-DSH-01)

- Opens at `/admin`. Shows counts of learners (active, invited, deactivated), courses (draft, published, deactivated), current and withdrawn enrolments, certificates issued and revoked, and attempts waiting for grading.
- One row per published or deactivated course: current learners, average progress, average pre and post score, average change, post-assessment passed of graded, certificates issued. Each row links to the course analytics page (individual and batch views are there).
- Every course figure is the same as the course analytics page shows for that course. Totals equal the sum of the source records.

### S8.2 Learner dashboard (R-DSH-02)

- "My courses" shows, for each course: progress, assessments open to take, and the certificate if one was issued.
- The course page gains "Your results": pre/post comparison for the course and each module, and strengths and areas to work on by learning objective. Only results already shown to the learner count (held results stay hidden, D-04).
- The approved AI study suggestions stay as built in Sprint 7.

### S8.3 Certificate issuance (R-CRT-01, D-07)

- Eligible when every required resource of the course is marked complete **and** the latest graded attempt at the course post-assessment passed and its result has been shown to the learner. A course without a published course post-assessment issues no certificates.
- Checked when a learner marks a resource complete, when an attempt is fully graded and when an Admin releases a held result. Issued once per enrolment, in the same transaction, with a unique random reference (`EL-XXXX-XXXX-XXXX`) and the learner name and course title as they were at issue. Audited.
- Issuing never changes marks, progress, attempts or the enrolment. Undoing a resource later does not take a certificate back.

### S8.4 Certificate access (R-CRT-02)

- The learner downloads their own certificate as a PDF (A4 landscape, neutral template). Another learner's certificate answers 404.
- An Admin sees a learner's certificate on the learner performance page, can download it and can revoke it with a reason. Revocation is audited, final and kept on record; a revoked certificate cannot be downloaded by the learner.
- Public page `/verify` and `/verify/:reference`: shows reference, learner name, course title, issue date and Valid or Revoked, nothing else. Rate-limited per client address. Unknown references show "not found".

### S8.5 Reports (D-11)

- Reports stay on-screen only. No learner report export is built (ADR 0010).

## 3. Out of scope

Report download or export; Admin-editable certificate templates and logos (D-24); re-issuing a revoked certificate; issuing certificates for criteria met before this sprint was deployed (no production data yet); new engagement metrics.

## 4. Implementation

- **API:** migration `0010_certificates` (one `certificates` table). `modules/certificates/{rules,service,pdf,routes}.ts`. `modules/dashboard/{service,routes}.ts` built on the Sprint 6 `coursePerformance`, so its figures cannot drift. Learner figures from the same performance code, limited to released results.
- **PDF:** PDFKit, rendered on request from the stored snapshot (nothing stored in object storage, so a PDF is always the same for the same certificate). IBM Plex Sans embedded, with Latin, Latin-extended, Cyrillic, Greek and Vietnamese glyphs. `CERTIFICATE_ISSUER_NAME` sets the organisation line.
- **Web:** Admin dashboard page and nav item; learner course cards and "Your results"; certificate section on the learner performance page; public verification page.
- **Docs:** decision register (D-07, D-11, D-25), traceability, data model, `.env.example`, `SPRINT_STATUS.md`.

## 5. Test plan

- **Unit:** eligibility rule (every branch); reference format and alphabet; PDF renders a valid document for names in several scripts.
- **Integration:** reconciliation of dashboard totals and course rows with source records and course analytics; certificate issued once on the last required step, not before; not issued on fail, held result or missing post-assessment; issued on release; IDOR (learner B cannot download A's certificate, learners cannot call Admin routes); revoke; public verification fields and rate limit; learner results hide held results.
- **E2E:** learner journey: complete resource and pass the post-assessment, see the certificate on My courses, download it; public verification page; Admin dashboard figures; axe checks on new pages.

## 6. Decisions recorded

- **D-07** approved 2026-12-05: as §S8.3. Admin may revoke with a reason; revoked certificates stay on record.
- **D-11** approved 2026-12-05: on-screen only.
- **D-25** approved 2026-12-05: reference, learner name, course title, issue date, status only.
- **Template:** one neutral built-in layout until D-24 is answered.
- **Course completion (D-46, proposed):** the dashboard counts valid certificates as completions. The enrolment status is not changed, because a completed enrolment closes the learner's remaining assessments.
