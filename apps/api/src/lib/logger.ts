import type { LoggerOptions } from 'pino';

/** Paths that must never reach the logs (Security.md §9). */
const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  // Two-step sign-in set-up (D-35): the key and the recovery codes.
  '*.totpUri',
  '*.totpURI',
  '*.recoveryCodes',
  '*.backupCodes',
  '*.token',
  '*.secret',
];

export function loggerOptions(level: string, service: string): LoggerOptions {
  return {
    level,
    base: { service },
    redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
  };
}
