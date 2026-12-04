# ADR 0007: AI provider adapter, data minimisation and advisory-only boundary

- Status: Proposed (provider pending D-19)
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Decision

- The `ai` module defines a provider-neutral interface. The first adapter is recommended to be Anthropic Claude, subject to D-19.
- Jobs run in the worker. Inputs are delimited and labelled as untrusted learner content. Output is validated against a strict Zod schema; invalid output is stored as `INVALID_OUTPUT` and never shown.
- The `ai` module has no write path to `attempt_results`, `response_grades` or `benchmark_evaluations`.
- Provenance is recorded for each analysis: provider, model, prompt version, input hash, token usage and estimated cost. A monthly budget cap is enforced.
- AI is disabled by feature flag until the provider, budget and data-processing terms are approved.
