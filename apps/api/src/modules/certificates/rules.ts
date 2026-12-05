import { randomInt } from 'node:crypto';

/** What eligibility is decided from (D-07). `post` is the latest graded course post result. */
export interface EligibilityFacts {
  enrolmentStatus: 'ACTIVE' | 'COMPLETED' | 'WITHDRAWN';
  requiredResources: number;
  completedResources: number;
  hasPostAssessment: boolean;
  post: { passed: boolean; released: boolean } | null;
}

/**
 * D-07: every required resource marked complete, and the latest graded attempt at the course
 * post-assessment passed and shown to the learner. Withdrawn enrolments never qualify.
 */
export function isEligible(f: EligibilityFacts): boolean {
  return (
    f.enrolmentStatus !== 'WITHDRAWN' &&
    f.completedResources >= f.requiredResources &&
    f.hasPostAssessment &&
    f.post?.passed === true &&
    f.post.released
  );
}

/** Crockford base32 without I, L, O and U, so references read aloud and type without mix-ups. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const REFERENCE_PATTERN = /^EL(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$/;

/** `EL-XXXX-XXXX-XXXX`: 60 random bits, not guessable or sequential. */
export function newReference(): string {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(32)]).join('');
  return `EL-${group()}-${group()}-${group()}`;
}

/** Accepts lower case and stray spaces from a typed reference; null when it can't be one. */
export function normaliseReference(input: string): string | null {
  const value = input.trim().toUpperCase();
  return REFERENCE_PATTERN.test(value) ? value : null;
}
