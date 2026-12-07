# Sprint Plan

## Delivery method
Use short, reviewable sprints. Suggested duration: 1–2 weeks each, adjusted to team capacity. Each sprint must end with a working, testable increment and a documented review. Do not start the next sprint with unresolved critical defects.

## Sprint 0 — Discovery and foundation
**Goals**
- Inspect repository, runtime, hosting constraints and existing code.
- Confirm technology choices and record architecture decisions.
- Define environments, branching, CI, linting, formatting, type checking and test strategy.
- Establish design tokens and component conventions.
- Create a requirements traceability matrix and open-decision register.

**Exit criteria**
- App builds and runs locally.
- CI baseline is green.
- Architecture and design decisions are documented.
- No unapproved scope has been added.

## Sprint 1 — Application shell and identity
**Goals**
- Responsive application shell.
- Admin and Learner route groups.
- Authentication, logout, session handling and password recovery.
- Server-side role-based access control.
- User administration foundation.

**Exit criteria**
- Admin and Learner cannot access each other's restricted functions.
- Cross-user resource access tests pass.
- Keyboard navigation and responsive shell reviewed.

## Sprint 2 — Course, curriculum and content
**Goals**
- Course CRUD and lifecycle (draft/published/deactivated).
- Module and topic structure, ordering and validation.
- Learning resource upload, metadata, private storage and authorized delivery.
- Learner course catalogue/enrolled course view.

**Exit criteria**
- Admin can create and publish a complete course.
- Learner sees only assigned/published content.
- Upload and download security tests pass.

## Sprint 3 — Learner management and enrolment
**Goals**
- Learner creation, editing, deactivation and enrolment.
- Course assignment and learner-course associations.
- Admin enrolment overview and learner course landing page.

**Exit criteria**
- Enrolment permissions and duplicate handling are tested.
- Learner data isolation is verified.

## Sprint 4 — Assessment authoring and configuration
**Goals**
- Assessment builder for course/module stages.
- Extensible question-type model and renderers.
- Marks, scoring criteria, pass score and benchmark configuration.
- Same-question or equivalent-learning-objective pre/post configuration.
- Assessment versioning and publication validation.

**Exit criteria**
- Supported question formats are documented and tested end-to-end.
- No published assessment can be edited in a way that changes historic attempts.
- Open question formats/grading policies are explicitly recorded.

## Sprint 5 — Learner assessment experience
**Goals**
- Course pre-assessment.
- Configured module pre/post assessments.
- Final course post-assessment.
- Attempt lifecycle, response persistence and submission confirmation.
- Result visibility according to configured publication policy.

**Exit criteria**
- Complete learner journey passes E2E tests.
- Server-side grading and submission integrity verified.
- Retake/time-limit decisions are not silently assumed.

## Sprint 6 — Progress, scoring and benchmarks
**Goals**
- Course/module progress state.
- Deterministic grading and score calculations.
- Pre/post comparison and improvement measures.
- Benchmark/KRA evaluation.
- Individual and aggregate analytics data services.

**Exit criteria**
- Formula definitions and rounding rules documented.
- Boundary cases and aggregate calculations tested.
- No attendance/watch-time data collected.

## Sprint 7 — AI-assisted analysis
**Goals**
- Provider adapter and structured analysis contract.
- Analyse assessment content and available learner responses/submissions.
- Strengths, weaknesses and recommendations.
- Failure, retry, timeout and cost-control behavior.
- Admin/learner visibility controlled by approved policy.

**Exit criteria**
- AI output cannot modify marks or benchmark status.
- Schema validation, prompt-injection tests and privacy review pass.
- AI unavailability does not block core learning workflows.

## Sprint 8 — Dashboards, reporting and certificates
**Goals**
- Admin dashboard and individual/course/batch analytics.
- Learner dashboard and personal performance feedback.
- Performance report views.
- Certificate eligibility, generation, access and verification.
- Report downloads only if confirmed and implemented.

**Exit criteria**
- Dashboard metrics reconcile with source records.
- Certificates are issued only when configured criteria are met.
- Learners cannot access another learner's report or certificate.

## Sprint 9 — Hardening and production readiness
**Goals**
- Accessibility, usability and responsive testing.
- Performance/load testing against agreed capacity targets.
- Security review and remediation.
- Backup/restore, monitoring, alerting and runbooks.
- Staging UAT, migration rehearsal and rollback rehearsal.
- Production deployment and smoke tests.

**Exit criteria**
- All release-blocking tests pass.
- No open critical/high security issues.
- Backup restore and rollback are demonstrated.
- Stakeholder sign-off and production checklist complete.

## Sprint 10 — Performance
Added 2026-12-05 at the product owner's request, after Sprint 9 measured a load gap (D-22). Plan: `docs/sprints/SPRINT_10_PLAN.md`.

**Goals**
- Fewer database queries behind the Admin dashboard and the learner pages, with every figure unchanged.
- Optional several API processes per instance.
- Re-run the load test and report the measured result.

**Exit criteria**
- Responses identical before and after on the same data.
- Load test re-run at the Sprint 9 paces and recorded.
- All release-blocking tests pass.

## Sprint 11 — Learner self-service
Added 2026-12-07 at the product owner's request. Plan: `docs/sprints/SPRINT_11_PLAN.md`. **Closed 2026-12-07** (commit `6607254`, CI run 47779396433).

**Goals**
- Admins invite Admins only; learners create their own account, proven by an emailed code.
- Password reset by a code typed on the same page.
- Learners browse every published course and enrol themselves.
- Learners are told in the app and by email when an Admin adds them to a batch.

**Exit criteria**
- Codes cannot be guessed or reused (attempt limits, expiry, latest only), and tested.
- No learner account exists for an unproven address.
- All release-blocking tests pass.

## Sprint execution protocol
For every sprint Claude Code must:
1. Restate sprint goal, scope and dependencies.
2. Inspect relevant code and identify files to change.
3. Propose an implementation plan before broad edits.
4. Implement in small vertical slices.
5. Run targeted tests after each slice.
6. Run the full required quality gate at sprint end.
7. Report completed work, changed files, tests/results, known limitations and decisions needed.
8. Stop if a critical failure or ambiguous requirement blocks safe progress.

## Definition of Done
- Acceptance criteria met.
- No dead links, fake controls or placeholder functionality in delivered scope.
- Lint, typecheck, build and relevant tests pass.
- Security and authorization checks pass.
- Responsive and accessibility checks completed.
- Documentation, migrations and environment examples updated.
- No secrets committed.
