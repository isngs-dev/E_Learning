import { z } from 'zod';

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

const booleanString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const BaseSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: postgresUrl,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  /** PEM CA certificate to verify the database server against (e.g. DigitalOcean). See db/tls.ts. */
  DATABASE_CA_CERT: z
    .string()
    .refine((value) => value.trim() === '' || value.includes('-----BEGIN CERTIFICATE-----'), {
      error: 'must be a PEM certificate',
    })
    .optional(),
  /** Origin users load the app from, e.g. https://learning.example.com. Used for links and CSRF. */
  PUBLIC_ORIGIN: z.url({ protocol: /^https?$/ }).transform((value) => new URL(value).origin),
  /** S3-compatible private storage: DigitalOcean Spaces hosted, an emulator locally (ADR 0005). */
  STORAGE_ENDPOINT: z.url({ protocol: /^https?$/ }).transform((value) => new URL(value).origin),
  STORAGE_REGION: z.string().min(1).default('us-east-1'),
  STORAGE_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
  STORAGE_ACCESS_KEY_ID: z.string().min(1),
  STORAGE_SECRET_ACCESS_KEY: z.string().min(1),
  /** AI analysis (ADR 0007). Off until the provider's terms and the budget are approved. */
  AI_ENABLED: booleanString,
  /** Monthly cap on estimated AI cost, in US dollars, for this environment. */
  AI_MONTHLY_BUDGET_USD: z.coerce.number().min(0).max(100_000).default(50),
});

const ApiSchema = BaseSchema.extend({
  HOST: z.string().min(1).default('0.0.0.0'),
  /**
   * API processes per instance, sharing the port. Each has its own database pool, so
   * WEB_CONCURRENCY × DATABASE_POOL_MAX must stay within the database's connection limit.
   */
  WEB_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(1),
  /** Organisation line printed on certificates (D-24). Left off the PDF when unset. */
  CERTIFICATE_ISSUER_NAME: z.string().trim().min(1).max(120).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  /** Signs session cookies. At least 32 characters of high-entropy secret. */
  AUTH_SECRET: z.string().min(32),
  /** Set to true when running behind a trusted reverse proxy (e.g. Render). */
  TRUST_PROXY: booleanString,
  /**
   * D-35 (revised 2026-12-07): two-step sign-in is optional for Admins, who set it up from
   * Account (not offered at sign-in since 2026-12-08). Set true to make it compulsory.
   */
  ADMIN_MFA_REQUIRED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** Absolute path of the built web app. When set, the API serves it (same-origin deploy). */
  WEB_DIST_DIR: z.string().min(1).optional(),
});

const WorkerSchema = BaseSchema.extend({
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  /** true = implicit TLS (port 465); false = STARTTLS when offered (port 587/1025). */
  SMTP_SECURE: booleanString,
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASSWORD: z.string().min(1).optional(),
  /** Sender, e.g. "Learning Platform <no-reply@example.com>". */
  EMAIL_FROM: z.string().min(3),
  /** Model for AI analysis; only models with known prices, so the budget can be enforced. */
  AI_MODEL: z
    .enum(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'])
    .default('claude-haiku-5-5'),
  /** Anthropic API key (secret). When unset, the SDK's own credential lookup is used. */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  /** D-37: uploads are scanned by ClamAV before they become available. */
  MALWARE_SCAN: z.enum(['clamav', 'off']).default('off'),
  CLAMAV_HOST: z.string().min(1).default('127.0.0.1'),
  CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
});

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** True for addresses only this machine can reach. */
export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host);
}

/**
 * Production must be served over HTTPS so cookies can be Secure. Plain HTTP is allowed
 * only on a loopback address, which no other machine can reach (local E2E runs).
 */
const secureOrigin = (origin: string) =>
  origin.startsWith('https://') || isLoopbackHost(new URL(origin).hostname);
const httpsInProduction = (c: {
  NODE_ENV: string;
  PUBLIC_ORIGIN: string;
  STORAGE_ENDPOINT: string;
}) =>
  c.NODE_ENV !== 'production' ||
  (secureOrigin(c.PUBLIC_ORIGIN) && secureOrigin(c.STORAGE_ENDPOINT));
const httpsMessage = { message: 'PUBLIC_ORIGIN and STORAGE_ENDPOINT must use https in production' };

export type AppConfig = z.infer<typeof ApiSchema>;
export type WorkerConfig = z.infer<typeof WorkerSchema>;

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

function parse<T>(schema: z.ZodType<T>, env: NodeJS.ProcessEnv): T {
  // Dashboards keep whatever is pasted, including stray spaces and line breaks around a value.
  const trimmed = Object.fromEntries(
    Object.entries(env).map(([key, value]) => [key, value?.trim()]),
  );
  const result = schema.safeParse(trimmed);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
    );
    throw new ConfigError(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  return result.data;
}

/**
 * Parses API configuration from environment variables and fails fast when invalid.
 * Error messages name the offending variables but never echo their values.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return parse(ApiSchema.refine(httpsInProduction, httpsMessage), env);
}

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  return parse(
    WorkerSchema.refine(httpsInProduction, httpsMessage).refine(
      // Loopback only (local E2E runs), as for https above: nothing else can upload to it.
      (c) =>
        c.NODE_ENV !== 'production' ||
        c.MALWARE_SCAN === 'clamav' ||
        isLoopbackHost(new URL(c.PUBLIC_ORIGIN).hostname),
      { error: 'MALWARE_SCAN must be clamav in production' },
    ),
    env,
  );
}
