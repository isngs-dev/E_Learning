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
2. Spaces → Access Keys → **Create access key** for the app: **Limited Access**, this bucket only, Read/Write/Delete. Save both parts. This is the key the app uses.
3. Bucket settings (versioning and the upload CORS rule) can't be changed with a limited key. Create a second, **temporary Full Access** key for steps 4 and 5, and **delete it** when they're done. Use it only on your own machine; it never goes into Render.
4. Turn on bucket versioning (D-27, so deleted or overwritten files can be recovered). With the AWS CLI, using the temporary key (`aws configure --profile spaces-admin`, region `us-east-1`):

   ```powershell
   aws s3api put-bucket-versioning --bucket elearning-production --versioning-configuration Status=Enabled --endpoint-url https://fra1.digitaloceanspaces.com --profile spaces-admin
   ```

5. Set the upload CORS rule for your domain, also with the temporary key. This uses the repo's CLI from a built checkout (`npm ci`, then `npm run build`). Set the variables in that PowerShell session only:

   ```powershell
   $env:PUBLIC_ORIGIN='https://learning.example.com'; $env:STORAGE_ENDPOINT='https://fra1.digitaloceanspaces.com'; $env:STORAGE_BUCKET='elearning-production'; $env:STORAGE_ACCESS_KEY_ID='<temporary key id>'; $env:STORAGE_SECRET_ACCESS_KEY='<temporary secret>'; node apps/api/dist/cli/storage-setup.js
   ```

   It logs `storage bucket ready`. Run it again (with a temporary full-access key) whenever `PUBLIC_ORIGIN` changes.

6. Delete the temporary key (Spaces → Access Keys), and remove its profile from `C:\Users\<you>\.aws\credentials`.

App settings: `STORAGE_ENDPOINT=https://<region>.digitaloceanspaces.com`, `STORAGE_REGION=us-east-1` (the signing region Spaces expects), `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`.

### 0.5 Database connection budget

Each web process and the worker open up to `DATABASE_POOL_MAX` (default 10) connections, plus up to 10 for the job queue. Roughly:

**(web instances × `WEB_CONCURRENCY` + 1 worker) × 20**, plus the migration job and your own sessions.

With one web instance and one worker that's about 40. Pick a database plan whose connection limit covers this with room to spare. If it doesn't, set `DATABASE_POOL_MAX=5`. Don't put a transaction-mode connection pooler in front of the app: it's untested with the job queue.

---

## Part A. Render (compute and database) + Spaces

Staging is defined in `render.yaml` at the repo root (Render's default Blueprint path): an environment group, the web service, the worker, the ClamAV private service with a 2 GB disk for signatures, and Postgres 18. All in Frankfurt with the D-29 plans. Production gets its own Blueprint file later, from `infra/render/render.draft.yaml`, with approval.

### A1. Account and repository

1. In your Render workspace (Pro, D-29), connect GitHub with access to `isngs-dev/E_Learning`.
2. Check a payment method is on file. Disks, private services, shell access and point-in-time recovery need paid plans.
3. Have ready: the Spaces bucket name and its limited key (0.4), the SendGrid key and a verified sender (0.3), and the runtime-role password (0.2).

### A2. Create the staging Blueprint

1. Render Dashboard → **New → Blueprint**. Pick `isngs-dev/E_Learning`, branch `main`. Leave the Blueprint path as `render.yaml`.
2. Render lists what it will create: `elearning-db-staging`, `elearning-web-staging`, `elearning-worker-staging`, `elearning-clamav-staging` and the `elearning-staging` group.
3. It asks for each `sync: false` value. Render can only ask for these on services, so some are asked twice: once for web and once for the worker.
   - `PUBLIC_ORIGIN` (web and worker): `https://elearning-web-staging.onrender.com`. If Render gives the service a different address, correct it on both services after creation (A3).
   - `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` (web and worker): from 0.4.
   - `EMAIL_FROM` and `SMTP_PASSWORD` (worker): from 0.3, e.g. `E-Learning <verified-sender@yourdomain.com>`.
   - `AUTH_SECRET` is generated by Render. Leave AI off; `ANTHROPIC_API_KEY` is added to the worker by hand only after D-19.
4. **Apply**. Render creates the database, builds the image and deploys. The web service's pre-deploy command runs the migrations. Web and worker use the default database user for now (A4 changes that).
5. Wait for:
   - `elearning-clamav-staging` to be live. Its first start downloads signatures, which takes a few minutes.
   - `elearning-worker-staging` running, with no errors in its logs.
   - `elearning-web-staging` live, with `https://<service address>/health/ready` answering 200.

Values entered here are managed in the dashboard from now on: later Blueprint syncs don't change them. Any other change to `render.yaml` on `main` is synced automatically. Code deploys stay manual (`autoDeployTrigger: off`).

### A3. Address and uploads

1. Check the web service's address at the top of its page. If it isn't the `PUBLIC_ORIGIN` you entered, fix `PUBLIC_ORIGIN` on web and worker (each service → Environment), and save. That redeploys them.
2. Run step 0.4.5 with that address (temporary full-access key), so browsers may upload to the bucket.
3. Custom domain (production, or later for staging): web service → Settings → **Custom Domains** → add the domain. Add the CNAME Render shows at your DNS provider; Render issues the TLS certificate once DNS resolves. Then set `PUBLIC_ORIGIN` to `https://<domain>` on web and worker, and rerun 0.4.5.

### A4. Runtime role (least privilege)

The app should connect as a role that can read and write data but can't change the schema. The default Render user stays the migrator.

1. Open `elearning-web-staging` → **Shell**. It runs inside Render's private network, so nothing is opened to the internet and you don't need `psql`. Create the role with the password from 0.2:

   ```sh
   node -e "const pg=require('pg');const c=new pg.Client(process.env.DATABASE_MIGRATOR_URL);c.connect().then(()=>c.query(\"CREATE ROLE app_runtime LOGIN PASSWORD '<runtime password>'\")).then(()=>console.log('role created')).catch(e=>console.error(e.message)).finally(()=>c.end())"
   ```

   Roles created in SQL don't appear in Render's Credentials page. Rotate this one with `ALTER ROLE` (runbook 5).

2. Change `render.yaml` on `main` (only after step 1, or the next migration fails on the missing role):
   - On the web service, add `DATABASE_RUNTIME_ROLE` with the value `app_runtime`.
   - On web and worker, change `DATABASE_URL` from `fromDatabase` to `sync: false`, so syncs leave its value to the dashboard.
   - Keep `DATABASE_MIGRATOR_URL` from the database.

   Render syncs the change automatically.

3. Database → **Connect** → copy the **Internal Database URL**, and swap in the runtime user: `postgresql://app_runtime:<runtime password>@<internal host>/elearning`.
4. Set that as `DATABASE_URL` on the **web** service (Environment → save). The redeploy's pre-deploy step grants the role its privileges: check for `runtime privileges granted` in the logs and that `/health/ready` answers 200.
5. Then set the same `DATABASE_URL` on the **worker**.

### A5. First Admin

1. Open the web service → **Shell**, then run:

   ```sh
   node apps/api/dist/cli/create-admin.js --email you@yourorg.com --name "Your Name"
   ```

2. The worker emails a single-use set-password link. No password is printed or set by the CLI. It refuses to run if an active Admin already exists.

### A6. Smoke check, monitoring, backups

1. Smoke check (runbook 9): health, Admin sign-in, a Learner, and a small PDF upload becoming available within a minute (this proves the worker and ClamAV work).
2. Monitoring: set Render notifications for failed deploys and service failures. Add a log stream to your log tool, then set up the alerts in PRODUCTION_READINESS.md section 3.
3. Backups: on a paid database plan, confirm daily backups and point-in-time recovery under the database → Recovery. Run one restore test (runbook 3) before go-live.

### A7. Releases and rollback on Render

- Code deploys are manual (`autoDeployTrigger: off`). For a release: CI green on `main`, then a backup if `apps/api/drizzle/` changed. Then **Manual Deploy → latest commit** on the web service first (it runs the migrations), then the worker with the same commit (runbook 1).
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
2. The certificate is issued automatically. Confirm `PUBLIC_ORIGIN` matches, and rerun 0.4.5 if it changed.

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
