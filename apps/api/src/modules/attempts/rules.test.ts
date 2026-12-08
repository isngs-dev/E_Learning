import type { QuestionContent } from '@elearning/contracts';
import { describe, expect, it } from 'vitest';
import {
  answerProblem,
  autoMarks,
  calculateResult,
  DEADLINE_GRACE_MS,
  deadlineFor,
  gating,
  isOverdue,
  secondsLeft,
  isBlank,
  toLearnerQuestion,
  type GateAssessment,
} from './rules.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

describe('gating (D-13, revised 2026-12-08)', () => {
  const coursePre: GateAssessment = {
    id: 'cpre',
    stage: 'COURSE_PRE',
    moduleId: null,
    title: 'Intro',
  };
  const m1Pre: GateAssessment = {
    id: 'm1pre',
    stage: 'MODULE_PRE',
    moduleId: 'm1',
    title: 'M1 pre',
  };
  const m1Post: GateAssessment = {
    id: 'm1post',
    stage: 'MODULE_POST',
    moduleId: 'm1',
    title: 'M1 post',
  };
  const m2Post: GateAssessment = {
    id: 'm2post',
    stage: 'MODULE_POST',
    moduleId: 'm2',
    title: 'M2 post',
  };
  const coursePost: GateAssessment = {
    id: 'cpost',
    stage: 'COURSE_POST',
    moduleId: null,
    title: 'Final',
  };
  const all = [coursePre, m1Pre, m1Post, m2Post, coursePost];
  const run = (submitted: string[], assessments = all, unfinished: string[] = []) =>
    gating({
      moduleIds: ['m1', 'm2'],
      assessments,
      submitted: new Set(submitted),
      unfinished: new Set(unfinished),
    });

  it('opens everything when there are no assessments', () => {
    const g = run([], []);
    expect([...g.modules.values()]).toEqual([null, null]);
  });

  it('the course pre-assessment gates every module and every other assessment', () => {
    const g = run([]);
    expect(g.assessments.get('cpre')).toBeNull();
    expect(g.modules.get('m1')).toBe('Submit “Intro” first.');
    expect(g.modules.get('m2')).toBe('Submit “Intro” first.');
    for (const id of ['m1pre', 'm1post', 'm2post', 'cpost']) {
      expect(g.assessments.get(id)).toBe('Submit “Intro” first.');
    }
  });

  it('a module pre-assessment gates its module and its post-assessment only', () => {
    const g = run(['cpre']);
    expect(g.assessments.get('m1pre')).toBeNull();
    expect(g.modules.get('m1')).toBe('Submit “M1 pre” first.');
    expect(g.assessments.get('m1post')).toBe('Submit “M1 pre” first.');
    expect(g.modules.get('m2')).toBeNull();
    expect(g.assessments.get('m2post')).toBeNull();
  });

  it('modules open in any order once their pre-assessment is submitted', () => {
    const g = run(['cpre', 'm1pre']);
    expect(g.modules.get('m1')).toBeNull();
    expect(g.assessments.get('m1post')).toBeNull();
  });

  it('the course post-assessment waits for every module post-assessment', () => {
    expect(run(['cpre', 'm1pre', 'm1post']).assessments.get('cpost')).toBe(
      'Submit “M2 post” first.',
    );
    expect(run(['cpre', 'm1pre', 'm1post', 'm2post']).assessments.get('cpost')).toBeNull();
  });

  it('ignores module post-assessments of modules that are not live', () => {
    const g = gating({
      moduleIds: ['m1'],
      assessments: all,
      submitted: new Set(['cpre', 'm1pre', 'm1post']),
      unfinished: new Set(['m2']),
    });
    expect(g.assessments.get('cpost')).toBeNull();
  });

  it('a module post-assessment waits for the module’s required lessons', () => {
    const g = run(['cpre', 'm1pre'], all, ['m1']);
    expect(g.modules.get('m1')).toBeNull();
    expect(g.assessments.get('m1post')).toBe('Complete the required lessons in this module first.');
    expect(g.assessments.get('m2post')).toBeNull();
  });

  it('an unopened module asks for its pre-assessment before its lessons', () => {
    expect(run(['cpre'], all, ['m1']).assessments.get('m1post')).toBe('Submit “M1 pre” first.');
  });

  it('the course post-assessment also waits for every module’s required lessons', () => {
    const submitted = ['cpre', 'm1pre', 'm1post', 'm2post'];
    expect(run(submitted, all, ['m2']).assessments.get('cpost')).toBe(
      'Complete the required lessons in every module first.',
    );
    expect(run(['cpre', 'm1pre', 'm1post'], all, ['m2']).assessments.get('cpost')).toBe(
      'Submit “M2 post” first.',
    );
  });
});

const single: QuestionContent = {
  type: 'SINGLE_CHOICE',
  stem: 'Pick one',
  options: [
    { id: A, text: 'A', isCorrect: true },
    { id: B, text: 'B', isCorrect: false },
  ],
};
const multi: QuestionContent = {
  type: 'MULTIPLE_SELECT',
  stem: 'Pick some',
  options: [
    { id: A, text: 'A', isCorrect: true },
    { id: B, text: 'B', isCorrect: true },
    { id: C, text: 'C', isCorrect: false },
  ],
};
const trueFalse: QuestionContent = { type: 'TRUE_FALSE', stem: 'True?', answer: false };
const descriptive: QuestionContent = {
  type: 'DESCRIPTIVE',
  stem: 'Explain',
  rubric: 'Secret rubric',
};

describe('toLearnerQuestion (R-ASM-07)', () => {
  it('removes correct flags, answers and rubrics', () => {
    for (const q of [single, multi, trueFalse, descriptive]) {
      const json = JSON.stringify(toLearnerQuestion(q));
      expect(json).not.toMatch(/isCorrect|answer|rubric|Secret/);
    }
    expect(toLearnerQuestion(single)).toEqual({
      type: 'SINGLE_CHOICE',
      stem: 'Pick one',
      options: [
        { id: A, text: 'A' },
        { id: B, text: 'B' },
      ],
    });
  });
});

describe('answerProblem', () => {
  it('accepts answers that fit the question', () => {
    expect(answerProblem(single, { type: 'SINGLE_CHOICE', optionId: B })).toBeNull();
    expect(answerProblem(multi, { type: 'MULTIPLE_SELECT', optionIds: [] })).toBeNull();
    expect(answerProblem(trueFalse, { type: 'TRUE_FALSE', value: true })).toBeNull();
    expect(answerProblem(descriptive, { type: 'DESCRIPTIVE', text: '' })).toBeNull();
  });

  it('rejects another format and unknown options', () => {
    expect(answerProblem(single, { type: 'TRUE_FALSE', value: true })).not.toBeNull();
    expect(answerProblem(single, { type: 'SINGLE_CHOICE', optionId: C })).not.toBeNull();
    expect(
      answerProblem(multi, { type: 'MULTIPLE_SELECT', optionIds: [A, B, A.replace('a', 'd')] }),
    ).not.toBeNull();
  });
});

describe('autoMarks (D-06)', () => {
  it('single choice is all-or-nothing', () => {
    expect(autoMarks(single, { type: 'SINGLE_CHOICE', optionId: A }, 3)).toBe(3);
    expect(autoMarks(single, { type: 'SINGLE_CHOICE', optionId: B }, 3)).toBe(0);
  });

  it('multiple select needs exactly the correct set', () => {
    expect(autoMarks(multi, { type: 'MULTIPLE_SELECT', optionIds: [B, A] }, 4)).toBe(4);
    expect(autoMarks(multi, { type: 'MULTIPLE_SELECT', optionIds: [A] }, 4)).toBe(0);
    expect(autoMarks(multi, { type: 'MULTIPLE_SELECT', optionIds: [A, B, C] }, 4)).toBe(0);
    expect(autoMarks(multi, { type: 'MULTIPLE_SELECT', optionIds: [] }, 4)).toBe(0);
  });

  it('true/false compares the value', () => {
    expect(autoMarks(trueFalse, { type: 'TRUE_FALSE', value: false }, 2)).toBe(2);
    expect(autoMarks(trueFalse, { type: 'TRUE_FALSE', value: true }, 2)).toBe(0);
  });

  it('unanswered and mismatched answers get 0', () => {
    for (const q of [single, multi, trueFalse, descriptive]) expect(autoMarks(q, null, 5)).toBe(0);
    expect(autoMarks(single, { type: 'TRUE_FALSE', value: true }, 5)).toBe(0);
  });

  it('a descriptive answer needs an Admin unless it is blank', () => {
    expect(autoMarks(descriptive, { type: 'DESCRIPTIVE', text: 'My answer' }, 5)).toBeNull();
    expect(autoMarks(descriptive, { type: 'DESCRIPTIVE', text: '   ' }, 5)).toBe(0);
  });

  it('isBlank treats empty selections and whitespace as unanswered', () => {
    expect(isBlank(null)).toBe(true);
    expect(isBlank({ type: 'MULTIPLE_SELECT', optionIds: [] })).toBe(true);
    expect(isBlank({ type: 'DESCRIPTIVE', text: ' \n' })).toBe(true);
    expect(isBlank({ type: 'TRUE_FALSE', value: false })).toBe(false);
  });
});

describe('calculateResult', () => {
  it('rounds the percentage half up to 2 decimals', () => {
    expect(calculateResult(2, 3, 50).percentage).toBe('66.67');
    expect(calculateResult(1, 3, 50).percentage).toBe('33.33');
    expect(calculateResult(1, 8, 50).percentage).toBe('12.50');
    // 1/16 = 6.25 exactly; 1/1600 = 0.0625 → 0.06; 1/800 = 0.125 → 0.13 (half up)
    expect(calculateResult(1, 800, 50).percentage).toBe('0.13');
    expect(calculateResult(1, 1600, 50).percentage).toBe('0.06');
    expect(calculateResult(0, 7, 50).percentage).toBe('0.00');
    expect(calculateResult(7, 7, 50).percentage).toBe('100.00');
  });

  it('passes on the exact boundary without rounding', () => {
    expect(calculateResult(7, 10, 70).passed).toBe(true);
    expect(calculateResult(6, 10, 70).passed).toBe(false);
    // 2/3 = 66.666…% displays as 66.67 but does not reach a 67% pass mark.
    expect(calculateResult(2, 3, 67)).toEqual({
      marks: 2,
      maxMarks: 3,
      percentage: '66.67',
      passed: false,
    });
    expect(calculateResult(2, 3, 66).passed).toBe(true);
  });

  it('refuses an empty maximum', () => {
    expect(() => calculateResult(0, 0, 50)).toThrow();
  });
});

describe('time limits (D-03 revised)', () => {
  const start = new Date('2026-12-04T10:00:00Z');
  const at = (ms: number) => new Date(start.getTime() + ms);

  it('sets the deadline from the start, or none when untimed', () => {
    expect(deadlineFor(start, 30)).toEqual(new Date('2026-12-04T10:30:00Z'));
    expect(deadlineFor(start, null)).toBeNull();
  });

  it('counts whole seconds left, rounding up and never below zero', () => {
    const deadline = at(60_000);
    expect(secondsLeft(deadline, start)).toBe(60);
    expect(secondsLeft(deadline, at(59_001))).toBe(1);
    expect(secondsLeft(deadline, at(60_000))).toBe(0);
    expect(secondsLeft(deadline, at(90_000))).toBe(0);
    expect(secondsLeft(null, start)).toBeNull();
  });

  it('is overdue only after the grace period', () => {
    const deadline = at(60_000);
    expect(isOverdue(deadline, at(60_000))).toBe(false);
    expect(isOverdue(deadline, at(60_000 + DEADLINE_GRACE_MS))).toBe(false);
    expect(isOverdue(deadline, at(60_001 + DEADLINE_GRACE_MS))).toBe(true);
    expect(isOverdue(null, at(10 ** 12))).toBe(false);
  });
});
