import { describe, expect, it } from 'vitest';
import { classifyEnrolments, learnerProblems } from './service.ts';

describe('classifyEnrolments', () => {
  it('splits learners into new, restored (withdrawn) and already enrolled', () => {
    const result = classifyEnrolments(
      ['a', 'b', 'c', 'd'],
      [
        { learnerId: 'b', status: 'WITHDRAWN' },
        { learnerId: 'c', status: 'ACTIVE' },
        { learnerId: 'd', status: 'COMPLETED' },
      ],
    );
    expect(result).toEqual({ fresh: ['a'], restore: ['b'], already: ['c', 'd'] });
  });
});

describe('learnerProblems', () => {
  it('accepts active and invited learners and names every refusal by position', () => {
    const problems = learnerProblems(
      ['ok', 'invited', 'gone', 'admin', 'missing'],
      [
        { id: 'ok', name: 'Ok', role: 'LEARNER', status: 'ACTIVE' },
        { id: 'invited', name: 'Ivy', role: 'LEARNER', status: 'INVITED' },
        { id: 'gone', name: 'Gil', role: 'LEARNER', status: 'DEACTIVATED' },
        { id: 'admin', name: 'Ada', role: 'ADMIN', status: 'ACTIVE' },
      ],
    );
    expect(problems).toEqual([
      { path: '/learnerIds/2', message: 'Gil is deactivated.' },
      { path: '/learnerIds/3', message: 'Ada is an Admin, not a learner.' },
      { path: '/learnerIds/4', message: 'This learner does not exist.' },
    ]);
  });
});
