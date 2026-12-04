# Architecture

## 1. Purpose
Define the target architecture for the E-Learning & Training Performance Analytics Platform. This document is the architectural source of truth. Update it when an approved architectural decision changes.

## 2. Product boundaries
The platform supports:
- Two roles only: `ADMIN` and `LEARNER` (shown in the UI as User/Learner).
- Self-paced course delivery.
- Course, module, topic and learning-resource management.
- Configurable course- and module-level assessments.
- Rule-based scoring, improvement calculations and benchmark/KRA evaluation.
- AI-assisted interpretation of assessment content and learner submissions.
- Admin and learner dashboards, reports and course completion certificates.

Explicitly out of scope:
- Live instructor-led classrooms and video conferencing.
- Attendance tracking.
- Video watch-time tracking, time-on-task and engagement metrics.
- A separate Trainer role.
- Fixed course completion deadlines.

## 3. Architecture principles
1. Prefer a modular monolith for the initial production release unless measured scale or team boundaries justify service extraction.
2. Separate presentation, application/use-case, domain and infrastructure concerns.
3. Keep business rules independent of UI components and external AI providers.
4. Use typed contracts and runtime validation at trust boundaries.
5. Make critical workflows transactional and auditable.
6. Design for accessibility, responsive layouts, observability and maintainability.
7. Avoid premature microservices, unnecessary abstractions and unapproved features.

## 4. Recommended logical components
- Web application: Admin and Learner experiences, shared design system and route guards.
- Identity and access: authentication, session lifecycle, password reset and role-based authorization.
- Course management: courses, modules, topics, ordering, publishing and enrolments.
- Learning content: metadata, upload validation, private object storage and authorized delivery.
- Assessment engine: question authoring, assessment configuration, attempts, responses, grading and result publication.
- Progress engine: course/module/activity completion state. Do not record video watch-time or attendance.
- Performance engine: deterministic score calculations, score deltas and benchmark/KRA status.
- AI analysis adapter: structured analysis of assessment content and learner responses; never authoritative for numerical scores.
- Reporting: authorized individual and aggregate views, export only if explicitly approved.
- Certificate service: eligibility evaluation, generation, unique verification reference and learner access.
- Notifications: only approved transactional messages.
- Audit and observability: security-relevant events, operational logs, metrics and traces.

## 5. Technology selection
Claude Code must first inspect the repository and existing decisions. Do not replace an established stack without documenting the reason and obtaining approval. If the repository is empty, propose a conventional, actively maintained stack with:
- A typed web framework and component system.
- A relational database with migrations.
- A server-side API layer with schema validation.
- Private object storage for uploaded course materials and generated certificates.
- A supported authentication/session strategy.
- Automated unit, integration, end-to-end and accessibility tests.
- CI checks and repeatable deployment configuration.

Record exact framework/library versions and rationale in the architecture decision log. Avoid selecting dependencies solely because they are fashionable.

## 6. Domain model (conceptual)
Core entities:
- User, Role, Session, AuditEvent
- Course, Module, Topic, LearningResource
- Enrolment, LearnerProgress, ActivityCompletion
- Assessment, AssessmentVersion, Question, QuestionOption, AssessmentSection
- AssessmentAssignment/Stage, AssessmentAttempt, Response, Score
- Benchmark/KRA, BenchmarkEvaluation
- AIAnalysis, Recommendation
- CertificateTemplate, Certificate, CertificateVerification

Use stable identifiers, timestamps, ownership/tenant boundaries if applicable, status fields and explicit relationships. Define deletion, archival and retention behavior before implementation. Preserve historical assessment versions and submitted attempts; editing a published assessment must not silently rewrite historic results.

## 7. Assessment lifecycle
Support configured stages:
- Initial course pre-assessment.
- Optional module pre-assessment.
- Module post-assessment.
- Final course post-assessment.

Admin configuration determines which module stages exist and whether pre/post assessments reuse the same questions or use different questions aligned to equivalent learning objectives. The application must validate that the configured learning journey is coherent before publishing.

Question formats must be extensible and data-driven. Implement only formats whose authoring, learner rendering, validation and grading behavior are fully specified and tested. For descriptive/practical or otherwise non-objective responses, define an approved grading/review workflow; do not fabricate automatic marks.

## 8. Scoring and analytics
- Numerical scoring, percentage calculations, score differences and benchmark/KRA evaluation are deterministic application logic.
- Store raw responses and score calculation inputs/results with versioned rules.
- Define rounding, missing answers, partial credit, negative marking, maximum marks and retake aggregation explicitly.
- Display score change with clear units (for example, percentage points versus relative percentage change).
- AI may explain patterns and suggest learning actions but must not alter authoritative marks or benchmark status.
- Analytics must enforce authorization and use consistent definitions across dashboard and report views.

## 9. AI boundary
Use a provider adapter so the platform is not tightly coupled to one model vendor. Send only the minimum necessary assessment data. Validate model output against a strict schema, handle timeouts/rate limits and retain provenance (provider/model, prompt version, timestamp and status) as permitted by policy. Treat all learner text and uploaded content as untrusted data. Never execute model output. Clearly label AI-generated insights and provide a failure state when analysis is unavailable.

## 10. File handling
Store files outside the web root in private storage. Validate extension, MIME type, size and file signature where feasible. Generate opaque object keys, scan files where infrastructure supports it, and deliver through short-lived authorized URLs or an authenticated streaming endpoint. Never trust client-supplied filenames or paths.

## 11. Performance and deployment
Design for horizontal application scaling, database connection pooling, caching only where correctness permits, background jobs for expensive AI/report/certificate tasks, pagination and indexed queries. Define production capacity targets through load testing; do not invent traffic guarantees. Use separate development, staging and production environments, managed secrets, backups, health checks, rollback and database migration procedures.

## 12. Architecture decision records
For material decisions record: context, options, decision, consequences, date, owner and status. At minimum document:
- Framework and database.
- Authentication/session approach.
- File/object storage.
- AI provider and data handling.
- Background job mechanism.
- Hosting/deployment topology.
- Reporting/export decision.
- Assessment retake, timing and publication policies.
