# Sprint 9 plan: hardening and production readiness

Status: **IMPLEMENTED, awaiting review** (branch `sprint-9/hardening`, started 2026-12-05 after Sprint 8 CI passed on `main`, run 47505345308). Results: `SPRINT_STATUS.md`; evidence: `docs/ops/PRODUCTION_READINESS.md`.

## 1. Goal

Make the platform ready to deploy: Admin accounts protected by a second factor, uploads scanned for malware, measured performance at a provisional load, a security review with findings fixed, and backup, restore, migration and rollback rehearsed with written runbooks. Staging and production are prepared but not created: there are no hosting accounts yet and the region (D-28) cannot be changed once chosen.

| Dependency                    | State                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------- |
| Sprints 1–8                   | Done, CI green                                                                |
| D-28 hosting region, accounts | Answered 2026-12-05: not ready. Prepare locally; staging and production later |
| D-35 Admin MFA                | Answered 2026-12-05: authenticator app required for Admins                    |
| D-37 antivirus                | Answered 2026-12-05: ClamAV scan before a file becomes available              |
| D-22 workload                 | Answered 2026-12-05: provisional 200 concurrent users, p95 under 500 ms       |

## 2. Stories and acceptance criteria

### S9.1 Admin two-factor sign-in (D-35)

- An Admin without a second factor can sign in but every Admin screen and route asks them to set one up first: confirm the password, type the set-up key into an authenticator app (or open it from the link on the same device; a QR code needs a new dependency, see SPRINT_STATUS), enter a code, and keep 10 one-time recovery codes.
- After that, Admin sign-in asks for a 6-digit code (or a recovery code) after the password. Wrong codes are limited per address and per password step (5), and the account locks for 15 minutes after 10 wrong codes in a row.
- Learners are unchanged. Set-up and each sign-in step are audited. The requirement cannot be switched off in production (configuration check).
- A lost device: the Admin uses a recovery code; if those are gone too, an operator resets the second factor with a command-line tool (audited), and the Admin sets it up again.

### S9.2 Malware scanning (D-37)

- The worker streams every upload to ClamAV before promoting it. An infected file is rejected with a clear message and deleted from quarantine; a scanner that cannot be reached leaves the file quarantined and the job retries (fails closed).
- Production refuses to start the worker with scanning off (configuration check). Local development and CI may run without ClamAV.

### S9.3 Performance and load (D-22)

- A repeatable load script runs 200 concurrent virtual users for a fixed time against a production build: learners open their courses, course pages, results and assessments; Admins open the dashboard and course analytics.
- Report p50, p95, p99 and error rate per request type, measured locally. No capacity claim beyond what is measured; hosted numbers wait for staging.

### S9.4 Security review

- Review against `Security.md` §10: dependencies, secrets, authorisation coverage of every route, headers, cookies, error pages, rate limits, input validation, file handling, logging of sensitive data. Fix every critical and high finding; record the rest.

### S9.5 Backup, restore, migration and rollback

- Scripted, documented backup (`pg_dump`, custom format) and restore into a fresh database, verified by row counts and an application smoke check against the restored copy.
- Migration rehearsal: restore a copy, run all migrations, smoke check. Rollback rehearsal: run the previous release's image against the migrated database (expand/contract), smoke check.

### S9.6 Monitoring, runbooks and checklist

- Runbooks: deploy, rollback, backup and restore, incident response, credential rotation, MFA reset, scanner outage.
- Monitoring and alerting plan for Render (health checks, log alerts, queue backlog) and a production readiness checklist, with each item marked done, local-only, or waiting for hosting.

## 3. Out of scope this sprint

Creating hosting accounts or services; staging UAT and production deployment (need D-28 and accounts); hosted load tests; stakeholder sign-off; penetration testing by a third party.

## 4. Test plan

- **Unit:** clamd protocol client against a fake scanner (clean, infected, error, unreachable, chunking); TOTP helper used by tests; configuration checks for production.
- **Integration:** Admin without MFA is blocked from Admin routes but can set up; enable, sign in with code, recovery code once only, wrong code limited, audit rows; learners unaffected; upload rejected when the scanner reports malware, kept quarantined when it is down.
- **E2E:** first Admin sets up MFA in the setup step; sign-in with a code by keyboard; axe on the new screens.
- **Manual evidence:** real ClamAV container rejects the EICAR test file; load test report; backup/restore and rollback transcripts.
