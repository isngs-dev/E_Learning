# Runbooks

Operating procedures for the hosted platform (Render web service, worker and ClamAV private service; Render Postgres; DigitalOcean Spaces; SendGrid). Hosting is not created yet (D-28), so Render-specific steps have only been rehearsed locally. Each runbook says what has been tested. Rehearsal results are in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md).

Conventions:

- **Migrator URL**: the connection string of the role that owns the schema. **Runtime role**: the role the app uses (DML only, no DDL).
- Commands run from the repository root, or from a Render shell (`/app`) for `node apps/api/dist/...`.
- Write every production action in the incident or change log, with the time and the operator's name.

## 1. Deploy a release

Tested locally: build, migrate, start and smoke check (Sprint 9 rehearsal). Not yet run on Render.

1. Check that CI passed on the commit being released (`main`).
2. Take a backup (runbook 3) if the release has a migration (`apps/api/drizzle/` changed since the last release).
3. Check that every migration in the release is additive (expand step only: new tables, new nullable or defaulted columns, new indexes). A drop or rename must wait for a later release, after no running image uses the old shape (contract step).
4. In Render, deploy the web service. Its `preDeployCommand` runs `node apps/api/dist/db/migrate.js`, so a failed migration stops the deploy and leaves the old version running.
5. Deploy the worker with the same commit.
6. Smoke check (runbook 9).
7. Watch errors and latency for 30 minutes (section 3 of PRODUCTION_READINESS.md).

## 2. Roll back a release

Rehearsed locally: the Sprint 8 image ran against the Sprint 9 database and passed the smoke check.

1. In Render, open the web service, choose the last good deploy, then **Rollback**. Do the same for the worker.
2. Leave the database as it is. Migrations are additive (runbook 1, step 3), so the previous image still works with the newer schema.
   - **Rolling back to a release from before Sprint 9 turns off the Admin second factor.** Admins sign in with the password alone until you roll forward again. Their authenticator set-ups are kept and work again afterwards. Prefer fixing forward unless the release is unusable.
3. Smoke check (runbook 9).
4. Restore from backup (runbook 3) only if the release damaged data. That loses every change made since the backup, so it needs the product owner's approval.

## 3. Back up and restore the database

Rehearsed locally: backup, restore into an empty database, migrate, compare row counts, smoke check.

Render Postgres takes its own daily backups, with point-in-time recovery on paid plans (D-29). These logical backups are extra: before a release with migrations, and monthly as a restore test.

**Back up**

```sh
BACKUP_DATABASE_URL='<migrator URL>' infra/scripts/backup-db.sh elearning-YYYY-MM-DD.dump
```

The file contains learner data. Store it encrypted, with the same access rules as production. Delete it after the retention period.

**Restore** (always into a new, empty database, never over the live one):

1. Create the empty database. Use a new Render Postgres instance, or `CREATE DATABASE elearning_restore OWNER <migrator role>` in a cluster you control.
2. Restore it. The script refuses a database that already has tables:

   ```sh
   RESTORE_DATABASE_URL='<migrator URL of the new database>' infra/scripts/restore-db.sh elearning-YYYY-MM-DD.dump
   ```

3. Re-apply the runtime grants:

   ```sh
   DATABASE_MIGRATOR_URL='<…>' DATABASE_RUNTIME_ROLE='<runtime role>' node apps/api/dist/db/migrate.js
   ```

4. Compare row counts with the source:

   ```sh
   psql '<URL>' -At -f infra/scripts/db-row-counts.sql
   ```

5. Point a staging copy of the app at it and smoke check (runbook 9). Switch production only with approval.
6. Admin authenticator keys are encrypted with `AUTH_SECRET`. Restore into an environment with the same `AUTH_SECRET`, or reset each Admin's second factor (runbook 6). Otherwise their code step fails with "Your code could not be checked".

Files in Spaces are not in the database backup. Bucket versioning (D-27) keeps overwritten and deleted objects recoverable.

## 4. Incident response

1. **Declare it.** Name an incident lead and open a log with times and actions.
2. **Assess.** Check Render service health, logs (by request id), the queue backlog (`pgboss.job` rows in state `created` or `retry`) and recent deploys.
3. **Contain.**
   - Bad release: roll back (runbook 2).
   - Suspected account compromise: deactivate the user on the Users screen, which revokes their sessions at once. For an Admin, also reset the second factor (runbook 6).
   - Leaked secret: rotate it (runbook 5).
4. **Personal data.** If learner data may have been exposed, tell the data-protection contact the same day. Notification deadlines depend on the jurisdiction (D-28).
5. **Recover.** Use the smoke check (runbook 9) to confirm the service works.
6. **Review.** Within 5 working days, write what happened, its impact, the cause and the follow-up actions. The audit trail (`audit_events`) shows who did what.

## 5. Rotate credentials

After any suspected leak, when someone with access leaves, and yearly.

| Secret              | How to rotate                                                                                                                              | Effect                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`       | Generate a new 32-byte value in the environment group, then redeploy the web service                                                       | Everyone is signed out. **Every Admin's authenticator stops working**: secrets are encrypted with it. Reset each Admin's second factor (runbook 6) and they set it up again |
| Database passwords  | Rotate in Render (or `ALTER ROLE … PASSWORD`), update `DATABASE_URL` and `DATABASE_MIGRATOR_URL`, then redeploy the web service and worker | Brief reconnect                                                                                                                                                             |
| Spaces keys         | Create a new key limited to the bucket, update `STORAGE_ACCESS_KEY_ID` and `STORAGE_SECRET_ACCESS_KEY`, redeploy, then delete the old key  | Download links already issued (5 minutes) stop working                                                                                                                      |
| SendGrid key        | Create a new key with Mail Send only, update `SMTP_PASSWORD`, redeploy the worker, then delete the old key                                 | None                                                                                                                                                                        |
| `ANTHROPIC_API_KEY` | Create a new key in the Claude Console, update it, redeploy the worker, then revoke the old key                                            | None                                                                                                                                                                        |

## 6. Reset an Admin's second factor

For an Admin who has lost both their authenticator and their recovery codes. Tested by an integration test.

1. Confirm the person's identity outside the platform, for example by a video call or with their manager. Never act on an email request alone.
2. From a Render shell on the web service:

   ```sh
   node apps/api/dist/cli/reset-mfa.js --email admin@example.com
   ```

   This removes their authenticator and recovery codes, signs them out everywhere, and adds `auth.two_factor.reset` to the audit trail.

3. Ask them to sign in. They will be asked to set up a new authenticator before they can use any Admin screen.

## 7. Malware scanner outage

Symptoms: new uploads stay "Checking" and the worker logs `malware scanner unavailable`. Uploads are never made available unscanned (D-37).

1. In Render, check that the `elearning-clamav` service is running and its memory is not exhausted. Restart it if needed. Its first start downloads signatures, which takes a few minutes.
2. Waiting uploads are retried automatically, 5 times with growing delays (about 15 minutes in total).
3. An upload that ran out of retries stays quarantined. The Admin removes it and uploads the file again.
4. An upload rejected as malware was deleted. If an Admin believes it was a false positive, check the signature name in the worker log (`malware found in upload`) before advising them.

## 8. Unlocked account and sign-in problems

- **Wrong codes**: an Admin is locked for 15 minutes after 10 wrong codes in a row. They wait; no action is needed.
- **Too many attempts** (`429`): the sign-in limits clear themselves after 15 minutes.
- **Forgotten password**: the user uses "Forgot your password?". An Admin can resend an invitation from the Users screen.

## 9. Smoke check

After every deploy, rollback or restore:

1. `GET /health/ready` answers 200.
2. Sign in as an Admin with the authenticator code. Open the dashboard, a course, and System status.
3. Sign in as a test Learner. Open My courses and a course page.
4. Upload a small PDF to a draft course. It becomes available within a minute, which shows the worker and scanner are running.
5. Check the logs for errors during these steps.
