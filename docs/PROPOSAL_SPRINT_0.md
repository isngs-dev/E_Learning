# Sprint 0 — Technical Proposal for Review

Status: **APPROVED 2026-12-04** and implemented in Sprint 0. Deviations from the approved plan are listed in §8.1.

---

## 1. Repository inspection findings

| Item                     | Finding                                                                                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source code              | None. Repository contains only the 10 governance documents                                                                                           |
| Git                      | Not a git repository                                                                                                                                 |
| Functional Scope of Work | **Not present** (README expects it to be supplied). Interim scope = kickoff brief + README (D-01)                                                    |
| `Claude.md`              | Present; Windows resolves it as `CLAUDE.md`. Recommend renaming to `CLAUDE.md` when git is initialised so case-sensitive systems (CI, Linux) find it |
| Node.js                  | v24.21.0 (Active LTS line) with npm 12.2.1                                                                                                           |
| Docker                   | 29.8.0 + Compose v5.5.1 installed; **Docker Desktop engine is stopped** — must be running for local PostgreSQL/storage                               |
| pnpm / psql              | Not installed (not needed with the proposal below)                                                                                                   |
| Python                   | 3.14.7 (used only for tooling scripts, not the product)                                                                                              |

## 2. Recommended technology stack

Principle: a **TypeScript modular monolith** — one API process, one worker process from the same codebase, one SPA, one relational database. No microservices, no Redis, no extra queue broker.

Versions below are the current npm releases checked on 2026-12-04; exact versions are pinned in lockfiles at scaffold time.

| Concern                  | Choice                                                                  | Version       | Why                                                                                                                                                                      | Rejected alternatives                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Language                 | TypeScript (strict)                                                     | 6.0.3         | One language end-to-end; shared validated contracts                                                                                                                      | TS 7.0 — `typescript-eslint` 8.74 only supports TS < 6.1                                                                                        |
| Runtime                  | Node.js                                                                 | 24 LTS        | Already installed; LTS support window                                                                                                                                    | Bun/Deno — smaller ecosystem for auth/ORM tooling                                                                                               |
| Monorepo                 | npm workspaces                                                          | npm 12        | Zero extra tooling                                                                                                                                                       | pnpm/Turborepo — not needed at this size                                                                                                        |
| API framework            | Fastify                                                                 | 5.12          | Schema-first routes, fast, mature plugin ecosystem (helmet, rate-limit, cookie, swagger)                                                                                 | NestJS (heavier abstraction), Express (weaker typing/validation story), Next.js server actions (blurs the required frontend/backend separation) |
| Validation & contracts   | Zod + fastify-type-provider-zod                                         | 4.6 / 7.0     | One schema → runtime validation, TS types, and OpenAPI                                                                                                                   | Separate JSON Schema + types (duplication)                                                                                                      |
| API docs                 | @fastify/swagger (OpenAPI 3.1)                                          | 9.9           | Generated from the same Zod schemas, so docs cannot drift                                                                                                                | Hand-written docs                                                                                                                               |
| Database                 | PostgreSQL                                                              | 18            | Relational integrity, transactions, `uuidv7()`, JSONB for validated type-specific payloads, mature managed offerings everywhere                                          | MySQL (weaker JSON/constraint features), MongoDB (relational domain)                                                                            |
| ORM / migrations         | Drizzle ORM + drizzle-kit                                               | 0.45.4 / 0.31 | SQL-first, generated SQL migration files committed and reviewed, explicit transactions, thin runtime                                                                     | Prisma (heavier engine, less SQL control), Drizzle 1.0 (still RC)                                                                               |
| Authentication           | Better Auth (email + password, DB sessions)                             | 1.7           | Maintained library (Security.md §2), DB-backed revocable sessions, HttpOnly cookies, built-in login rate limiting, Drizzle adapter, SSO plugins available later (D-16)   | Lucia (deprecated), hand-rolled auth (forbidden), hosted IdP (cost/residency unknown — can be added later)                                      |
| Password hashing         | argon2id via @node-rs/argon2                                            | 2.2           | OWASP-recommended adaptive hash; prebuilt binaries for Windows/Linux                                                                                                     | bcrypt (72-byte limit)                                                                                                                          |
| Background jobs          | pg-boss                                                                 | 12.41         | Durable queue **inside PostgreSQL** — retries, scheduling, no Redis to operate                                                                                           | BullMQ (requires Redis)                                                                                                                         |
| File storage             | DigitalOcean Spaces (D-27 approved) via AWS SDK v3 with custom endpoint | 3.x           | S3-compatible: presigned GET/PUT, multipart (5 MiB–5 GB parts, 5 TB max), HTTP range requests for video; per-bucket limited keys; code stays portable to any S3 provider | Render disks (block scaling and zero-downtime deploys), local disk                                                                              |
| Upload verification      | `file-type` (magic-byte detection) + optional ClamAV                    | 22.3          | Signature check, not trusting extension/MIME (Security.md §5)                                                                                                            | —                                                                                                                                               |
| Certificate PDFs         | PDFKit (in worker)                                                      | 0.21          | Maintained, deterministic, no headless browser                                                                                                                           | pdf-lib (unmaintained since 2022), Puppeteer (heavy, larger attack surface)                                                                     |
| Frontend                 | React + Vite (SPA)                                                      | 19.3 / 8.4    | Authenticated app: no SEO need, simple static deploy, fast builds                                                                                                        | Next.js (SSR complexity not needed)                                                                                                             |
| Routing / data           | React Router (data mode) + TanStack Query                               | 8.5 / 5.108   | Route-level code splitting, loaders, cache + mutation states → consistent loading/error/success UI                                                                       | Redux (unneeded global state)                                                                                                                   |
| Accessible primitives    | React Aria Components                                                   | 1.23          | Strongest WCAG coverage (keyboard, focus, screen reader) for tables, dialogs, menus, date fields; **unstyled**, so the visual identity is ours                           | shadcn/Tailwind templates (the generic "AI SaaS" look we must avoid), MUI (heavy, recognisable look)                                            |
| Styling                  | CSS Modules + CSS custom-property design tokens                         | —             | No runtime cost, tokens enforce consistency                                                                                                                              | Tailwind (fine tool, but pushes toward templated look and utility sprawl)                                                                       |
| Icons                    | Phosphor Icons (one family, Regular weight)                             | 2.1           | Consistent professional family                                                                                                                                           | Mixing families; emoji                                                                                                                          |
| Charts                   | Chosen in Sprint 8 (candidate: Recharts or visx)                        | —             | Not added before it is needed                                                                                                                                            | —                                                                                                                                               |
| Logging                  | pino (structured JSON, redaction, request IDs)                          | 10.4          | Built into Fastify                                                                                                                                                       | —                                                                                                                                               |
| Unit / integration tests | Vitest                                                                  | 5.1           | Fast, TS-native, same config across apps                                                                                                                                 | Jest                                                                                                                                            |
| E2E + accessibility      | Playwright + @axe-core/playwright                                       | 1.65 / 4.14   | Cross-browser, mobile viewports, automated WCAG checks                                                                                                                   | Cypress                                                                                                                                         |
| Load testing             | k6 (Sprint 9)                                                           | —             | Scriptable, reports p50/p95/p99                                                                                                                                          | —                                                                                                                                               |
| Security scanning        | `npm audit` / OSV-Scanner, gitleaks, Semgrep in CI                      | —             | Dependency, secret and static analysis gates                                                                                                                             | —                                                                                                                                               |
| AI                       | Provider adapter; Anthropic Claude recommended as first provider (D-19) | —             | Strong structured-output support; adapter keeps vendor swappable                                                                                                         | —                                                                                                                                               |
| Email                    | Nodemailer over SMTP → SendGrid (prod/staging), Mailpit (local)         | —             | One code path for every environment; no vendor SDK (D-17 approved)                                                                                                       | SendGrid Web API SDK (extra dependency, no local equivalent)                                                                                    |
| Hosting                  | Render (D-18 approved)                                                  | —             | Docker web service + background worker + managed Postgres 18 with PITR                                                                                                   | —                                                                                                                                               |

## 3. Architecture

```mermaid
flowchart LR
  subgraph Browser
    SPA["React SPA<br/>Admin shell · Learner shell · Public verify"]
  end
  subgraph App["Render services — one Docker image"]
    API["API process (Fastify)<br/>/api/v1 · serves SPA static files"]
    WK["Worker process (pg-boss)<br/>upload verify · AI analysis · certificate PDF · email"]
  end
  DB[("Render Postgres 18<br/>app schema + pgboss schema")]
  S3[("DigitalOcean Spaces — private bucket<br/>quarantine/ · content/ · certificates/")]
  AI["AI provider<br/>(via adapter)"]
  MAIL["SendGrid (SMTP)"]

  SPA -- "same-origin HTTPS, HttpOnly session cookie" --> API
  SPA -- "short-lived presigned URL (download / multipart upload)" --> S3
  API --> DB
  API -- "presign only" --> S3
  API -- "enqueue jobs" --> DB
  WK --> DB
  WK --> S3
  WK --> AI
  WK --> MAIL
```

### 3.1 Backend module boundaries (`apps/api/src/modules/*`)

Each module = `routes.ts` (HTTP: authenticate → authorise → validate → call service → map result), `service.ts` (use cases, transactions), `repository.ts` (Drizzle queries), `policy.ts` (authorisation rules), `domain/` (pure logic where it exists).

| Module         | Owns                                                                                       | Depends on              |
| -------------- | ------------------------------------------------------------------------------------------ | ----------------------- |
| `identity`     | sign-in/out, sessions, password reset, role guard                                          | audit                   |
| `users`        | learner/admin accounts, activation/deactivation                                            | identity, audit         |
| `courses`      | courses, modules, topics, objectives, publishing validation                                | audit                   |
| `content`      | file objects, upload flow, resource metadata, authorised delivery                          | courses, enrolments     |
| `enrolments`   | enrolments, batches                                                                        | users, courses          |
| `assessments`  | question bank, question-type registry, versions, publication, attempts, responses          | courses, enrolments     |
| `grading`      | auto-grading, manual review queue, grade provenance                                        | assessments             |
| `progress`     | activity completion, derived course/module progress                                        | content, assessments    |
| `performance`  | **pure deterministic** scoring, pre/post delta, improvement band, benchmark/KRA evaluation | grading                 |
| `ai`           | provider adapter, prompts, output schemas, budget, visibility workflow                     | performance (read-only) |
| `analytics`    | aggregate read models for dashboards (one definition per metric)                           | performance, progress   |
| `certificates` | eligibility, issuance, PDF render job, verification                                        | progress, performance   |
| `audit`        | append-only audit events                                                                   | —                       |

**Question-type registry** (extensibility requirement): each type implements one interface — `authoringSchema`, `responseSchema`, `grade(itemPayload, response) → {awarded, max} | MANUAL_REVIEW`, and `redactForLearner(payload)` (strips answer keys). Adding a type = adding one registered module + its renderer component; the engine does not change. TS exhaustive `switch` over the type union catches missing handlers at compile time.

**AI boundary**: AI reads finalised results and responses; it writes only to `ai_analyses` / `ai_insights`. It has no code path to `attempt_results`, `response_grades` or `benchmark_evaluations`. Learner text is sent as delimited data, output is validated against a strict Zod schema, failures are recorded and never block learning or grading. Disabled by feature flag until D-19 is approved.

### 3.2 API structure

- REST, JSON, versioned under `/api/v1`. OpenAPI 3.1 at `/api/docs` (dev/staging; Admin-only in production).
- Errors: RFC 9457 `application/problem+json` with `requestId`; never stack traces, SQL or provider errors.
- Lists: `?page=&pageSize=` (max 100) + sort/filter allowlists; responses include `total`.
- Role-scoped route groups so deny-by-default is structural; ownership is still checked in every service call.

| Group                                    | Guard                           | Examples                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/auth/*`                         | public, rate-limited            | sign-in, sign-out, session, forgot/reset password                                                                                                                                                                                                                                                                                                 |
| `/api/v1/me`                             | any signed-in user              | own profile, change password                                                                                                                                                                                                                                                                                                                      |
| `/api/v1/admin/*`                        | `ADMIN`                         | `users`, `batches`, `courses`, `courses/:id/modules`, `modules/:id/topics`, `courses/:id/objectives`, `uploads`, `resources`, `questions`, `assessments`, `assessments/:id/versions`, `…/publish`, `grading-queue`, `benchmarks`, `enrolments`, `analytics/*`, `ai-analyses`, `certificate-templates`, `certificates`, `audit-events`, `settings` |
| `/api/v1/learner/*`                      | `LEARNER` + enrolment ownership | `dashboard`, `courses`, `courses/:id`, `resources/:id/access`, `resources/:id/completion`, `assessments/:id/attempts`, `attempts/:id`, `attempts/:id/responses`, `attempts/:id/submit`, `results`, `insights`, `certificates`, `certificates/:id/download`                                                                                        |
| `/api/v1/public/certificates/:reference` | public, rate-limited            | verification (limited fields, D-25)                                                                                                                                                                                                                                                                                                               |
| `/health/live`, `/health/ready`          | public, no data                 | liveness; readiness checks DB                                                                                                                                                                                                                                                                                                                     |

### 3.3 Security architecture (summary — detail in ADRs)

- **Sessions**: Better Auth DB sessions, cookie `__Host-` prefixed, `HttpOnly; Secure; SameSite=Lax`; rotated on sign-in; all sessions revoked on password reset, deactivation or role change.
- **CSRF**: SPA and API share one origin. State-changing requests require `Content-Type: application/json` and a matching `Origin` / `Sec-Fetch-Site: same-origin` header (OWASP-recognised defence), plus SameSite cookies.
- **Headers**: `@fastify/helmet` with strict CSP (self-hosted fonts and scripts only, no inline scripts), HSTS, `frame-ancestors 'none'`.
- **Rate limits**: Better Auth limiter (DB-backed) for auth endpoints; `@fastify/rate-limit` for the rest. Note: the general limiter is per-instance until a shared store is justified (risk R-04).
- **Uploads**: browser obtains a presigned multipart upload into `quarantine/` with a server-chosen opaque key and declared size; worker verifies size, magic bytes and allowlist, optionally scans, then moves to `content/` and marks `AVAILABLE`. Downloads use presigned GET URLs valid ≤ 5 minutes, issued only after enrolment check.
- **DB**: parameterised queries via Drizzle; runtime role without DDL; migrations run by a separate role.
- **Audit**: admin mutations, auth events, access denials, publishing, submissions, grading, certificate issue/revoke.

## 4. Folder structure

```
E-Learning/
├─ apps/
│  ├─ api/
│  │  ├─ src/
│  │  │  ├─ server.ts            # HTTP entrypoint
│  │  │  ├─ worker.ts            # job worker entrypoint
│  │  │  ├─ app.ts               # Fastify app factory (used by tests)
│  │  │  ├─ config/              # env schema (Zod), fails fast on missing config
│  │  │  ├─ plugins/             # auth, security headers, rate limit, errors, request id, openapi
│  │  │  ├─ modules/             # identity, users, courses, content, enrolments, assessments,
│  │  │  │                       # grading, progress, performance, ai, analytics, certificates, audit
│  │  │  ├─ db/                  # schema/*.ts, client, migrations/ (SQL)
│  │  │  ├─ jobs/                # job definitions and handlers
│  │  │  └─ lib/                 # errors, pagination, logger
│  │  └─ test/                   # integration tests (real Postgres)
│  └─ web/
│     ├─ src/
│     │  ├─ app/                 # router, providers, shells (AdminShell, LearnerShell)
│     │  ├─ design-system/       # tokens.css, fonts, components/
│     │  ├─ features/            # per-domain screens, hooks, API calls
│     │  └─ lib/                 # API client, formatting
│     └─ e2e/                    # Playwright journeys + axe scans
├─ packages/
│  └─ contracts/                 # shared Zod request/response schemas + types
├─ infra/
│  ├─ docker/                    # Dockerfile (multi-stage), compose.dev.yml
│  └─ scripts/                   # db reset (dev only), contrast check
├─ docs/                         # ADRs, data model, decision register, traceability, runbooks
├─ .github/workflows/ci.yml
├─ .env.example                  # dummy values only
└─ SPRINT_STATUS.md
```

## 5. Environments

|          | Development (local)                                                            | Test / CI                                 | Staging                                                     | Production                                                                                       |
| -------- | ------------------------------------------------------------------------------ | ----------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Purpose  | Feature work                                                                   | Automated gates                           | UAT, migration & rollback rehearsal                         | Live                                                                                             |
| Runtime  | `npm run dev` (API + Vite with `/api` proxy)                                   | CI runner                                 | Render web service + background worker (same image as prod) | Render web service (≥ 2 instances once load-tested) + background worker                          |
| Database | Postgres 18 in Docker Compose                                                  | Ephemeral Postgres service, reset per run | Render Postgres (paid), separate instance                   | Render Postgres (paid): PITR (3 days Hobby / 7 days Pro+) + scheduled `pg_dump` to bucket (D-29) |
| Storage  | Local S3 emulator in Compose (image chosen in Sprint 0 after licence check)    | Emulator, isolated bucket                 | Spaces bucket `…-staging`, own limited key                  | Spaces bucket `…-production`, own limited key, versioning on; DB backups in a separate bucket    |
| Email    | Mailpit (captures mail)                                                        | Mailpit / stub transport                  | SendGrid, separate API key, restricted recipients           | SendGrid, Mail-Send-only API key, authenticated sender domain, click tracking disabled           |
| AI       | Disabled or fake adapter (tests only)                                          | Fake adapter                              | Real provider, low budget cap                               | Real provider, budget + rate caps                                                                |
| Data     | Synthetic seed (dev only, clearly labelled, no default production credentials) | Synthetic fixtures                        | Synthetic only                                              | Real; first Admin created by a one-time CLI command, not a seed                                  |
| Secrets  | `.env` (git-ignored)                                                           | CI secrets                                | Render environment group (staging)                          | Render environment group (production), never shared with staging                                 |

Branching: trunk-based — short-lived feature branches → PR → CI green → merge to `main`; `main` deploys to staging; tagged releases promote the **same image** to production after approval.

### 5.1 Render deployment topology (D-18)

- Infrastructure as code: `render.yaml` Blueprint committed to the repo, defining per environment: web service (API + SPA static files, health check `/health/ready`), background worker (`node dist/worker.js`), Render Postgres, and an environment group for secrets.
- Staging and production are separate Render projects/environments with separate databases, buckets, SendGrid keys and secrets.
- All services and the database in **one region** (D-28) so the API and worker reach Postgres over Render's private network (internal URL). Render does not allow changing a service's or database's region later.
- Migrations run as a pre-deploy step with the migrator credentials; a failed migration aborts the deploy. Rollback = redeploy the previous image + documented backward-compatible migration policy (expand/contract).
- TLS and custom domain via Render managed certificates.
- Free plans are unsuitable for production (free databases have no recovery capability).

### 5.2 File storage on DigitalOcean Spaces (D-27)

- Buckets: one per environment (`staging`, `production`) plus a separate `backups` bucket (encrypted `pg_dump` files), ideally in a second region (D-31). Same Spaces region as the Render region (D-28) to keep latency low; Render→Spaces upload traffic is inbound to DigitalOcean and free.
- Access: objects use the `private` ACL; no bucket policy and no public-read objects. Runtime services use a **limited-access key** scoped to their own bucket (Read/Write/Delete). A full-access key is used only by an operator for one-time setup (CORS, versioning, lifecycle) and is never stored in Render.
- CORS: only the app's own origin, methods `GET, PUT`, headers needed for multipart uploads; `ETag` exposed.
- Spaces CDN stays **off** for this content: everything is private and delivered by short-lived presigned URLs (the CDN also caps presigned PUTs at 8100 KiB).
- Lifecycle: expire objects left in `quarantine/` after 7 days; remove incomplete multipart uploads after 7 days.
- Limits: 800 operations/second per bucket; the AWS SDK retries `503 Slow Down` with exponential backoff.
- Cost reference (DigitalOcean pricing page, 2026-11-17): $5/month includes 250 GiB storage and 1,024 GiB outbound transfer; then $0.02/GiB-month storage and $0.01/GiB transfer. Learner video downloads count as outbound transfer.
- Encryption at rest to be confirmed with DigitalOcean (D-30).

### 5.3 Email (D-17)

- Nodemailer SMTP transport configured by environment variables; SendGrid SMTP uses an API key restricted to Mail Send.
- Sender domain authentication (SPF, DKIM, DMARC) must be set up in DNS before password recovery is accepted in staging.
- **Click tracking disabled** for transactional mail, so password-reset and invitation tokens are never rewritten through a third-party tracking domain.
- Emails are sent by the worker via pg-boss with retries; failed sends never expose whether an email address exists (password-reset responses are identical either way).

## 6. Design system foundation (proposal)

Direction: calm, editorial, functional — a warm paper-neutral foundation, one deep petrol-green brand colour, ochre reserved for focus and data highlights. No gradients, no glass, restrained 6px radius, 1px borders instead of stacked shadows.

- **Typography**: IBM Plex Sans (UI and body; tabular numerals for scores) + IBM Plex Serif for page titles and certificates. Self-hosted (no third-party font CDN — CSP and privacy). Scale: 32 / 24 / 20 / 16 / 14 / 12 px.
- **Spacing**: 4px base (4, 8, 12, 16, 24, 32, 48, 64).
- **Tokens** (contrast computed 2026-12-04, WCAG 2.2 AA):

| Token                                | Value                             | Checked against                     | Ratio       |
| ------------------------------------ | --------------------------------- | ----------------------------------- | ----------- |
| `canvas`                             | `#F6F5F1`                         | —                                   | —           |
| `surface` / `surface-subtle`         | `#FFFFFF` / `#EEECE6`             | —                                   | —           |
| `text-primary`                       | `#1B1A17`                         | canvas                              | 15.95       |
| `text-secondary`                     | `#47443E`                         | canvas                              | 8.89        |
| `text-muted`                         | `#66625A`                         | canvas / surface-subtle             | 5.56 / 5.14 |
| `border` / `border-strong`           | `#DCD8CF` / `#857F73`             | border-strong vs surface (controls) | 3.98        |
| `brand` / `brand-hover` / `on-brand` | `#0D5C5A` / `#09474A` / `#FFFFFF` | on-brand vs brand                   | 7.79        |
| `focus` (2px ring)                   | `#B5620F`                         | surface / canvas                    | 4.45 / 4.08 |
| `success` / subtle                   | `#2C6A3A` / `#E6F1E8`             | each other                          | 5.61        |
| `warning` / subtle                   | `#8A5300` / `#F8EEDC`             | each other                          | 5.50        |
| `danger` / subtle                    | `#A6302B` / `#F8E5E3`             | each other                          | 5.62        |
| `info` / subtle                      | `#2B5880` / `#E4EDF5`             | each other                          | 6.31        |

Status is always shown with text + icon, never colour alone. Brand tokens are swappable if organisational branding is supplied (D-24).

- **Shells**: Admin = left sidebar (Courses, Learners, Enrolments, Assessments, Grading, Analytics, Certificates, Settings) + compact top bar. Learner = top navigation (My learning, Results, Certificates) with a "Continue where you left off" next-action panel; course view uses a persistent curriculum outline.

## 7. Architecture Decision Records to be written in Sprint 0

| ADR  | Decision                                                                                 | Status                           |
| ---- | ---------------------------------------------------------------------------------------- | -------------------------------- |
| 0001 | Modular monolith, TypeScript, npm workspaces                                             | Proposed                         |
| 0002 | Fastify + Zod contracts + OpenAPI                                                        | Proposed                         |
| 0003 | PostgreSQL 18 + Drizzle SQL migrations; naming/ID conventions                            | Proposed                         |
| 0004 | Better Auth DB sessions, argon2id, same-origin CSRF strategy                             | Proposed                         |
| 0005 | DigitalOcean Spaces private storage, quarantine-then-promote uploads, presigned delivery | Proposed (provider approved)     |
| 0006 | pg-boss background jobs (no Redis)                                                       | Proposed                         |
| 0007 | AI provider adapter, data minimisation, advisory-only boundary                           | Proposed (provider pending D-19) |
| 0008 | React SPA + React Aria Components + CSS-token design system                              | Proposed                         |
| 0009 | Render deployment (Blueprint, web + worker + Postgres), environment separation           | Proposed (region pending D-28)   |
| 0012 | Email via SendGrid SMTP, Mailpit locally                                                 | Proposed (provider approved)     |
| 0010 | Reporting/export — none until D-11 confirmed                                             | Proposed                         |
| 0011 | Assessment retake, timing, publication — configurable, restrictive defaults (D-02..D-04) | Proposed                         |

## 8. Sprint 0 implementation plan

**Goal**: a buildable, tested, CI-gated empty foundation plus the documentation baseline. **No product features.**

| #    | Task                                                                                                                                                                                                                    | Output                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| 0.1  | `git init`, `.gitignore`, `.gitattributes` (LF), rename `Claude.md` → `CLAUDE.md`                                                                                                                                       | Clean repo                           |
| 0.2  | npm workspaces: `apps/api`, `apps/web`, `packages/contracts`; strict `tsconfig` base; ESLint (flat config, typescript-eslint) + Prettier; `.editorconfig`; `engines: node 24`                                           | Lint/typecheck run across workspaces |
| 0.3  | `infra/docker/compose.dev.yml`: Postgres 18, S3 emulator, Mailpit — pinned image tags, local-only ports                                                                                                                 | `docker compose up` works            |
| 0.4  | API skeleton: env schema (fails fast), Fastify app factory, pino with redaction + request IDs, problem+json error handler, helmet/CSP, `/health/live` + `/health/ready` (DB ping), OpenAPI wiring, graceful shutdown    | Health endpoints + tests             |
| 0.5  | DB tooling: Drizzle config, migration runner script, first migration (extensions only: `citext`), separate migrator/runtime roles in local compose                                                                      | `npm run db:migrate`                 |
| 0.6  | Worker skeleton: pg-boss start/stop, no business jobs                                                                                                                                                                   | Worker boots and shuts down cleanly  |
| 0.7  | Web skeleton: Vite + React + Router, design tokens (`tokens.css`), self-hosted fonts, base components needed only to render a real "service status" page (Button, Status label, Page header) — no placeholder nav links | Builds, axe-clean                    |
| 0.8  | Test harness: Vitest (unit + integration against real Postgres), Playwright with one smoke test + axe scan at mobile and desktop widths                                                                                 | `npm test`, `npm run test:e2e`       |
| 0.9a | `render.yaml` Blueprint drafted (not applied — no deploy in Sprint 0)                                                                                                                                                   | Reviewed IaC file                    |
| 0.9  | CI workflow: install → lint → typecheck → unit → integration (Postgres service) → build → E2E smoke → `npm audit --audit-level=high` → gitleaks                                                                         | Green baseline                       |
| 0.10 | Docs: ADRs 0001–0011, `docs/TRACEABILITY.md`, `docs/DECISION_REGISTER.md`, `.env.example`, README "Getting started", design-token contrast check script                                                                 | Documentation baseline               |

**Sprint 0 acceptance criteria** (from `Sprints.md`):

1. `npm install && npm run dev` starts API + web locally against Compose services; `/health/ready` returns 200 with DB up and 503 with DB down.
2. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e` all pass locally; CI workflow passes (or runs locally via `act`-equivalent if no remote exists yet — D-23).
3. ADRs, data model, decision register and traceability matrix committed.
4. No feature, role, route or table outside the approved scope.
5. No secrets committed; `.env.example` contains dummy values only.

**Prerequisites from you before Sprint 0 execution**: approval of this stack; Docker Desktop started; answer to D-23 (git host) if CI should run remotely.

### 8.1 Deviations from the approved plan (recorded 2026-12-04)

| Planned                                            | Actual                                        | Reason                                                                                                                                                                                  |
| -------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compose includes Postgres, S3 emulator and Mailpit | Postgres only                                 | Storage (Sprint 2) and email (Sprint 1) are not used in Sprint 0. Each service is added, pinned and licence-checked by the sprint that first uses it, so no unused infrastructure ships |
| Postgres on local port 5432                        | Port 55432                                    | A locally installed PostgreSQL already listens on 5432                                                                                                                                  |
| `render.yaml` at repository root                   | `infra/render/render.draft.yaml`              | Keeps an unvalidated draft with placeholder region and plans away from Render's Blueprint auto-detection                                                                                |
| eslint-plugin-jsx-a11y                             | Not used                                      | It does not support ESLint 10. Accessibility is enforced by React Aria and axe scans at three viewports (ADR 0008)                                                                      |
| CSP `style-src 'self'`                             | `'self'` plus one SHA-256 hash                | React Aria injects one fixed stylesheet. It is allowed by exact hash, never `'unsafe-inline'` (ADR 0008)                                                                                |
| CI green on a remote                               | Same pipeline run locally; workflow committed | No git host yet (D-23). The GitHub Actions workflow runs the identical steps                                                                                                            |
| Status page as the Sprint 0 web increment          | Implemented at `/`                            | It is a functional page showing live readiness. It moves behind authentication or is replaced by sign-in in Sprint 1                                                                    |

## 9. Risks

| ID   | Risk                                                                                                | Mitigation                                                                                                     |
| ---- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| R-01 | Functional Scope of Work absent — interim scope may diverge from the approved document              | Supply the document (D-01); traceability matrix will be reconciled                                             |
| R-02 | Many open policies (D-02..D-07, D-14) affect grading and certificates — highest data-integrity risk | Configurable settings with restrictive defaults; versioned rules so later policy changes don't rewrite history |
| R-03 | Large video uploads/streaming without a CDN may be slow                                             | Direct-to-bucket multipart uploads and range requests; CDN decision after D-18/D-20                            |
| R-04 | Per-instance general rate limiter when horizontally scaled                                          | Auth limits are DB-backed; add shared store only if load tests show need                                       |
| R-05 | AI cost and data-protection exposure                                                                | Feature-flagged off until D-19; per-month budget cap; data minimisation; provenance logging                    |
| R-06 | Docker engine currently stopped on the dev machine                                                  | Start Docker Desktop before Sprint 0 execution                                                                 |
| R-07 | S3 emulator licensing/image availability changes                                                    | Verify and pin image in Sprint 0; production uses managed storage regardless                                   |
| R-08 | Render PITR window is short (3–7 days)                                                              | Scheduled logical backups to object storage with longer retention; restore rehearsal in Sprint 9               |
| R-09 | Render region is permanent; wrong choice forces a migration                                         | Decide D-28 before creating any Render resource                                                                |
| R-10 | Poor email deliverability blocks password recovery                                                  | Domain authentication before Sprint 1 exit; Admin can also trigger a reset link                                |
| R-11 | Spaces at-rest encryption not documented (D-30)                                                     | Confirm with DigitalOcean before production; DB backups encrypted by the app before upload                     |
| R-12 | Spaces has no built-in file backups (D-31)                                                          | Versioning + scheduled cross-region copy; restore rehearsal in Sprint 9                                        |
| R-13 | Two providers (Render + DigitalOcean) = two accounts, bills and incident channels                   | Document both in runbooks; storage access isolated behind one adapter                                          |
