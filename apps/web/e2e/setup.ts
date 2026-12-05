import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request, test as setup } from '@playwright/test';
import pg from 'pg';
import {
  ADMIN_CREDENTIALS,
  ADMIN_STATE,
  BASE_URL,
  e2eStorageEnv,
  enrolAuthenticator,
  MAILPIT_HEADERS,
  MAILPIT_URL,
  ORIGIN_HEADER,
  setPasswordFromLink,
  strongPassword,
  waitForPasswordLink,
} from './support.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * Starts every run from an empty test database and inbox, then bootstraps the first
 * Admin exactly as an operator would: the CLI, the invitation email, set password.
 */
setup('reset data and bootstrap the first Admin', async () => {
  const owner = new pg.Client({ connectionString: process.env.TEST_DATABASE_MIGRATOR_URL });
  await owner.connect();
  await owner.query(
    'truncate users, sessions, accounts, two_factors, password_tokens, verifications, rate_limits, audit_events, batches cascade',
  );
  await owner.end();

  // The E2E bucket, with uploads allowed from the E2E origin (same CLI as for Spaces).
  execFileSync(process.execPath, ['apps/api/dist/cli/storage-setup.js'], {
    cwd: repoRoot,
    env: { ...process.env, ...e2eStorageEnv(), PUBLIC_ORIGIN: BASE_URL },
    stdio: 'inherit',
  });

  const api = await request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: ORIGIN_HEADER });
  await api.delete(`${MAILPIT_URL}/api/v1/messages`, { headers: MAILPIT_HEADERS });

  const email = 'first-admin@example.test';
  const password = strongPassword();
  execFileSync(
    process.execPath,
    ['apps/api/dist/cli/create-admin.js', '--email', email, '--name', 'Avery Admin'],
    {
      cwd: repoRoot,
      env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL, LOG_LEVEL: 'warn' },
      stdio: 'inherit',
    },
  );
  const link = await waitForPasswordLink(api, email, /account/);
  await setPasswordFromLink(api, link, password);

  const signIn = await api.post('/api/v1/auth/sign-in', { data: { email, password } });
  if (signIn.status() !== 200) throw new Error(`Admin sign-in failed: ${String(signIn.status())}`);
  // Production requires Admin two-step sign-in (D-35); the set-up screen has its own test.
  const totpKey = await enrolAuthenticator(api, password);
  mkdirSync(dirname(ADMIN_STATE), { recursive: true });
  await api.storageState({ path: ADMIN_STATE });
  writeFileSync(ADMIN_CREDENTIALS, JSON.stringify({ email, password, totpKey }));
  await api.dispose();
});
