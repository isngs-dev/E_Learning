import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { request, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';

export const BASE_URL = 'http://127.0.0.1:3100';
export const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';
/** Admin session saved by the setup project. Git-ignored; generated fresh every run. */
export const ADMIN_STATE = fileURLToPath(new URL('./.auth/admin-state.json', import.meta.url));
export const ADMIN_CREDENTIALS = fileURLToPath(
  new URL('./.auth/admin-credentials.json', import.meta.url),
);
export const ORIGIN_HEADER = { origin: BASE_URL };
/** Mailpit refuses API calls that carry another site's Origin header. */
export const MAILPIT_HEADERS = { origin: MAILPIT_URL };

/** E2E uses its own bucket on the local storage emulator (read after .env is loaded). */
export function e2eStorageEnv() {
  const env = (name: string) => {
    const value = process.env[name];
    if (value === undefined || value === '') throw new Error(`${name} must be set for E2E tests`);
    return value;
  };
  return {
    STORAGE_ENDPOINT: env('STORAGE_ENDPOINT'),
    STORAGE_BUCKET: 'elearning-e2e',
    STORAGE_ACCESS_KEY_ID: env('STORAGE_ACCESS_KEY_ID'),
    STORAGE_SECRET_ACCESS_KEY: env('STORAGE_SECRET_ACCESS_KEY'),
  };
}

/** A password that satisfies the policy, unique per call. */
export function strongPassword(): string {
  return `E2e-${randomBytes(12).toString('base64url')}`;
}

export function uniqueEmail(testInfo: TestInfo, label: string): string {
  return `${label}-${testInfo.project.name}-${randomUUID().slice(0, 8)}@example.test`;
}

interface MailpitSummary {
  ID: string;
  Subject: string;
}

/** Waits for the newest email to `to` whose subject matches, and returns its text. */
export async function waitForEmailText(
  request: APIRequestContext,
  to: string,
  subject: RegExp,
): Promise<string> {
  const query = encodeURIComponent(`to:"${to}"`);
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const res = await request.get(`${MAILPIT_URL}/api/v1/search?query=${query}`, {
      headers: MAILPIT_HEADERS,
    });
    const { messages } = (await res.json()) as { messages: MailpitSummary[] };
    const match = messages.find((m) => subject.test(m.Subject));
    if (match !== undefined) {
      const message = (await (
        await request.get(`${MAILPIT_URL}/api/v1/message/${match.ID}`, { headers: MAILPIT_HEADERS })
      ).json()) as {
        Text: string;
      };
      return message.Text;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no email matching ${String(subject)} arrived for ${to}`);
}

/** Waits for an email to `to` whose subject matches, and returns its set-password link. */
export async function waitForPasswordLink(
  request: APIRequestContext,
  to: string,
  subject: RegExp,
): Promise<string> {
  const text = await waitForEmailText(request, to, subject);
  const link = /(http\S+\/set-password#token=[A-Za-z0-9_-]+)/.exec(text)?.[1];
  if (link === undefined) throw new Error('email has no set-password link');
  return link;
}

/** Waits for a sign-up or reset code email (D-47) and returns the 6-digit code. */
export async function waitForCode(
  request: APIRequestContext,
  to: string,
  subject: RegExp,
): Promise<string> {
  const code = /Your code: (\d{6})/.exec(await waitForEmailText(request, to, subject))?.[1];
  if (code === undefined) throw new Error('email has no code');
  return code;
}

export async function setPasswordFromLink(
  request: APIRequestContext,
  link: string,
  password: string,
) {
  const token = new URL(link).hash.replace('#token=', '');
  const res = await request.post(`${BASE_URL}/api/v1/auth/password/set`, {
    headers: ORIGIN_HEADER,
    data: { token, password },
  });
  if (res.status() !== 204) throw new Error(`set password failed: ${String(res.status())}`);
}

/**
 * Signs a learner up with an emailed code (D-47) in a separate request context, so the
 * caller's session cookie is untouched. Returns their credentials.
 */
export async function createLearner(
  _admin: APIRequestContext,
  testInfo: TestInfo,
  name = 'Riley Learner',
) {
  const email = uniqueEmail(testInfo, 'learner');
  const password = strongPassword();
  const visitor = await request.newContext({ baseURL: BASE_URL });
  try {
    const sent = await visitor.post('/api/v1/auth/sign-up/code', {
      headers: ORIGIN_HEADER,
      data: { email },
    });
    if (sent.status() !== 202) throw new Error(`sign-up code failed: ${String(sent.status())}`);
    const code = await waitForCode(visitor, email, /sign-up code/);
    const res = await visitor.post('/api/v1/auth/sign-up', {
      headers: ORIGIN_HEADER,
      data: { name, email, code, password },
    });
    if (res.status() !== 201) throw new Error(`sign-up failed: ${String(res.status())}`);
  } finally {
    await visitor.dispose();
  }
  return { name, email, password };
}

/** Signs in through the API; the browser context receives the session cookie. */
export async function signInViaApi(page: Page, email: string, password: string): Promise<void> {
  const res = await page.request.post('/api/v1/auth/sign-in', {
    headers: ORIGIN_HEADER,
    data: { email, password },
  });
  if (res.status() !== 200) throw new Error(`sign-in failed: ${String(res.status())}`);
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** The current RFC 6238 code for a base32 key, as an authenticator app shows it. */
export function totp(key: string): string {
  const bits = Array.from(key.replace(/\s/g, ''), (c) =>
    BASE32.indexOf(c).toString(2).padStart(5, '0'),
  ).join('');
  const secret = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = (mac.at(-1) ?? 0) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Sets up the authenticator for a signed-in Admin (D-35); returns its base32 key. */
export async function enrolAuthenticator(
  request: APIRequestContext,
  password: string,
): Promise<string> {
  const setup = await request.post(`${BASE_URL}/api/v1/me/two-factor/setup`, {
    headers: ORIGIN_HEADER,
    data: { password },
  });
  if (setup.status() !== 200) throw new Error(`MFA set-up failed: ${String(setup.status())}`);
  const { totpUri } = (await setup.json()) as { totpUri: string };
  const key = new URL(totpUri).searchParams.get('secret') ?? '';
  const confirm = await request.post(`${BASE_URL}/api/v1/me/two-factor/confirm`, {
    headers: ORIGIN_HEADER,
    data: { code: totp(key) },
  });
  if (confirm.status() !== 200) throw new Error(`MFA confirm failed: ${String(confirm.status())}`);
  return key;
}
