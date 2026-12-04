import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@elearning/contracts';
import { dictionary } from '@zxcvbn-ts/language-common';

/** Common passwords long enough to pass the length rule (the rest are rejected by length). */
const COMMON_PASSWORDS = new Set(
  dictionary['passwords-common']
    .filter((password) => password.length >= PASSWORD_MIN_LENGTH)
    .map((password) => password.toLowerCase()),
);

export type PasswordPolicyResult =
  { ok: true } | { ok: false; reason: 'too-short' | 'too-long' | 'too-common' | 'contains-email' };

export const PASSWORD_POLICY_MESSAGES: Record<
  Exclude<PasswordPolicyResult, { ok: true }>['reason'],
  string
> = {
  'too-short': `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
  'too-long': `Use at most ${PASSWORD_MAX_LENGTH} characters.`,
  'too-common': 'This password is too common. Choose something less predictable.',
  'contains-email': 'Do not use your email address in your password.',
};

/**
 * Password policy D-33: 12–128 characters, no composition rules, common passwords rejected.
 * Length is measured in Unicode code points so non-Latin passwords are treated fairly.
 */
export function checkPasswordPolicy(password: string, email: string): PasswordPolicyResult {
  // NIST SP 800-63B: each Unicode code point counts as one character.
  const length = Array.from(password).length;
  if (length < PASSWORD_MIN_LENGTH) return { ok: false, reason: 'too-short' };
  if (length > PASSWORD_MAX_LENGTH) return { ok: false, reason: 'too-long' };
  const lowered = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lowered)) return { ok: false, reason: 'too-common' };
  const localPart = email.toLowerCase().split('@')[0] ?? '';
  if (localPart.length >= 4 && lowered.includes(localPart)) {
    return { ok: false, reason: 'contains-email' };
  }
  return { ok: true };
}
