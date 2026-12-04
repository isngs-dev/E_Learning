# ADR 0006: Background jobs with pg-boss in PostgreSQL

- Status: Accepted
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Context

Upload verification, AI analysis, certificate rendering and email need retries and must not block requests.

## Decision

pg-boss 12.41 runs in the `pgboss` schema of the application database, with no Redis. `db:migrate` installs and upgrades that schema using the migrator role. The worker runs as a separate process from the same image, on the runtime role (`migrate: false`). Queues are created by migrations, so the runtime role never needs DDL. Partitioned queues are not used.

## Consequences

One fewer service to run and back up. If measured throughput needs it, a dedicated queue can be introduced behind the same job interfaces.
