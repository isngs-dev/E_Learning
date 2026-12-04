# E-Learning & Training Performance Analytics Platform

## Project purpose
A centralized, self-paced e-learning and training performance analytics platform for administrators and learners across multiple locations. It supports course delivery, configurable assessments, progress tracking, rule-based performance evaluation, AI-assisted recommendations and course completion certificates.

## Documentation map
- `Architecture.md` — system boundaries, components, domain model and technical architecture.
- `Code_Style.md` — coding conventions and quality expectations.
- `Design_System.md` — visual direction, UI patterns, accessibility and interaction rules.
- `Guardrails.md` — scope exclusions, open decisions and development constraints.
- `Security.md` — security and privacy requirements.
- `Sprints.md` — sprint plan, exit criteria and Definition of Done.
- `Testing.md` — unit, integration, E2E, accessibility, security and performance testing.
- `Agents.md` — suggested specialized engineering/review roles.
- `Claude.md` — persistent instructions for Claude Code sessions.

## Roles
1. Admin
2. User / Learner

No additional role is in the approved scope.

## Core learner journey
Admin creates and publishes a course, organizes modules/topics, uploads resources, configures assessments and benchmarks, then enrols learners. A learner completes the initial course pre-assessment, studies at their own pace, completes configured module assessments and the final course post-assessment. The platform calculates scores and benchmark results, generates AI-assisted insights and issues a certificate when configured completion criteria are met.

## Scope exclusions
Live virtual classrooms, video conferencing, attendance tracking, video watch-time tracking, time-on-task tracking and fixed course completion deadlines are excluded.

## Open stakeholder confirmations
- Learner download of performance reports.
- Assessment attempt limits and retake rules.
- Assessment-specific time limits.
- Result publication settings.
- Direct learner display versus Admin review of AI recommendations.
- Detailed question format catalogue and grading/review workflow for descriptive/practical responses.
- Certificate criteria and required fields.

Track decisions and approvals before finalizing affected behavior.

## How to start with Claude Code
1. Place these files in the project root.
2. Add the approved functional scope document to the project context (or provide it to Claude Code).
3. Open Claude Code in the repository root.
4. Ask it to inspect the repository and complete Sprint 0 only.
5. Review its proposed stack, architecture decisions, plan and acceptance criteria before approving implementation.
6. Continue sprint by sprint, requiring tests and quality gates at every exit.
7. Use `CLAUDE.md` as persistent project guidance (renamed from `Claude.md` in Sprint 0; it is the single canonical version).

## Production principle
“Production-ready” is an evidence-based release state, not a prompt claim. Require passing tests, security review, accessibility checks, performance/load-test evidence, backups, monitoring, staging UAT, rollback readiness and explicit deployment approval.

## Getting started (local development)

Prerequisites: Node.js 24 (see `.nvmrc`), Docker Desktop running.

```powershell
npm ci
Copy-Item .env.example .env   # then replace every change-me value
npm run services:up           # PostgreSQL 18 on 127.0.0.1:55432, Mailpit on :1025 / :8025, SeaweedFS (S3) on :58333
npm run db:migrate
npm run dev                   # API on :3000, job worker, web app on http://127.0.0.1:5173
```

Port 55432 is used so the project does not clash with a locally installed PostgreSQL on 5432.

**First Admin.** There are no default accounts. Create the first Admin once per environment:

```powershell
npm run admin:create -w @elearning/api -- --email you@example.com --name "Your Name"
npm run storage:setup -w @elearning/api   # once: creates the local bucket and its upload CORS rule
```

The worker emails a set-password link. Locally every email is caught by Mailpit: open http://127.0.0.1:8025. In hosted environments run `node apps/api/dist/cli/create-admin.js …` from a shell on the web service. The command refuses to run when an Admin already exists; further Admins are invited from the Users screen.

| Command | Purpose |
|---|---|
| `npm run lint` / `npm run format:check` | ESLint (type-aware) and Prettier |
| `npm run typecheck` | TypeScript across all workspaces |
| `npm test` | Unit tests (no database) |
| `npm run test:integration` | Integration tests against the isolated `elearning_test` database |
| `npm run build` | Production build of contracts, API and web |
| `npm run test:e2e` | Playwright + axe at desktop, tablet and mobile sizes, against the production build with the worker, Mailpit and the storage emulator (run `npm run build` and `npm run services:up` first; first run: `npx playwright install chromium`). Resets the test database |
| `npm run check:contrast` | WCAG 2.2 AA contrast check of the design tokens |
| `npm run services:down` | Stop local services |

Container image: `docker build -f infra/docker/Dockerfile .` — see `docs/adr/0009-deployment.md`.

Further documentation: `docs/PROPOSAL_SPRINT_0.md` (approved architecture), `docs/DATA_MODEL.md`, `docs/DECISION_REGISTER.md`, `docs/TRACEABILITY.md`, `docs/adr/`.
