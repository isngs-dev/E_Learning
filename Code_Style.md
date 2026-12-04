# Code Style

## 1. General rules
- Follow the repository's established conventions unless they conflict with security or maintainability.
- Use strict typing; avoid `any`, unsafe casts and suppressed compiler errors.
- Prefer small, cohesive modules and explicit dependencies.
- Keep business logic out of UI components and route handlers.
- Avoid duplicated rules, magic values and hidden side effects.
- Use descriptive names and consistent terminology from the functional scope.

## 2. Naming
- Components and types: `PascalCase`.
- Functions and variables: `camelCase`.
- Constants: `UPPER_SNAKE_CASE` where appropriate.
- Database tables/columns: one consistent convention selected at project start.
- Use domain terms consistently: `Course`, `Module`, `Topic`, `Assessment`, `Attempt`, `Response`, `Benchmark`, `Enrolment`, `Certificate`.
- Avoid ambiguous abbreviations.

## 3. Type and validation discipline
- Validate all external input at API boundaries.
- Reuse shared schemas for client/server contracts where practical.
- Distinguish create, update, read and internal domain types.
- Represent nullable/optional values intentionally.
- Use exhaustive handling for discriminated unions such as question types and assessment states.

## 4. Application structure
- Organize by domain/feature, not only by file extension.
- Keep UI, application services, domain rules and infrastructure adapters separated.
- Route handlers should authenticate, authorize, validate, call a use case and map the result.
- Database access belongs in repositories/data-access modules.
- External integrations must be wrapped behind adapters.

## 5. UI conventions
- Build reusable accessible components from the documented design system.
- Use semantic HTML and proper labels, focus states and keyboard behavior.
- Include loading, empty, error, success and disabled states.
- Prevent accidental double submission on critical actions.
- Use consistent form validation and actionable error messages.
- Avoid overly dense dashboards, gratuitous animation, decorative gradients and generic AI-generated visual tropes.

## 6. API and error handling
- Use consistent response and error formats.
- Never expose stack traces, SQL, secrets or internal provider errors to users.
- Log a correlation/request ID, not sensitive payloads.
- Make retries safe; use idempotency controls for operations that may be repeated.
- Paginate list endpoints and enforce server-side limits.

## 7. Database
- All schema changes use version-controlled migrations.
- Add indexes based on access patterns and query plans.
- Use transactions for enrolment, assessment submission, scoring and certificate issuance where required.
- Never modify historic attempts as a side effect of editing a course or assessment.
- Seed only clearly identified development/demo data; never seed production with default credentials.

## 8. Comments and documentation
- Explain why for non-obvious business rules; do not narrate obvious code.
- Document public interfaces and complex scoring formulas.
- Update architecture, API and operational docs when behavior changes.
- Keep TODOs linked to an issue or sprint item with an owner/context.

## 9. Quality gates
Before a sprint is marked complete:
- Formatting and lint pass.
- Type checking/build pass.
- Relevant unit and integration tests pass.
- E2E tests cover critical user journeys.
- No unresolved high/critical security findings.
- No secrets or sensitive learner data in logs.
- Documentation and migration notes are updated.
