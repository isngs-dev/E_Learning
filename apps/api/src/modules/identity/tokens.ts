import { createHash, randomBytes } from 'node:crypto';

/** 256-bit URL-safe random token. */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Tokens are stored only as SHA-256 hashes; a database leak does not reveal usable links. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
