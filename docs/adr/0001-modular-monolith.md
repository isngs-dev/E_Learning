# ADR 0001: Modular monolith in TypeScript with npm workspaces

- Status: Accepted
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Context

Greenfield repository. Two roles, one organisation, moderate expected scale (unmeasured, D-22). Architecture.md asks for a modular monolith unless measured scale justifies more.

## Options

1. Modular monolith, one language (TypeScript) — chosen.
2. Separate services per domain — rejected: operational cost with no measured need.
3. Polyglot backend (e.g. Python API + TS frontend) — rejected: duplicated contracts and tooling.

## Decision

One repository with npm workspaces: `apps/api` (API and worker entrypoints), `apps/web` (SPA), `packages/contracts` (shared Zod schemas). Backend organised by domain module (`routes` → `service` → `repository`, plus `policy` and pure `domain`). Node.js 24 LTS. TypeScript 6.0.3 in strict mode with `erasableSyntaxOnly`, so the API runs directly from source in development with Node's built-in type stripping and needs no extra runner.

## Consequences

- One deployable image; modules can be extracted later if measurements justify it.
- TypeScript 7.0 is not used: typescript-eslint 8.74 supports TypeScript below 6.1 only. Revisit when it adds support.
