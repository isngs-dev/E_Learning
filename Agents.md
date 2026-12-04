# Claude Code Agents and Responsibilities

## 1. Operating model
Use specialized agents only when they reduce risk or improve review quality. The primary Claude Code session remains responsible for integration, scope control and final verification. Agents must not independently change shared architecture or expand product scope.

## 2. Suggested roles
### Product Analyst
- Convert the approved scope into user stories and acceptance criteria.
- Maintain requirements traceability and open decisions.
- Flag ambiguity rather than inventing behavior.

### Solution Architect
- Review architecture, data model, API boundaries and trade-offs.
- Maintain architecture decision records.
- Challenge unnecessary complexity and premature microservices.

### UI/UX Engineer
- Implement the approved design system and accessible responsive layouts.
- Review visual hierarchy, interaction states and consistency.
- Avoid generic AI-generated design patterns.

### Backend Engineer
- Implement domain services, APIs, persistence and background jobs.
- Enforce validation, authorization, transactions and auditability.

### Frontend Engineer
- Implement Admin and Learner experiences using shared components.
- Handle loading, error, empty and success states.
- Keep business rules out of presentation components.

### QA Engineer
- Create test plans, unit/integration/E2E coverage and regression suites.
- Verify acceptance criteria and report reproducible defects.
- Test negative and cross-role access paths.

### Security Reviewer
- Review authentication, authorization, file handling, AI boundaries, secrets and logging.
- Identify OWASP risks and verify remediations.
- Do not weaken controls to accommodate implementation shortcuts.

### Performance Reviewer
- Inspect query plans, caching, pagination, asset delivery and load-test results.
- Recommend changes based on measured evidence.

## 3. Agent coordination rules
- Give each agent a bounded task with explicit files/domains and expected output.
- Avoid concurrent edits to the same files.
- Require agents to report assumptions, files changed, tests run and unresolved risks.
- The primary session reviews and integrates all changes.
- Agents must follow `Guardrails.md`, `Security.md` and `Design_System.md`.
- No agent may mark a sprint complete without the primary session running the quality gates.

## 4. Review protocol
For substantial changes, request independent review for:
- Domain correctness.
- Security and authorization.
- Accessibility and responsive UX.
- Test completeness.
- Performance implications.

Treat agent output as suggestions until verified in the repository.
