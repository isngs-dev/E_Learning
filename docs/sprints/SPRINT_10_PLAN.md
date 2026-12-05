# Sprint 10 plan: performance

Status: **CLOSED** (commit `774f0e6`, CI run 47523876360; branch `sprint-10/performance`, started 2026-12-05 after Sprint 9 CI passed on `main`, run 47513023400). Results: `SPRINT_STATUS.md`; evidence: `docs/ops/PRODUCTION_READINESS.md` §5.

## 1. Goal

Close the load gap found in Sprint 9 (D-22, provisional: 200 concurrent users, p95 under 500 ms) without new features and without new dependencies:

- Fewer database queries behind the Admin dashboard, My courses, the course page and My results.
- Optional several API processes per instance.
- Re-run the Sprint 9 load test and report the measured result, met or not.

Every figure a user sees must stay exactly the same. Scoring, progress, benchmarks and certificate rules are not changed.

| Dependency      | State                                                                      |
| --------------- | -------------------------------------------------------------------------- |
| Sprint 9        | Closed, CI green (run 47513023400)                                         |
| Sprint 10 scope | Chosen 2026-12-05: performance work (no Sprint 10 existed in `Sprints.md`) |
| D-22 workload   | Provisional. Real learner numbers and usage pattern still to be confirmed  |
| D-28, D-29      | Open. Hosted numbers and the process count per instance wait for staging   |

## 2. Baseline (measured 2026-12-05, Sprint 9 build, warm, one request at a time)

| Request          |      SQL queries | Why                                                                  |
| ---------------- | ---------------: | -------------------------------------------------------------------- |
| Profile (`/me`)  |                2 | Session and user lookup (every signed-in request pays these)         |
| My courses       |    16 (1 course) | Per course: gating (6), progress (7) and certificate, run per course |
| Course page      |               20 | The same per-course reads, then modules, topics and resources again  |
| My results       |               11 | Course facts for one enrolment                                       |
| Admin dashboard  | 238 (21 courses) | Full course analytics loaded once per course (about 11 each)         |
| Course analytics |               10 | Course facts for every current enrolment (fixed count)               |

## 3. Stories and acceptance criteria

### S10.1 Admin dashboard in a fixed number of queries

- The course facts loader reads many courses at once. The dashboard uses one batched load for all listed courses.
- The query count no longer grows with the number of courses.
- Every dashboard figure is identical to the per-course analytics (test).

### S10.2 Learner pages without repeated reads

- My courses reads gating, progress and certificates for all the learner's courses in one batch: the query count no longer grows with the number of courses.
- The course page stops reading the same enrolment, modules and course rows more than once.
- Responses are identical before and after (recorded responses compared on the E2E database).

### S10.3 Several API processes per instance

- `WEB_CONCURRENCY` (default 1) starts that many API processes sharing the port. A process that dies is replaced.
- Documented: each process has its own connection pool, so processes × `DATABASE_POOL_MAX` must fit the database's connection limit.

### S10.4 Measure again

- Re-run `infra/scripts/load-test.mjs` (200 users, 120 s) at mean pauses of 10 s, 3 s and 1 s, with one process and with more.
- Record query counts and p50, p95, p99 per request type in PRODUCTION_READINESS.md §5 and update D-22. Local numbers only; no capacity claim.

## 4. Out of scope

- Caching sessions in the cookie: it would delay sign-out and deactivation, which today take effect at once.
- Caching results or analytics: risks showing stale grades.
- Schema changes or snapshot tables: not needed unless the measurements show it.

## 5. Test plan

- Unit and integration suites unchanged and passing; new integration test that dashboard rows equal per-course analytics.
- Before/after response comparison for every load-tested endpoint, across all E2E learners and courses.
- Query counts per endpoint before and after.
- Full gate at sprint end: format, lint, typecheck, contrast, unit, integration, build, E2E, Docker image, audit, gitleaks.
