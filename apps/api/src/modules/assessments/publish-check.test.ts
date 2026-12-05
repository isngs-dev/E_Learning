import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { publishProblems, type CheckItem, type PublishCheck } from './publish-check.ts';

const A = randomUUID();
const B = randomUUID();
const objectives = new Map([
  [A, { statement: 'Objective A', archived: false }],
  [B, { statement: 'Objective B', archived: false }],
]);

const item = (
  position: number,
  objectiveIds: string[],
  over: Partial<CheckItem> = {},
): CheckItem => ({
  questionId: randomUUID(),
  position,
  marks: 2,
  objectiveIds,
  question: { type: 'TRUE_FALSE', stem: `Question ${position}`, answer: true },
  ...over,
});

const check = (over: Partial<PublishCheck>): PublishCheck => ({
  passMarkPercent: 60,
  timeLimitMinutes: 30,
  items: [item(1, [A])],
  objectives,
  moduleLive: true,
  pairing: null,
  ...over,
});

const paths = (c: PublishCheck) => publishProblems(c).map((p) => p.path);

describe('publishProblems', () => {
  it('accepts a complete unpaired draft', () => {
    expect(publishProblems(check({}))).toEqual([]);
  });

  it('requires a pass mark, questions and a live module', () => {
    expect(
      paths(check({ passMarkPercent: null, timeLimitMinutes: null, items: [], moduleLive: false })),
    ).toEqual(['/passMarkPercent', '/timeLimitMinutes', '/items', '/module']);
  });

  it('flags questions that use archived or unknown objectives', () => {
    const archived = new Map([...objectives, [B, { statement: 'Objective B', archived: true }]]);
    expect(
      paths(
        check({
          objectives: archived,
          items: [item(1, [A]), item(2, [A, B]), item(3, [randomUUID()])],
        }),
      ),
    ).toEqual(['/items/2', '/items/3']);
  });

  it('requires a published pre-assessment when paired', () => {
    expect(paths(check({ pairing: { mode: 'EQUIVALENT_OBJECTIVES', preItems: null } }))).toEqual([
      '/pairing',
    ]);
  });

  it('matches same questions regardless of order and key order', () => {
    const pre = [item(1, [A]), item(2, [B])];
    const reordered = pre
      .map((i, n) => ({
        ...i,
        position: 2 - n,
        question: { answer: true, stem: i.question.stem, type: 'TRUE_FALSE' as const },
      }))
      .reverse();
    const pairing = { mode: 'SAME_QUESTIONS' as const, preItems: pre };
    expect(publishProblems(check({ items: reordered, pairing }))).toEqual([]);

    const changedMarks = pre.map((i) => ({ ...i, marks: i.marks + 1 }));
    expect(paths(check({ items: changedMarks, pairing }))).toEqual(['/pairing']);
    const missing = pre.slice(0, 1);
    expect(paths(check({ items: missing, pairing }))).toEqual(['/pairing']);
    const newId = pre.map((i) => ({ ...i, questionId: randomUUID() }));
    expect(paths(check({ items: newId, pairing }))).toEqual(['/pairing']);
  });

  it('requires every live pre-assessment objective in equivalent-objective mode', () => {
    const preItems = [item(1, [A]), item(2, [B])];
    const pairing = { mode: 'EQUIVALENT_OBJECTIVES' as const, preItems };
    expect(paths(check({ items: [item(1, [A])], pairing }))).toEqual([`/objectives/${B}`]);
    expect(publishProblems(check({ items: [item(1, [A, B])], pairing }))).toEqual([]);

    // An archived objective cannot be added any more, so it is not required.
    const archived = new Map([...objectives, [B, { statement: 'Objective B', archived: true }]]);
    expect(
      publishProblems(check({ items: [item(1, [A])], objectives: archived, pairing })),
    ).toEqual([]);
  });
});
