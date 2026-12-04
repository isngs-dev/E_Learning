# Testing Strategy

## 1. Test pyramid
Use fast unit tests for domain rules, integration tests for persistence and service boundaries, and end-to-end tests for critical user journeys. Add contract, accessibility, security and performance testing where appropriate.

## 2. Unit tests
Cover:
- Assessment scoring for every supported question type.
- Partial credit, unanswered questions, rounding and maximum marks.
- Score delta and percentage-point calculations.
- Benchmark/KRA thresholds and boundary values.
- Course/module completion eligibility.
- Certificate eligibility.
- Assessment state transitions and publication rules.
- Validation schemas and authorization policy helpers.

## 3. Integration tests
Cover:
- Authentication/session persistence and logout.
- Role and resource-level authorization.
- Course/module/topic CRUD and ordering.
- File upload validation and authorized retrieval.
- Enrolment and course assignment.
- Assessment creation, versioning, attempt creation and submission.
- Transaction safety and duplicate submission handling.
- Analytics aggregation consistency.
- AI adapter schema validation, timeout and provider failure.
- Certificate generation and verification.

Use isolated test databases/storage. Tests must not depend on production services or real learner data.

## 4. End-to-end journeys
### Admin
1. Sign in.
2. Create a course.
3. Add modules, topics and learning resources.
4. Configure benchmarks and assessments.
5. Publish the course.
6. Create a learner and enrol them.
7. Review learner progress and analytics.
8. Configure certificate settings and inspect an earned certificate.

### Learner
1. Sign in.
2. View assigned courses.
3. Complete course pre-assessment.
4. Open learning resources and complete configured module activities.
5. Complete module pre/post assessments.
6. Complete final course post-assessment.
7. View permitted results and AI feedback.
8. Access earned certificate.

### Isolation and abuse
- Learner A cannot view Learner B's profile, attempts, results, reports or certificate.
- Learner cannot access Admin APIs by direct URL or crafted request.
- Unenrolled learner cannot access course materials or assessments.
- Repeated submission cannot create duplicate attempts/results.
- Invalid, oversized and malicious uploads are rejected or quarantined.

## 5. Accessibility and UX
- Automated accessibility scans on key routes.
- Keyboard-only completion of forms, navigation and assessments.
- Focus order, focus visibility and screen-reader labels.
- Contrast and non-color status checks.
- Mobile/tablet/desktop viewport checks.
- Loading, empty, error, validation and success state checks.
- Reduced-motion behavior.

## 6. Performance
Define service-level targets with stakeholders before claiming capacity. Test:
- Representative concurrent login and course browsing.
- Resource delivery and database query performance.
- Assessment submission bursts.
- Dashboard aggregation and pagination.
- AI queue throughput, timeout and retry behavior.
- Memory/CPU and database connection pool behavior.

Use realistic synthetic data and report test environment, workload, duration, p50/p95/p99 latency, error rate and resource utilization. Do not invent or promise traffic capacity without evidence.

## 7. Release gates
- Formatting, lint and type checks.
- Production build.
- Unit and integration suites.
- Critical E2E suite.
- Dependency, secret and static security scans.
- Authorization/IDOR tests.
- Accessibility review.
- Performance smoke test.
- Database migration and backup/restore validation.

## 8. Test data policy
Use synthetic users, courses, assessment responses and files. Never copy production personal data into development or test environments unless an approved anonymization process exists.
