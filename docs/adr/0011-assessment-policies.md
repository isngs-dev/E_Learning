# ADR 0011: Assessment retake, timing and result publication policies

- Status: Accepted, with changes (D-02, D-03, D-04 decided 2026-12-04)
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Decision

These policies are configuration, not code. Until stakeholders confirm, they default to the most restrictive safe option:

- one attempt per assessment version, with an Admin-granted extra attempt that is audited
- no time limit
- results held until an Admin releases them
- answer keys never shown

Rule versions are stored with every result, so later policy changes never rewrite history.

## Outcome (2026-12-04)

Decided in Sprint 5; see `DECISION_REGISTER.md`. D-02: one attempt, an Admin may grant another, the latest graded attempt counts. D-03, revised: every assessment has an Admin-set time limit (1–480 minutes) counted from the start of the attempt; at expiry the server submits the saved answers. D-04: results show once fully graded. Each version records the policy it was published with, so versions published earlier keep their rules.
