# ADR 0009: Render deployment topology and environment separation

- Status: Accepted (region pending D-28)
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Decision

- One Docker image (`infra/docker/Dockerfile`, `node:24.21.0-trixie-slim`, non-root `node` user) runs:
  - the web service: API plus SPA, health check `/health/ready`
  - the background worker
  - the pre-deploy migration
- The Blueprint draft is at `infra/render/render.draft.yaml`. It is deliberately not at the repository root and is not applied.
- Staging and production are separate: separate databases, Spaces buckets, SendGrid keys and environment groups. Environments use synthetic data, except production.
- Deploys are manual (`autoDeploy: false`) until CI is connected and release approval is defined.
- Rollback: redeploy the previous image. Migrations follow expand/contract, so the previous image stays compatible.
