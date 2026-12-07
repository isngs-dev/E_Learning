# Claude Code Project Instructions

## 1. Read before coding
At the start of every session, read:
1. `README.md`
2. `Architecture.md`
3. `Guardrails.md`
4. `Security.md`
5. `Design_System.md`
6. `Code_Style.md`
7. `Sprints.md`
8. `Testing.md`
9. `Agents.md`

Inspect the repository, package scripts, environment configuration, current branch and existing tests before proposing changes.

## 2. Core instruction
Build the E-Learning & Training Performance Analytics Platform as a production-grade application in small, verified increments. The approved functional scope is the source of truth. Do not silently add features or invent unresolved business policies.

## 3. Mandatory workflow
- Work only on the current sprint unless explicitly instructed otherwise.
- Before coding, summarize the sprint goal, relevant acceptance criteria, dependencies, files likely to change and test plan.
- If a requirement is ambiguous and affects data integrity, security, grading, learner access or irreversible behavior, stop and ask for clarification.
- Implement the smallest complete vertical slice.
- Run targeted tests after each meaningful change.
- At sprint completion run lint, typecheck, unit/integration tests, production build and relevant E2E tests.
- Fix failures before declaring completion.
- Update documentation and migration notes.
- Report actual test commands and results; never claim tests passed if they were not run.

## 4. Quality requirements
- Secure server-side authorization for every protected operation.
- Validate all external input.
- Keep scoring and benchmark calculations deterministic and tested.
- Keep AI advisory, with one product-owner exception (D-49, 2026-12-07): AI marks written (descriptive) answers against their rubric and that mark is final; if AI is unavailable an Admin grades. AI never sets pass marks, scoring rules or benchmark calculations, and never changes a grade once stored.
- Preserve historic assessment attempts and results.
- Protect uploaded files and learner data.
- Design accessible responsive interfaces with complete interaction states.
- Do not ship fake buttons, placeholder pages, dead links, debug routes or demo credentials.
- Use environment variables/secret management; never hardcode secrets.
- Do not run destructive commands or production migrations without explicit approval.

## 5. Design requirements
Follow `Design_System.md`. The UI must be professional, restrained, distinctive and task-focused. Avoid generic AI-generated color themes, purple/blue gradient-heavy styling, glassmorphism, excessive rounded cards, random gradients and decorative clutter. Use consistent typography, spacing, components and iconography.

## 6. Scope exclusions
Do not implement:
- Trainer role.
- Virtual classroom/video conferencing.
- Attendance tracking.
- Video watch-time or time-on-task tracking.
- Fixed course completion deadline.
- Any unapproved engagement metric.

## 7. Sprint state
Maintain a `SPRINT_STATUS.md` file during execution containing:
- Current sprint and status.
- Stories and acceptance criteria.
- Completed/in-progress/blocked items.
- Files changed.
- Tests and results.
- Risks and decisions required.
- Next permitted step.

Do not begin the next sprint until the current sprint's exit criteria pass or an explicit user-approved exception is recorded.

## 8. Production deployment
Do not deploy to production until the production readiness checklist, security review, backup/restore test, migration plan, rollback plan, staging UAT and explicit deployment approval are complete. Never claim zero downtime or a traffic capacity without measured evidence.

## 9. Final response format after each task
Report:
1. What was implemented.
2. Files/modules changed.
3. Tests executed and actual results.
4. Security/accessibility/performance considerations.
5. Known limitations and open decisions.
6. Exact next step.
