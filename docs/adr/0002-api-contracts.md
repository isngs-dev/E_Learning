# ADR 0002: Fastify API with Zod contracts and generated OpenAPI

- Status: Accepted
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Context

Requirements: strong frontend/backend separation, server-side validation of all input, consistent errors, API documentation.

## Decision

- Fastify 5.12 with `fastify-type-provider-zod` 7.0 and Zod 4.6. Route schemas validate input and serialise output.
- OpenAPI 3.1 is generated from the same schemas by `@fastify/swagger` 9.9 at `/api/docs/openapi.json`. It is not exposed in production until an authenticated Admin route exists (Sprint 1).
- Errors use RFC 9457 `application/problem+json` and always carry `requestId`. Unexpected errors return a generic 500 and are logged server-side.
- Request ids come from a safe upstream `x-request-id`, otherwise a generated UUID, and are echoed on every response.
- REST under `/api/v1`, with role-scoped groups `/admin` and `/learner`, `/public` and `/auth`.

## Consequences

Documentation cannot drift from validation. Business logic stays out of route handlers.
