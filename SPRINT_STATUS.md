# Sprint Status

## Current sprint

**Sprint 10: Performance** (branch `sprint-10/performance`). Status: **CLOSED.** Commit `774f0e6` on `main`, CI green (run 47523876360, 2026-12-05).

- **Plan, stories and acceptance criteria:** `docs/sprints/SPRINT_10_PLAN.md`.
- **Evidence:** `docs/ops/PRODUCTION_READINESS.md` §5.1.

`Sprints.md` ended at Sprint 9. On 2026-12-05 you chose performance work as Sprint 10, to close the load gap Sprint 9 measured (D-22). It is now recorded in `Sprints.md`.

**The platform is still not ready for production.** It needs the hosting decisions (D-28, D-29), staging and staging UAT, and your explicit approval to deploy.

## Exit criteria

| Criterion                                         | State                                                                                       |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Responses identical before and after on same data | Done: 522 recorded responses byte-identical, Sprint 9 build against Sprint 10 build         |
| Load test re-run at the Sprint 9 paces            | Done locally (PRODUCTION_READINESS.md §5.1)                                                 |
| All release-blocking tests pass                   | See tests below                                                                             |

## After Sprint 10: AI suggestions switched on locally (2026-12-05)

- The Sprint 7 AI analysis needed no code change. The request shape (`claude-haiku-5-5`, structured output, medium effort, refusal handling) matches the current API.
- Live check with your key, on the isolated test database only (synthetic learners): two analyses, one through the worker directly and one from the Admin screen. Both came back valid and waiting for review, about 7 s and $0.0006 each.
- `AI_ENABLED=true` added to your local `.env`; your key stays there and out of git.
- Staging and production keep AI off until your organisation accepts Anthropic's data-processing terms (D-19).

## After Sprint 10: Admin two-step sign-in made optional (2026-12-07)

- At your request, Admins are no longer forced to set up two-step sign-in. After sign-in, an Admin without it sees the set-up screen with **Not now**; it is offered again at the next sign-in, and **Account > Two-step sign-in** sets it up at any time.
- `ADMIN_MFA_REQUIRED` now defaults to false and production no longer refuses false. Set it to true to make two-step compulsory again (D-35 revised).
- Risk: an Admin account protected by a password alone. Recommended: decide before go-live whether production sets `ADMIN_MFA_REQUIRED=true`.
- Files: `config/env.ts` and its test, `identity/access.ts`, contracts `auth.ts` (`twoFactorEnabled` on the current user), web `AdminShell.tsx`, `Shell.tsx`, `TwoFactorSetup.tsx`, `AccountPage.tsx` and its CSS, `e2e/auth.spec.ts`, `e2e/setup.ts`, `.env.example`, `render.draft.yaml`, D-35, ADR 0004, PRODUCTION_READINESS, TRACEABILITY.
- Tests (2026-12-07): typecheck, lint and format PASS; unit 141/141; integration 99/99; build PASS; E2E `auth.spec.ts` 24 passed, 1 skipped (mobile keyboard, as before) at three viewports.

## Previous sprints

- **Sprint 9: Hardening and production readiness.** CLOSED. Commit `321072c` on `main`, CI green (run 47513023400, 2026-12-05).
- **Sprint 8: Dashboards, reporting and certificates.** CLOSED. Commit `38e165b`, CI green (run 47505345308).
- **Sprint 7: AI-assisted analysis.** CLOSED. Commit `df87989`, CI green (run 47498263568).
- **Sprint 6: Progress, scoring and benchmarks.** CLOSED. Commit `4065e0b`, CI green (run 47492862500).
- **Sprint 5: Learner assessment experience.** CLOSED. Commit `a945b65`, CI green (run 47482602867).
- **Sprint 4: Assessment authoring and configuration.** CLOSED. Commit `b38c311`, CI green.
- **Sprint 3: Learner management and enrolment.** CLOSED. Commit `d06a232`, CI green.
- **Sprint 2: Course, curriculum and content.** CLOSED. Commit `ebb34c9`, CI green.
- **Sprint 1: Application shell and identity.** CLOSED. Commit `56178be`, CI green.

## Stories

| Story                              | State | Evidence                                                                                                                                                                                         |
| ---------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S10.1 Dashboard in fixed queries   | Done  | Course facts loaded for many courses at once; id lists sent as one array parameter. Dashboard 238 → 20 queries (21 courses). Existing integration test checks every row against course analytics |
| S10.2 Learner pages, no repeats    | Done  | My courses batches gating, progress and certificates across courses: 293 → 15 queries for a learner on 23 courses; one course unchanged at 16                                                     |
| S10.3 Several API processes        | Done  | `WEB_CONCURRENCY` (default 1). Checked by hand: two processes start, a killed one is replaced, stopping the main process leaves none behind                                                      |
| S10.4 Measure again                | Done  | One process at about 60 requests/s: p95 396 ms overall (Sprint 9 build on the same data: 751 ms). Four processes: every request type under 500 ms at that pace                                 |

## Tests and results (run 2026-12-05, local, Windows 11)

| Command                                              | Result                                                                                                     |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `npm run format:check`                               | PASS                                                                                                       |
| `npm run typecheck`                                  | PASS                                                                                                       |
| `npm run lint`                                       | PASS (0 warnings)                                                                                          |
| `npm run check:contrast`                             | PASS                                                                                                       |
| `npm test` (unit)                                    | PASS: 141/141                                                                                              |
| `npm run test:integration` (Postgres 18 + SeaweedFS) | PASS: 99/99                                                                                                |
| `npm run build`                                      | PASS                                                                                                       |
| `npm run test:e2e` (3 viewports, ClamAV on)          | PASS: 98 passed, 5 skipped (viewport-specific skips, as before)                                                                                                    |
| Response comparison (Sprint 9 vs Sprint 10 build)    | PASS: 522 responses identical (dashboard, analytics per course and batch, enrolment figures, certificate facts, course page, results, My courses), including 4 learners on 23 courses |
| Load test (200 users, 120 s)                         | 0 % errors in every run. Results in PRODUCTION_READINESS.md §5.1                                           |
| `npm audit --audit-level=high --omit=dev`            | PASS: 0 high or critical; the same 4 moderate findings (esbuild through drizzle-kit)                                                                                                    |
| gitleaks (staged changes)                            | PASS: no leaks                                                                                                    |
| Docker image                                         | PASS: `elearning:sprint10` built, 658 MB (same as Sprint 9)                                                                                                    |

No database migration in this sprint.

## Security, accessibility and performance notes

- **Security:** no change to authorisation, sessions or data access rules. Session caching in the cookie was ruled out: it would delay sign-out and deactivation.
- **Accessibility:** no interface change.
- **Performance:**
  - Under load, Drizzle's SQL building took about 40 % of the API's CPU. Its `inArray` adds one parameter per id (about 2 ms of CPU per query at 200 ids); the loaders now send one array parameter.
  - Each API process opens up to about 20 database connections (its pool plus the job queue), so `WEB_CONCURRENCY` × 20 must stay within the database plan's limit.

## Files changed

- **API:** `modules/performance/service.ts` (batched facts loader, `coursesPerformance`, `learnerProgressMany`), `performance/dashboard.ts`, `attempts/service.ts` (`coursesProgress`), `courses/delivery.ts` (batched My courses), `server.ts` (several processes), `config/env.ts` and its test.
- **Scripts and infra:** `infra/scripts/load-test.mjs` (withdraws its Learners at the end), `infra/render/render.draft.yaml`, `.env.example`.
- **Docs:** `docs/sprints/SPRINT_10_PLAN.md` (new), `Sprints.md`, `docs/ops/PRODUCTION_READINESS.md` §5.1, `DECISION_REGISTER.md` (D-22), `TRACEABILITY.md` (R-NFR-02).

## Deviations from the plan

- The course page and My results still run 20 and 11 queries: their reads overlap with the progress loader, and merging them would mean rewriting the gating code for a small gain. The course page's p95 with one process at about 60 requests/s is 528 ms.

## Risks and decisions required

- **D-22 workload:** still provisional. Confirm the real learner numbers and usage pattern.
- **D-29 plans:** the number of API processes per instance follows the Render plan's CPUs and the database plan's connection limit. Measure on staging before choosing.
- **D-28 region and accounts:** needed for staging, staging UAT and production.
- **QR code** for authenticator set-up: still waiting on approval to add `qrcode`.
- **Rehearsal databases** `elearning_rehearsal_restore`, `elearning_rehearsal_s8` and `elearning_rehearsal_upgrade` remain in the local Postgres container (E2E data only); they can be dropped with your say-so.
- Still open from before: D-46, D-24, D-19, D-30, D-01, and the leftover worktree `.claude/worktrees/friendly-kalam-7519f3`, which holds copies of local secrets.

## Next permitted step

Sprint 10 is closed. `Sprints.md` has no Sprint 11: the next sprint needs your scope. Staging and production remain blocked on D-28 and D-29, staging UAT and explicit deployment approval.
