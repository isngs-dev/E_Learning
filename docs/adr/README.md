# Architecture Decision Records

| ADR                                    | Title                                                                    | Status                                |
| -------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------- |
| [0001](0001-modular-monolith.md)       | Modular monolith in TypeScript with npm workspaces                       | Accepted                              |
| [0002](0002-api-contracts.md)          | Fastify API with Zod contracts and generated OpenAPI                     | Accepted                              |
| [0003](0003-database.md)               | PostgreSQL 18 with Drizzle SQL migrations and least-privilege roles      | Accepted                              |
| [0004](0004-authentication.md)         | Authentication: Better Auth, email + password, database sessions         | Accepted (implementation in Sprint 1) |
| [0005](0005-file-storage.md)           | DigitalOcean Spaces private storage with quarantine-then-promote uploads | Accepted (implementation in Sprint 2) |
| [0006](0006-background-jobs.md)        | Background jobs with pg-boss in PostgreSQL                               | Accepted                              |
| [0007](0007-ai-boundary.md)            | AI provider adapter, data minimisation and advisory-only boundary        | Proposed (provider pending D-19)      |
| [0008](0008-frontend-design-system.md) | React SPA, React Aria Components and a CSS-token design system           | Accepted                              |
| [0009](0009-deployment.md)             | Render deployment topology and environment separation                    | Accepted (region pending D-28)        |
| [0010](0010-reporting-export.md)       | Reporting and export                                                     | Accepted                              |
| [0011](0011-assessment-policies.md)    | Assessment retake, timing and result publication policies                | Proposed (D-02, D-03, D-04)           |
| [0012](0012-email.md)                  | Transactional email through SendGrid SMTP                                | Accepted (implementation in Sprint 1) |

Format: context, options, decision, consequences, date, owner, status (Architecture.md §12). Superseded ADRs are kept and marked, never deleted.
