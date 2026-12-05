# Sprint Status

## Current sprint

**Sprint 7: AI-assisted analysis** (branch `sprint-7/ai-analysis`). Status: **IMPLEMENTED, awaiting review.** All local exit gates pass (below). Not yet committed or pushed; CI has not run on this sprint.

Plan, stories and acceptance criteria: `docs/sprints/SPRINT_7_PLAN.md`. Data flow and privacy review: `docs/adr/0007-ai-boundary.md`. Decisions approved 2026-12-05:

- D-05: an Admin reviews first; the learner sees only an analysis an Admin approved.
- D-19: Anthropic, model Claude Haiku 5.5 (`claude-haiku-5-5`); an Admin requests each analysis; monthly cap per environment, default $50. **AI stays off (`AI_ENABLED=false`) until the organisation accepts Anthropic's data-processing terms.**
- D-45: what is sent to the provider (no names, emails, batches, answer keys or rubrics).

## Exit criteria

| Criterion | State |
| --- | --- |
| AI output cannot modify marks or benchmark status | Done: the AI module writes only `ai_analyses` (boundary unit test); integration test confirms the attempt result is unchanged after analyses |
| Schema validation, prompt-injection tests and privacy review pass | Done: structured output plus Zod validation (invalid replies stored, never shown); injection unit and integration tests; privacy review in ADR 0007 |
| AI unavailability does not block core learning workflows | Done: provider failures are stored as failed; learner course, results and performance keep working (integration); E2E runs with AI switched off |

## Previous sprints

- **Sprint 6: Progress, scoring and benchmarks.** CLOSED. Commit `4065e0b` on `main`, CI green (run 47492862500, 2026-12-05).
- **Sprint 5: Learner assessment experience.** CLOSED. Commit `a945b65`, CI green (run 47482602867).
- **Sprint 4: Assessment authoring and configuration.** CLOSED. Commit `b38c311`, CI green.
- **Sprint 3: Learner management and enrolment.** CLOSED. Commit `d06a232`, CI green.
- **Sprint 2: Course, curriculum and content.** CLOSED. Commit `ebb34c9`, CI green.
- **Sprint 1: Application shell and identity.** CLOSED. Commit `56178be`, CI green.

## Stories

| Story | State | Evidence |
| --- | --- | --- |
| S7.1 Request an analysis | Done | "Generate AI analysis" on the learner performance page queues a worker job. Refused when AI is off, nothing is graded yet, the budget is used up, or one is already being prepared. A request whose job was lost stops blocking after 15 minutes. Audited |
| S7.2 Data minimisation | Done | Only course, objectives, figures and graded questions with the learner's answers; long text shortened; learner text escaped inside a labelled data block |
| S7.3 Output, failures, cost | Done | Strict schema; failures stored as unavailable, refused or invalid output without retry loops; provenance (model, prompt version, input hash, tokens, estimated cost); monthly cap |
| S7.4 Review | Done | Approve or reject once, audited; the learner sees the latest approved analysis as "Study suggestions", labelled as AI-generated and checked by an administrator |
| S7.5 Boundary | Done | Write boundary test; learning unaffected when AI fails or is off |

## Tests and results (run 2026-12-05, local, Windows 11)

| Command | Result |
| --- | --- |
| `npm run format:check` | PASS |
| `npm run typecheck` | PASS (contracts, API, web) |
| `npm run lint` | PASS (0 warnings) |
| `npm run check:contrast` | PASS |
| `npm test` (unit) | PASS: 120/120 (6 new) |
| `npm run test:integration` (Postgres 18 + SeaweedFS) | PASS: 86/86 (2 new journeys) |
| `npm run build` | PASS |
| `npm run test:e2e` (3 viewports) | PASS: 92 passed, 5 skipped by design. The extended performance journey was rerun on its own after the last change: 3/3 |
| `npm audit --audit-level=high --omit=dev` | PASS: 0 high or critical; the same 4 moderate findings |
| gitleaks | Git history: no leaks. Working folder: findings only in git-ignored local files (`.env`, `apps/web/e2e/.auth/`, the leftover `.claude/worktrees/` folder); none in tracked or changed files |
| Docker image | Builds: 640 MB (Sprint 6: 602 MB; the Anthropic SDK and its dependencies) |
| `npm run db:migrate` (your dev database) | Applied `0009` (one new table, `ai_analyses`, and the `ai.analyse` job queue); no data changed |

No call was made to the real Anthropic API: tests use a stand-in provider, and AI is off in every environment.

**Unit tests cover:** cost per model and rate card (Haiku's dearer card above 100K-token prompts, rounding up); the budget boundary and month start; no answer keys or rubrics in the data, right/wrong and shortening; a learner answer that tries to close the data block stays escaped and round-trips; schema validation rejects malformed, extra-long and incomplete replies; the AI module writes only `ai_analyses`.

**Integration tests cover:** nothing to analyse before grading; queue, one at a time, audit; what was sent has no name, email or rubric and keeps the injection text escaped; ready for review with cost $0.0015 and provenance; the learner sees nothing until approval; 401, 403 and 404; approve once, then 409 for approve or reject; the learner sees the approved analysis; a later rejected analysis does not replace it; marks unchanged. Failures: provider error, invalid output and refusal stored with their cost and never shown; learning and performance still work; switched off and over budget refused at request time and in the worker; stale request recovery.

**E2E covers (desktop, tablet, phone):** with AI switched off the Admin sees the reason, a disabled button and "No analysis yet", and the learner has no suggestions. A finished analysis (stored as the worker would) shows "Waiting for your review"; the Admin approves it and the learner's course page shows "Study suggestions" with the AI label. axe and horizontal-scroll checks on each screen.

## Security, accessibility and performance notes

- **Access:** all AI routes are Admin-only under the deny-by-default rule; the learner gets the approved text only through their own course.
- **Secrets:** `ANTHROPIC_API_KEY` is read by the worker only, from the environment or secret store; never logged. Logs carry the analysis id, token counts and error kind, never the prompt.
- **Untrusted content:** learner text is escaped data; the output is four plain-text fields rendered as text, never HTML or links, and an Admin reads it before a learner can.
- **Cost:** monthly cap per environment; the SDK's two retries are the only retries.
- **Accessibility:** labelled section and buttons; status shown as text and icon; the "being prepared" message is a live status; results refresh every 4 seconds while an analysis is being prepared.
- **Performance:** the analysis runs in the worker, not the request. Learner course page: one extra small query. Bundles (gzipped): learner performance 3.6 kB (was 1.9 kB), learner course 5.4 kB, entry about 159 kB.

## Files changed

- **Contracts:** `ai.ts` (new); `courses.ts` (learner course `insight`); `performance.ts` (results carry `attemptId`); `index.ts`.
- **API:**
  - Schema `db/schema/ai.ts` (new) and migration `drizzle/0009_ai_analyses.sql`.
  - `modules/ai/{rules,provider,service,routes}.ts` and `rules.test.ts` (new); `jobs/queues.ts` (`ai.analyse`); `worker.ts`; `app.ts`; `config/env.ts` (`AI_ENABLED`, `AI_MONTHLY_BUDGET_USD`, `AI_MODEL`, `ANTHROPIC_API_KEY`); `courses/delivery.ts` (approved insight); `performance/service.ts` (`attemptId`).
  - Dependency: `@anthropic-ai/sdk` 1.17.0 (exact).
  - Tests: `test/attempts.test.ts` (AI analysis journeys).
- **Web:** `features/performance/AiAnalysisSection.tsx` and `InsightView.tsx` (new); learner performance page; learner course page ("Study suggestions"); `api.ts`; styles; `e2e/attempts.spec.ts`.
- **Config and docs:** `.env.example`; `infra/render/render.draft.yaml`; ADR 0007 (accepted, data flow, privacy review); `SPRINT_7_PLAN.md`; `DECISION_REGISTER.md` (D-05, D-19 approved; D-45 added); `DATA_MODEL.md`; `TRACEABILITY.md` (R-AI-01 to 03 done).

## Deviations from the plan

- One table, no `ai_insights` (`DATA_MODEL.md`): the insight is short, validated JSON shown as text; nothing queries its parts.
- No course or cohort analysis and no analysis of uploaded files; not requested for this sprint.

## Risks and decisions required

- **Provider terms (D-19):** the organisation must accept Anthropic's commercial terms and data processing addendum, and confirm retention and region, before `AI_ENABLED=true` anywhere. Until then AI cannot be shown working live.
- **Leftover worktree:** `.claude/worktrees/friendly-kalam-7519f3` is still on disk (already merged); it holds copies of git-ignored local secrets. Can be removed with `git worktree remove` with your say-so.
- **D-37** antivirus, **D-28** region, **D-30** encryption at rest, **D-35** Admin MFA: before staging or production.
- **D-07** certificate criteria and **D-11** learner report downloads: needed for Sprint 8.
- **D-01** Functional Scope of Work document still not supplied.

## Next permitted step

The user reviews Sprint 7 and asks for a commit and push; CI must then pass on GitHub. Sprint 8 (dashboards, reporting and certificates) starts only after that, and needs D-07 and D-11.
