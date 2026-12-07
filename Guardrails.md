# Guardrails

## 1. Product scope guardrails
- Implement only the two approved roles: Admin and Learner.
- Do not add Trainer, instructor, moderator or super-admin roles unless formally approved.
- Do not add virtual classrooms, attendance, video watch-time, time-on-task or engagement tracking.
- Do not impose a fixed course completion deadline.
- Do not silently convert open stakeholder questions into product requirements.

## 2. Open decisions requiring confirmation
Track these as decision items and use safe, configurable defaults only where implementation cannot proceed:
1. Whether learners may download performance reports (currently remains for confirmation).
2. Assessment attempt limits and retake rules.
3. Assessment-specific time limits (course completion itself has no fixed time limit).
4. Result publication settings.
5. Whether AI recommendations are shown directly to learners or require Admin review.
6. Exact supported question formats and grading/review workflow for descriptive/practical responses.
7. Certificate eligibility rules and required certificate fields.
8. Any organization/tenant model, branding and data retention requirements not defined in the scope.

Do not make irreversible architectural choices that prevent these decisions from being configured later.

## 3. Build discipline
- Inspect the repository before changing it.
- Produce a plan and identify dependencies before implementation.
- Work one sprint at a time.
- Do not start a later sprint while the current sprint has failing required checks.
- Avoid broad rewrites and unrelated refactors.
- Do not leave fake buttons, placeholder links or nonfunctional controls.
- Do not claim a feature is complete unless it is implemented and tested.
- Never fabricate sample data in production.

## 4. Data and AI guardrails
- Treat learner submissions, uploaded documents and model outputs as untrusted.
- Do not use AI output as the source of truth for numeric grades, pass/fail status or benchmark calculations, except the AI mark for a written answer against its rubric (D-49, approved by the product owner 2026-12-07). That mark is stored as an `AI` grade with provenance; totals, pass/fail and benchmarks are still calculated deterministically from the stored grades.
- Never expose one learner's data to another learner.
- Do not use learner data for model training unless there is explicit, documented authorization and consent.
- Minimize data sent to AI providers and document the data flow.
- Do not reveal hidden prompts, secrets or internal system configuration to users.

## 5. Operational guardrails
- No production secrets in source control, client bundles, logs or documentation.
- No destructive production database operation without explicit approval, backup and rollback plan.
- No direct production deployment from an unreviewed branch.
- No disabling security controls to make tests pass.
- No bypassing authorization in development endpoints that could ship to production.
- Use feature flags for incomplete or high-risk capabilities.
- Keep dependencies maintained and remove unused packages.
