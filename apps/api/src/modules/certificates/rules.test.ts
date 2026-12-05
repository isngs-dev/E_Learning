import { describe, expect, it } from 'vitest';
import {
  type EligibilityFacts,
  isEligible,
  newReference,
  normaliseReference,
  REFERENCE_PATTERN,
} from './rules.ts';

const met: EligibilityFacts = {
  enrolmentStatus: 'ACTIVE',
  requiredResources: 3,
  completedResources: 3,
  hasPostAssessment: true,
  post: { passed: true, released: true },
};

describe('certificate eligibility (D-07)', () => {
  it('is met when every required resource is done and the released post result passed', () => {
    expect(isEligible(met)).toBe(true);
    expect(isEligible({ ...met, enrolmentStatus: 'COMPLETED' })).toBe(true);
    expect(isEligible({ ...met, requiredResources: 0, completedResources: 0 })).toBe(true);
  });

  it.each<[string, Partial<EligibilityFacts>]>([
    ['a required resource is not done', { completedResources: 2 }],
    ['there is no course post-assessment', { hasPostAssessment: false, post: null }],
    ['the post-assessment is not graded yet', { post: null }],
    ['the latest post result failed', { post: { passed: false, released: true } }],
    ['the post result is still held', { post: { passed: true, released: false } }],
    ['the enrolment was withdrawn', { enrolmentStatus: 'WITHDRAWN' }],
  ])('is not met when %s', (_, change) => {
    expect(isEligible({ ...met, ...change })).toBe(false);
  });
});

describe('certificate reference', () => {
  it('is random, in the published format and never uses I, L, O or U', () => {
    const refs = Array.from({ length: 2000 }, newReference);
    for (const ref of refs) expect(ref).toMatch(REFERENCE_PATTERN);
    expect(new Set(refs).size).toBe(refs.length);
    expect(refs.map((r) => r.slice(3)).join('')).not.toMatch(/[ILOU]/);
  });

  it('normalises what a verifier types', () => {
    expect(normaliseReference('  el-7k3p-9qxm-2d4r ')).toBe('EL-7K3P-9QXM-2D4R');
    expect(normaliseReference('EL-7K3P-9QXM-2D4')).toBeNull();
    expect(normaliseReference('EL-7K3P-9QXM-2D4U')).toBeNull();
    expect(normaliseReference("EL-7K3P-9QXM-2D4R' or 1=1")).toBeNull();
  });
});
