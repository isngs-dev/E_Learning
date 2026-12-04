# Sprint Status

## Current sprint
**Sprint 0: Discovery and foundation**
Status: **COMPLETE, awaiting your review.** All exit criteria pass locally. CI has not run on a remote yet because no git host has been chosen (D-23), and nothing is committed. Sprint 1 does not start until you approve.

## Exit criteria (Sprints.md)
| Criterion | Result |
|---|---|
| App builds and runs locally | **Met.** `npm run build` passes; the API, worker and web run in dev mode and from the production Docker image |
| CI baseline is green | **Met locally.** Every CI step was run locally and passes (see below). `.github/workflows/ci.yml` is ready to commit; a remote run is pending D-23 |
| Architecture and design decisions documented | **Met.** ADRs 0001–0012, data model, decision register, traceability matrix, design tokens |
| No unapproved scope added | **Met.** No roles, domain tables, feature routes or excluded functionality |

## Tasks
| # | Task | State |
|---|---|---|
| 0.1 | git init, `.gitignore`, `.gitattributes`, `Claude.md` renamed to `CLAUDE.md` | Done (nothing committed yet) |
| 0.2 | npm workspaces, strict TypeScript 6.0.3, ESLint 10 (type-aware), Prettier | Done |
| 0.3 | Local Compose: PostgreSQL 18.7 with migrator and runtime roles | Done. S3 emulator and Mailpit deferred to the sprints that use them |
| 0.4 | API skeleton: config fails fast, structured logs with redaction and request IDs, problem+json errors, helmet/CSP, health endpoints, OpenAPI, graceful shutdown, same-origin SPA serving | Done |
| 0.5 | Drizzle migrations; first migration (`citext`); runtime privileges granted by the migration script | Done |
| 0.6 | Worker skeleton on pg-boss (no business jobs) | Done; graceful SIGTERM shutdown verified in the container |
| 0.7 | Web skeleton: tokens, self-hosted fonts, Button, StatusLabel and PageHeader components, live system status page, 404 page, route error page | Done |
| 0.8 | Vitest unit + integration, Playwright + axe at desktop, tablet and mobile sizes | Done |
| 0.9 | CI workflow (quality, secret scan, image build) | Done (not yet run remotely) |
| 0.9a | Render Blueprint draft | Done, at `infra/render/render.draft.yaml`; not applied |
| 0.10 | ADRs, README getting started, `.env.example`, contrast check script | Done |

Deviations from the approved plan are recorded in `docs/PROPOSAL_SPRINT_0.md` §8.1.

## Tests and results (run 2026-12-04, local, from a clean build)
| Command | Result |
|---|---|
| `npm run format:check` | PASS |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS (0 warnings) |
| `npm run check:contrast` | PASS: 26/26 token pairs meet WCAG 2.2 AA |
| `npm test` (unit) | PASS: 28/28 |
| `npm run test:integration` (real Postgres) | PASS: 6/6, including: the runtime role cannot run DDL; the worker's job queue runs on the runtime role; readiness returns 503 when the database is unreachable |
| `npm run build` | PASS |
| `npm run test:e2e` (production build, 3 viewports) | PASS: 23 passed, 1 skipped by design (keyboard journey on the mobile viewport) |
| `npm audit --audit-level=high` | PASS: 0 high/critical; 4 moderate in drizzle-kit's dev-only esbuild loader |
| gitleaks (directory scan) | 3 findings, all in the git-ignored local `.env` (generated local passwords). The CI scan runs on git history, which cannot contain `.env` |
| Docker image | Builds (423 MB); pre-deploy migration, web service and worker verified against local Postgres; runs as non-root |
| Dev mode | Vite dev server proxies `/health/ready` to the dev API correctly |

## Security, accessibility and performance notes
- Strict CSP: `script-src 'self'`, and `style-src 'self'` plus one hash for React Aria's fixed stylesheet. The E2E suite fails on any console error, including CSP violations.
- The runtime database role has DML only (verified by test). Error responses never expose internal detail (verified by test). Unsafe incoming request IDs are replaced (verified by test).
- Accessibility checks: skip link, landmarks, visible focus ring, status announced through `role="status"`, and status shown with text plus icon. axe reports no violations at three viewports.
- The JS bundle is about 150 kB gzipped (React, React Aria, Zod, router, TanStack Query). Route-level code splitting is planned for Sprint 1.
- Ignored install scripts: npm 12 blocks dependency install scripts by default, and Docker and CI use `--ignore-scripts`. Nothing needs them.

## Files changed
- Root: `package.json`, `package-lock.json`, `tsconfig*.json`, `eslint.config.js`, `vitest.config.ts`, `.prettierrc.json`, `.prettierignore`, `.editorconfig`, `.gitignore`, `.gitattributes`, `.dockerignore`, `.nvmrc`, `.env.example`, `README.md` (getting started), `CLAUDE.md` (renamed)
- `packages/contracts/`: health and problem-details schemas
- `apps/api/`: app factory, server, worker, config, logging, request IDs, errors, security headers, OpenAPI, static web serving, health module, database client, migration runner, first migration, unit and integration tests
- `apps/web/`: Vite/React app, design tokens and base styles, components, layout, system status page, 404 page, error page, API client, Playwright config and E2E specs
- `infra/`: `docker/compose.dev.yml`, `docker/postgres-init/`, `docker/Dockerfile`, `render/render.draft.yaml`, `scripts/check-contrast.mjs`, `scripts/dev.mjs`
- `.github/workflows/ci.yml`
- `docs/`: `adr/0001–0012` and index, plus updates to `PROPOSAL_SPRINT_0.md`, `TRACEABILITY.md`, `DECISION_REGISTER.md` and `DATA_MODEL.md` (formatting)

## Risks and decisions required
- **D-23**: git host and CI platform. Needed to run CI remotely and to open pull requests.
- **D-28**: Render and Spaces region (permanent). Needed before any hosted resource is created.
- **D-01**: Functional Scope of Work document still not supplied.
- Open decisions that block Sprint 1: none. D-16 and D-17 are approved. Sender-domain DNS (SPF/DKIM/DMARC) for SendGrid is needed before Sprint 1 exit.
- `npm run dev` (the combined runner) was not exercised interactively. Its two parts were verified separately.

## Next permitted step
After your review of Sprint 0 (and a commit, if you want one): **Sprint 1: Application shell and identity**. It covers authentication, sessions, password recovery, server-side RBAC, Admin and Learner shells, and user administration foundations.
