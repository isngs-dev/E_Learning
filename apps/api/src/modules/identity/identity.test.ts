import { describe, expect, it } from 'vitest';
import { AppError } from '../../lib/errors.ts';
import {
  assertOwnsResource,
  mfaSetupRequired,
  routeAccessError,
  type AuthContext,
} from './access.ts';
import { checkPasswordPolicy } from './password-policy.ts';
import { hashPassword, verifyPassword } from './password-hashing.ts';
import { generateToken, hashToken } from './tokens.ts';

describe('password policy (D-33)', () => {
  const email = 'jordan.smith@example.com';

  it.each([
    ['eleven char', 'too-short'],
    ['x'.repeat(129), 'too-long'],
    ['password1234', 'too-common'],
    ['PASSWORD1234', 'too-common'],
    ['my-jordan.smith-pass', 'contains-email'],
  ])('rejects %j as %s', (password, reason) => {
    expect(checkPasswordPolicy(password, email)).toEqual({ ok: false, reason });
  });

  it.each([
    'twelve chars',
    'Granite-Lantern-Orbit-42',
    'x'.repeat(128),
    'パスワードは十二文字以上です',
  ])('accepts %j', (password) => {
    expect(checkPasswordPolicy(password, email)).toEqual({ ok: true });
  });

  it('counts code points, not UTF-16 units', () => {
    // 11 emoji are 22 UTF-16 units but only 11 characters.
    expect(checkPasswordPolicy('🔒'.repeat(11), email)).toEqual({ ok: false, reason: 'too-short' });
  });

  it('ignores very short email local parts', () => {
    expect(checkPasswordPolicy('abc-is-in-this-password', 'abc@example.com')).toEqual({ ok: true });
  });
});

describe('password hashing', () => {
  it('verifies the right password and rejects others', async () => {
    const digest = await hashPassword('Granite-Lantern-Orbit-42');
    expect(digest).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await expect(
      verifyPassword({ hash: digest, password: 'Granite-Lantern-Orbit-42' }),
    ).resolves.toBe(true);
    await expect(
      verifyPassword({ hash: digest, password: 'Granite-Lantern-Orbit-43' }),
    ).resolves.toBe(false);
  });

  it('treats a malformed hash as a failed verification', async () => {
    await expect(verifyPassword({ hash: 'not-a-hash', password: 'anything' })).resolves.toBe(false);
  });
});

describe('password link tokens', () => {
  it('are unique, URL-safe and stored only as a SHA-256 hash', () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).toBe(hashToken(a));
  });
});

describe('route access declarations', () => {
  it('requires every API route to declare access', () => {
    expect(routeAccessError('/api/v1/anything', undefined)).toMatch(/declare/);
    expect(routeAccessError('/health/live', undefined)).toBeNull();
  });

  it('pins admin and learner route groups to their role', () => {
    expect(routeAccessError('/api/v1/admin/users', 'admin')).toBeNull();
    expect(routeAccessError('/api/v1/admin/users', 'authenticated')).toMatch(/'admin'/);
    expect(routeAccessError('/api/v1/admin/users', 'public')).toMatch(/'admin'/);
    expect(routeAccessError('/api/v1/learner/courses', 'learner')).toBeNull();
    expect(routeAccessError('/api/v1/learner/courses', 'admin')).toMatch(/'learner'/);
    expect(routeAccessError('/api/v1/me', 'authenticated')).toBeNull();
  });
});

describe('assertOwnsResource', () => {
  const learner = (id: string): AuthContext => ({
    user: { id, name: 'L', email: 'l@example.com', role: 'LEARNER', twoFactorEnabled: false },
    sessionId: 's',
  });

  it('allows the owner and Admins', () => {
    expect(() => {
      assertOwnsResource(learner('u1'), 'u1');
    }).not.toThrow();
    const admin: AuthContext = { ...learner('a1'), user: { ...learner('a1').user, role: 'ADMIN' } };
    expect(() => {
      assertOwnsResource(admin, 'u1');
    }).not.toThrow();
  });

  it('answers not found to other learners', () => {
    try {
      assertOwnsResource(learner('u2'), 'u1');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ status: 404 });
    }
  });
});

describe('mfaSetupRequired (D-35)', () => {
  const user = (role: 'ADMIN' | 'LEARNER', twoFactorEnabled: boolean) => ({
    id: 'u',
    name: 'U',
    email: 'u@example.com',
    role,
    twoFactorEnabled,
  });

  it('asks only Admins without an authenticator app, and only when required', () => {
    expect(mfaSetupRequired(user('ADMIN', false), true)).toBe(true);
    expect(mfaSetupRequired(user('ADMIN', true), true)).toBe(false);
    expect(mfaSetupRequired(user('LEARNER', false), true)).toBe(false);
    expect(mfaSetupRequired(user('ADMIN', false), false)).toBe(false);
  });
});
