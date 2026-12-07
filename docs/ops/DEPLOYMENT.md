# Deployment guide: Render or DigitalOcean

How to stand up the platform on **Render** (part A) or entirely on **DigitalOcean** (part B). Both use the same Docker image and the same DigitalOcean Spaces bucket for files (D-27). Pick one platform; you don't need both.

> **Gate (CLAUDE.md §8).** Build **staging** first, run staging UAT, and finish the open items in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md). Only then create production, with explicit deployment approval. This guide hasn't been run on either platform yet. Nothing here measures downtime or capacity.

## What gets deployed

One image (`infra/docker/Dockerfile`) runs three ways, plus a scanner:

| Part      | Command                            | Notes                                                                                     |
| --------- | ---------------------------------- | ----------------------------------------------------------------------------------------- |
| Web       | `node apps/api/dist/server.js`     | API plus the built web app, same origin, port 10000. Health check `/health/ready`         |
| Worker    | `node apps/api/dist/worker.js`     | Email, upload scanning, certificates, AI sweeps. No inbound traffic                       |
| Migration | `node apps/api/dist/db/migrate.js` | Runs before each deploy, as the migrator role. If it fails, the old version keeps running |
| ClamAV    | `clamav/clamav:1.5` image          | Private, port 3310, about 2 GB of memory. The worker won't start in production without it |

Plus PostgreSQL **18** (migrations use `uuidv7()`), a Spaces bucket and SendGrid.

## Part 0. Before either platform

### 0.1 Decisions to make first

| Decision                           | Ref  | Where it goes                                                                                                                                   |
| ---------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Region (can't be changed later)    | D-28 | **Decided:** Render Frankfurt, Spaces `fra1`. Data residency (NDPA 2023) to confirm before production                                           |
| Plans / instance sizes             | D-29 | **Decided:** Render Pro workspace; web `1c-2g`, worker `0.5c-512mb`, ClamAV `1c-2g`, Postgres `1c-2g` with 15 GB. Database connections: see 0.5 |
| Admin two-step sign-in compulsory? | D-35 | `ADMIN_MFA_REQUIRED`                                                                                                                            |
| Certificate issuer line            | D-24 | `CERTIFICATE_ISSUER_NAME` (left off the PDF when unset)                                                                                         |
| AI on? (provider terms and budget) | D-19 | `AI_ENABLED=false` until approved. Then `AI_ENABLED=true`, plus `ANTHROPIC_API_KEY` on the worker                                               |
| Domain                             | —    | `PUBLIC_ORIGIN`, e.g. `https://learning.example.com` (must be https)                                                                            |

### 0.2 Generate secrets (one set per environment)

Run each line on your own machine and store the output in your password manager. Never commit these values or put them in `.env.example`.

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

You need:

- `AUTH_SECRET`. It signs sessions and encrypts Admin authenticator keys. **Changing it later resets every Admin's second factor** (runbook 5).
- A password for the database runtime role `app_runtime`.

Staging and production get different values.

### 0.3 SendGrid (email)

1. In SendGrid, authenticate your sending domain (Settings → Sender Authentication). Add the DNS records it shows (DKIM/SPF CNAMEs) and wait for "Verified".
2. Create an API key with **Mail Send** access only. This is `SMTP_PASSWORD`. `SMTP_USER` is the literal `apikey`.
3. Set `EMAIL_FROM` to an address on that domain, e.g. `E-Learning <no-reply@learning.example.com>`.

### 0.4 DigitalOcean Spaces (files, needed by both platforms)

1. DigitalOcean → Spaces Object Storage → **Create bucket**. Use the same region as the app (e.g. `fra1`), set it **Restrict file listing** (private), and give it a name like `elearning-production` (or `-staging`). Leave the CDN off: files are served through short-lived signed links.
2. Spaces → Access Keys → **Create access key**. Limit it to this bucket with read/write/delete, and save both parts.
3. Turn on bucket versioning (D-27, so deleted or overwritten files can be recovered). With the AWS CLI:

   ```powershell
   aws s3api put-bucket-versioning --bucket elearning-production --versioning-configuration Status=Enabled --endpoint-url https://fra1.digitaloceanspaces.com
   ```

   This uses the Spaces key from step 2 (`aws configure --profile spaces`, add `--profile spaces`).

4. Set the upload CORS rule for your domain. This uses the repo's CLI from a built checkout (`npm ci`, then `npm run build`). Set the variables in that PowerShell session only:

   ```powershell
   $env:PUBLIC_ORIGIN='https://learning.example.com'; $env:STORAGE_ENDPOINT='https://fra1.digitaloceanspaces.com'; $env:STORAGE_BUCKET='elearning-production'; $env:STORAGE_ACCESS_KEY_ID='<key id>'; $env:STORAGE_SECRET_ACCESS_KEY='<secret>'; node apps/api/dist/cli/storage-setup.js
   ```

   It logs `storage bucket ready`. Run it again whenever `PUBLIC_ORIGIN` changes.

App settings: `STORAGE_ENDPOINT=https://<region>.digitaloceanspaces.com`, `STORAGE_REGION=us-east-1` (the signing region Spaces expects), `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`.

### 0.5 Database connection budget

Each web process and the worker open up to `DATABASE_POOL_MAX` (default 10) connections, plus up to 10 for the job queue. Roughly:

**(web instances × `WEB_CONCURRENCY` + 1 worker) × 20**, plus the migration job and your own sessions.

With one web instance and one worker that's about 40. Pick a database plan whose connection limit covers this with room to spare. If it doesn't, set `DATABASE_POOL_MAX=5`. Don't put a transaction-mode connection pooler in front of the app: it's untested with the job queue.

---

## Part A. Render (compute and database) + Spaces

The Blueprint draft is `infra/render/render.draft.yaml`. It defines the env group, web, worker, the ClamAV private service with a 2 GB disk for signatures, and Postgres 18.

### A1. Account and repository

1. Create a Render workspace and connect GitHub with access to `isngs-dev/E_Learning`.
2. Add a payment method. Disks, private services, shell access and point-in-time recovery need paid plans.

### A2. Prepare the Blueprint (phase 1, the default database user)

1. On a branch, copy `infra/render/render.draft.yaml` to `render.yaml` at the repo root.
2. Replace the placeholders:
   - `region` on every service and the database (D-28).
   - `plan` on each (D-29). ClamAV needs at least 2 GB; for the database, see 0.5.
   - `PUBLIC_ORIGIN`, `STORAGE_ENDPOINT`, `STORAGE_BUCKET` and `EMAIL_FROM`.
3. **For phase 1, delete the `DATABASE_RUNTIME_ROLE` entry** from the env group. The role doesn't exist yet, and an empty value fails the migration. Web and worker use the default database user until A5.
4. Optional: `CERTIFICATE_ISSUER_NAME` (D-24). Set `ADMIN_MFA_REQUIRED` (D-35).
5. Merge to `main` after CI passes.

### A3. Create the services

1. Render Dashboard → **New → Blueprint**, pick the repo and `main`. Render reads `render.yaml`.
2. It asks for every `sync: false` value: `SMTP_PASSWORD`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, and `ANTHROPIC_API_KEY` (leave it empty while `AI_ENABLED=false`). `AUTH_SECRET` is generated by Render.
3. **Apply**. Render creates the database, then builds the image and deploys. The web service's pre-deploy command runs the migrations.
4. Wait for:
   - `elearning-clamav` to be live. Its first start downloads signatures, which takes a few minutes.
   - `elearning-worker` running. Its logs show no `MALWARE_SCAN` error.
   - `elearning-web` live, with `https://<service>.onrender.com/health/ready` answering 200.

### A4. Custom domain and TLS

1. `elearning-web` → Settings → **Custom Domains** → add `learning.example.com`.
2. At your DNS provider, add the CNAME Render shows (pointing to `<service>.onrender.com`). Render issues the TLS certificate automatically once DNS resolves.
3. Make sure `PUBLIC_ORIGIN` is exactly `https://learning.example.com`. If you changed it, redeploy web and worker, and rerun step 0.4.4 so uploads are allowed from the new origin.

### A5. Runtime role (phase 2, least privilege)

The app should connect as a role that can read and write data but can't change the schema. The default Render user stays the migrator.

1. `elearning-db` → **Networking**: temporarily add your own IP to the allow list (the draft has an empty list).
2. Connect with the **external** URL as the default user and create the role with the password from 0.2:

   ```powershell
   psql "<external connection string>" -c "CREATE ROLE app_runtime LOGIN PASSWORD '<runtime password>';"
   ```

   Roles created in SQL don't appear in Render's Credentials page. Rotate this one with `ALTER ROLE` (runbook 5).

3. Remove your IP from the allow list.
4. In `render.yaml`:
   - Add `- key: DATABASE_RUNTIME_ROLE` / `value: app_runtime` to the env group.
   - On `elearning-web` and `elearning-worker`, change `DATABASE_URL` from `fromDatabase` to `sync: false`.
   - Keep `DATABASE_MIGRATOR_URL` from the database.

   Merge, then **Manual Sync** the Blueprint.

5. Set `DATABASE_URL` on web and worker to the **internal** URL with the runtime user swapped in: `postgresql://app_runtime:<runtime password>@<internal host>/<database>`.
6. Deploy web (the pre-deploy grants the role its privileges), then the worker. Check:
   - The web logs show `runtime privileges granted`.
   - `/health/ready` answers 200.

### A6. First Admin

1. Open `elearning-web` → **Shell**, then run:

   ```sh
   node apps/api/dist/cli/create-admin.js --email you@yourorg.com --name "Your Name"
   ```

2. The worker emails a single-use set-password link. No password is printed or set by the CLI. It refuses to run if an active Admin already exists.

### A7. Smoke check, monitoring, backups

1. Smoke check (runbook 9): health, Admin sign-in, a Learner, and a small PDF upload becoming available within a minute (this proves the worker and ClamAV work).
2. Monitoring: set Render notifications for failed deploys and service failures. Add a log stream to your log tool, then set up the alerts in PRODUCTION_READINESS.md section 3.
3. Backups: on a paid database plan, confirm daily backups and point-in-time recovery under `elearning-db` → Recovery. Run one restore test (runbook 3) before go-live.

### A8. Releases and rollback on Render

- `autoDeploy` is off. For a release: CI green on `main`, then a backup if `apps/api/drizzle/` changed. Then **Manual Deploy → latest commit** on `elearning-web` first (it runs the migrations), then `elearning-worker` with the same commit (runbook 1).
- Rollback: each service → **Events** → the last good deploy → **Rollback** (runbook 2). Leave the database alone, because migrations are additive.

---

## Part B. DigitalOcean only (App Platform + Managed PostgreSQL + Spaces)

The app spec draft is `infra/digitalocean/app.draft.yaml`. It defines:

- `web` (public)
- `clamav` (an internal-only service on port 3310)
- `worker`
- a `migrate` job of kind `PRE_DEPLOY`. If it fails, the deploy stops.

### B1. Account and tools

1. Create a DigitalOcean team and project, and add billing.
2. Install `doctl` and sign in yourself with `doctl auth init`, using a personal access token you create in the control panel.
3. In App Platform, authorise the GitHub app for `isngs-dev/E_Learning`.

### B2. Managed PostgreSQL 18

1. **Create → Databases → PostgreSQL**:
   - Version **18**, in the D-28 region.
   - Size chosen for the connection budget (0.5). Check the cluster's connection limit on its page. 1 GB clusters are tight for about 40 connections.
   - Add a standby node if you need high availability (D-29).
2. **Users & Databases** → add a database `elearning`. The built-in `doadmin` user is the **migrator**.
3. **Settings → Trusted sources**: add your own IP for now.
4. Connect as `doadmin` to the `elearning` database and create the runtime role:

   ```powershell
   psql "postgresql://doadmin:<password>@<host>:25060/elearning?sslmode=require" -c "CREATE ROLE app_runtime LOGIN PASSWORD '<runtime password>';"
   ```

5. **Verify the database's certificate.** DigitalOcean signs database certificates with its own CA. Without that CA the app refuses the connection ("unable to verify the first certificate"). So:
   - On the cluster's Overview page, **Download CA certificate** (`ca-certificate.crt`).
   - Set its whole contents (from `-----BEGIN CERTIFICATE-----` to `-----END CERTIFICATE-----`) as the encrypted app-level secret `DATABASE_CA_CERT` (B4 step 4). If the box keeps only one line, write the line breaks as `\n`.
   - With it set, the app, worker and migration check the CA **and** the host name, and ignore any `sslmode` in the URL. Use the host name that DigitalOcean shows (public or private), not an IP address, or the host-name check fails.
   - Don't use `sslmode=no-verify`. It encrypts but doesn't check who is answering.
   - For your own `psql` or `pg_dump` sessions, use `sslmode=verify-full&sslrootcert=<path to ca-certificate.crt>`.
6. The two URLs, using the private host if the app is in the same VPC:
   - `DATABASE_MIGRATOR_URL` = `postgresql://doadmin:<pw>@<host>:25060/elearning`
   - `DATABASE_URL` = `postgresql://app_runtime:<pw>@<host>:25060/elearning`

### B3. Spaces and email

Do 0.3 and 0.4. Put the bucket in the same region as the app.

### B4. Fill in and create the app

1. In `infra/digitalocean/app.draft.yaml` replace the placeholders:
   - `region`
   - `domains`
   - `PUBLIC_ORIGIN`, `STORAGE_ENDPOINT`, `STORAGE_BUCKET` and `EMAIL_FROM`
   - each `instance_size_slug`. List the valid sizes with `doctl apps tier instance-size list`. ClamAV needs about 2 GB.
2. Validate the spec:

   ```powershell
   doctl apps spec validate infra/digitalocean/app.draft.yaml
   ```

3. Create the app:

   ```powershell
   doctl apps create --spec infra/digitalocean/app.draft.yaml
   ```

   You can do the same in the control panel: Create App, then upload the spec.

4. The first deploy will fail until the secrets exist. That's expected. In the control panel go to the app → **Settings**, then set each value with **Encrypt** ticked:
   - App-level: `DATABASE_URL`, `DATABASE_CA_CERT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`.
   - `web`: `AUTH_SECRET`.
   - `worker`: `SMTP_PASSWORD`, and `ANTHROPIC_API_KEY` only once AI is approved.
   - `migrate` job: `DATABASE_MIGRATOR_URL` (it also uses the app-level `DATABASE_CA_CERT`).
5. Database → **Trusted sources**: add the app (`elearning`) and remove your IP.
6. App → **Actions → Deploy**. The order is: build, then the `migrate` job (logs `runtime privileges granted`), then web, worker and clamav start. ClamAV's first start downloads signatures, which takes a few minutes. App Platform has no persistent disk, so it downloads them again after every restart.
7. Check `https://<app>.ondigitalocean.app/health/ready` answers 200 and the worker logs show no errors.

### B5. Domain and TLS

1. App → Settings → **Domains**. The spec already lists the domain. Add the CNAME it shows (to `<app>.ondigitalocean.app`) at your DNS provider, or let DigitalOcean manage the zone.
2. The certificate is issued automatically. Confirm `PUBLIC_ORIGIN` matches, and rerun 0.4.4 if it changed.

### B6. First Admin

1. App → **Console** → `web` component, or run `doctl apps console <app-id> web`.
2. Run:

   ```sh
   node apps/api/dist/cli/create-admin.js --email you@yourorg.com --name "Your Name"
   ```

### B7. Smoke check, monitoring, backups

1. Smoke check: runbook 9.
2. Alerts:
   - App → Insights / Settings → **Alerts**: failed deploys, high CPU and memory, restarts.
   - Database → **Alerts**: CPU, memory, disk and connections.
   - Forward logs (App → Settings → Log Forwarding) for the log-based alerts in PRODUCTION_READINESS.md section 3.
3. Backups: Managed PostgreSQL takes daily backups with point-in-time restore (check the retention on your plan). Run one restore test (runbook 3) into a new cluster before go-live.

### B8. Releases and rollback on DigitalOcean

- `deploy_on_push` is off. For a release: CI green, a backup if migrations changed, then **Actions → Deploy** or `doctl apps create-deployment <app-id>`. The pre-deploy job migrates first.
- Rollback: App → **Activity** → the last good deployment → **Rollback**. Leave the database alone (runbook 2).

---

## Staging, then production

1. Build **staging** by following your chosen part with `-staging` names. Use a separate database, bucket and secrets (its own `AUTH_SECRET`), and a staging domain.
2. Run staging UAT with test accounts. Don't copy production data into staging.
3. Update PRODUCTION_READINESS.md with the hosted results: TLS and cookies, monitoring, the load test against staging, and the restore test.
4. With explicit deployment approval, repeat for production. Then do the smoke check, and watch errors and latency for 30 minutes.
