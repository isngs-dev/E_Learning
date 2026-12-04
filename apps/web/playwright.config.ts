import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const PORT = 3100;
const baseURL = `http://127.0.0.1:${PORT}`;
const required = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} must be set for E2E tests`);
  return value;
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
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'tablet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 } },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npm run db:migrate:prod -w @elearning/api && npm run start -w @elearning/api',
    cwd: '../..',
    url: `${baseURL}/health/ready`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(PORT),
      LOG_LEVEL: 'warn',
      DATABASE_URL: required('TEST_DATABASE_URL'),
      DATABASE_MIGRATOR_URL: required('TEST_DATABASE_MIGRATOR_URL'),
      DATABASE_RUNTIME_ROLE: process.env.DATABASE_RUNTIME_ROLE ?? 'app_runtime',
      WEB_DIST_DIR: fileURLToPath(new URL('./dist', import.meta.url)),
    },
  },
});
