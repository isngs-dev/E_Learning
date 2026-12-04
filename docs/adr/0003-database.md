# ADR 0003: PostgreSQL 18 with Drizzle SQL migrations and least-privilege roles

- Status: Accepted
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Context

The domain is relational: enrolments, versioned assessments, attempts and results that must stay immutable.

## Decision

- PostgreSQL 18 (Render Postgres in hosted environments, 18.7 locally).
- Drizzle ORM 0.45.4 and drizzle-kit 0.31. Migrations are SQL files in `apps/api/drizzle`, committed and reviewed. Drizzle 1.0 is not used while it is a release candidate.
- Naming: `snake_case` plural tables, `uuidv7()` primary keys, `timestamptz`, `numeric` for marks. See `docs/DATA_MODEL.md`.
- Two roles. The **migrator** owns the schema and runs DDL. The **runtime** role gets DML only. `db:migrate` grants runtime privileges, including default privileges, so every environment is configured by the same code.
- Migrations run as Render's pre-deploy command; a failure aborts the deploy.

## Consequences

- An injection or bug in the running application cannot alter the schema (verified by an integration test).
- Render Postgres provides one default user. A runtime role must be created by runbook before production; until then `DATABASE_RUNTIME_ROLE` is unset and both URLs use the default user.
