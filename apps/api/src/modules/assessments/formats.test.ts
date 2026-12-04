import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AssessmentItemInputSchema,
  BenchmarkInputSchema,
  CreateAssessmentRequestSchema,
  QUESTION_TYPES,
  QuestionContentSchema,
  QuestionTypeSchema,
} from '@elearning/contracts';

const option = (text: string, isCorrect = false) => ({ id: randomUUID(), text, isCorrect });
const valid = (question: unknown) => QuestionContentSchema.safeParse(question).success;

describe('question formats (D-06)', () => {
  it('registers every format exactly once', () => {
    expect(Object.keys(QUESTION_TYPES).sort()).toEqual([...QuestionTypeSchema.options].sort());
  });

  it('needs exactly one correct option for single choice', () => {
    const base = { type: 'SINGLE_CHOICE', stem: 'Pick one' };
    expect(valid({ ...base, options: [option('A', true), option('B')] })).toBe(true);
    expect(valid({ ...base, options: [option('A', true), option('B', true)] })).toBe(false);
    expect(valid({ ...base, options: [option('A'), option('B')] })).toBe(false);
    expect(valid({ ...base, options: [option('A', true)] })).toBe(false);
  });

  it('needs at least one correct option for multiple select, within the option limit', () => {
    const base = { type: 'MULTIPLE_SELECT', stem: 'Pick some' };
    expect(valid({ ...base, options: [option('A', true), option('B', true)] })).toBe(true);
    expect(valid({ ...base, options: [option('A'), option('B')] })).toBe(false);
    const eleven = Array.from({ length: 11 }, (_, i) => option(`Option ${i}`, i === 0));
    expect(valid({ ...base, options: eleven })).toBe(false);
  });

  it('rejects duplicate option ids and option texts', () => {
    const a = option('Same', true);
    expect(
      valid({ type: 'MULTIPLE_SELECT', stem: 'x', options: [a, { ...a, text: 'Other' }] }),
    ).toBe(false);
    expect(valid({ type: 'MULTIPLE_SELECT', stem: 'x', options: [a, option(' same ')] })).toBe(
      false,
    );
  });

  it('accepts true/false and descriptive questions and defaults the rubric', () => {
    expect(valid({ type: 'TRUE_FALSE', stem: 'True?', answer: false })).toBe(true);
    expect(valid({ type: 'TRUE_FALSE', stem: 'True?' })).toBe(false);
    expect(QuestionContentSchema.parse({ type: 'DESCRIPTIVE', stem: 'Explain' })).toEqual({
      type: 'DESCRIPTIVE',
      stem: 'Explain',
      rubric: '',
    });
    expect(valid({ type: 'ESSAY', stem: 'Unknown' })).toBe(false);
  });

  it('needs whole marks from 1 to 100 and at least one distinct objective', () => {
    const question = { type: 'TRUE_FALSE', stem: 'True?', answer: true };
    const objective = randomUUID();
    const parse = (marks: number, objectiveIds: string[]) =>
      AssessmentItemInputSchema.safeParse({ question, marks, objectiveIds }).success;
    expect(parse(1, [objective])).toBe(true);
    expect(parse(0, [objective])).toBe(false);
    expect(parse(1.5, [objective])).toBe(false);
    expect(parse(101, [objective])).toBe(false);
    expect(parse(1, [])).toBe(false);
    expect(parse(1, [objective, objective])).toBe(false);
  });
});

describe('assessment stages', () => {
  it('ties module stages to a module and course stages to none', () => {
    const parse = (stage: string, moduleId: string | null) =>
      CreateAssessmentRequestSchema.safeParse({ stage, moduleId, title: 'T' }).success;
    expect(parse('COURSE_PRE', null)).toBe(true);
    expect(parse('MODULE_POST', randomUUID())).toBe(true);
    expect(parse('MODULE_PRE', null)).toBe(false);
    expect(parse('COURSE_POST', randomUUID())).toBe(false);
  });
});

describe('benchmark rules (D-14)', () => {
  const parse = (body: object) =>
    BenchmarkInputSchema.safeParse({ name: 'Rule', isKra: false, threshold: 50, ...body }).success;

  it('uses an objective only for objective score rules, at course level', () => {
    const objectiveId = randomUUID();
    expect(parse({ metric: 'POST_SCORE' })).toBe(true);
    expect(parse({ metric: 'IMPROVEMENT', moduleId: randomUUID() })).toBe(true);
    expect(parse({ metric: 'OBJECTIVE_SCORE', objectiveId })).toBe(true);
    expect(parse({ metric: 'OBJECTIVE_SCORE' })).toBe(false);
    expect(parse({ metric: 'OBJECTIVE_SCORE', objectiveId, moduleId: randomUUID() })).toBe(false);
    expect(parse({ metric: 'POST_SCORE', objectiveId })).toBe(false);
  });

  it('accepts whole-number thresholds from 0 to 100', () => {
    expect(parse({ metric: 'POST_SCORE', threshold: 0 })).toBe(true);
    expect(parse({ metric: 'POST_SCORE', threshold: 100 })).toBe(true);
    expect(parse({ metric: 'POST_SCORE', threshold: 101 })).toBe(false);
    expect(parse({ metric: 'POST_SCORE', threshold: 12.5 })).toBe(false);
  });
});
