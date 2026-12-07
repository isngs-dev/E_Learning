import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import { e2eStorageEnv } from './e2e/support.ts';

const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const PORT = 3100;
const baseURL = `http://127.0.0.1:${PORT}`;
const required = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} must be set for E2E tests`);
  return value;
};

const serverEnv = {
  NODE_ENV: 'production',
  LOG_LEVEL: 'warn',
  PUBLIC_ORIGIN: baseURL,
  DATABASE_URL: required('TEST_DATABASE_URL'),
  // The tests expect AI off, whatever the local .env says; this also means no API spend.
  AI_ENABLED: 'false',
  ...e2eStorageEnv(),
};

/**
 * E2E runs against the production build: the API serves the built web app from the same
 * origin, exactly as deployed, using the isolated test database.
 * Run `npm run build` first.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  retries: process.env.CI === undefined ? 0 : 1,
  reporter: process.env.CI === undefined ? 'list' : [['list'], ['html', { open: 'never' }]],
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'setup', testMatch: /setup\.ts/ },
    {
      name: 'desktop',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'tablet',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 } },
    },
    { name: 'mobile', dependencies: ['setup'], use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'npm run db:migrate:prod -w @elearning/api && npm run start -w @elearning/api',
      cwd: '../..',
      url: `${baseURL}/health/ready`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...serverEnv,
        HOST: '127.0.0.1',
        PORT: String(PORT),
        AUTH_SECRET: randomBytes(32).toString('base64url'),
        DATABASE_MIGRATOR_URL: required('TEST_DATABASE_MIGRATOR_URL'),
        DATABASE_RUNTIME_ROLE: process.env.DATABASE_RUNTIME_ROLE ?? 'app_runtime',
        WEB_DIST_DIR: fileURLToPath(new URL('./dist', import.meta.url)),
      },
    },
    {
      // Sends the invitation and reset emails, which the tests read from Mailpit.
      command: 'npm run start:worker -w @elearning/api',
      cwd: '../..',
      wait: { stdout: /worker started/ },
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...serverEnv,
        LOG_LEVEL: 'info',
        SMTP_HOST: process.env.SMTP_HOST ?? '127.0.0.1',
        SMTP_PORT: process.env.SMTP_PORT ?? '1025',
        EMAIL_FROM: 'E-Learning E2E <no-reply@example.test>',
      },
    },
  ],
});
