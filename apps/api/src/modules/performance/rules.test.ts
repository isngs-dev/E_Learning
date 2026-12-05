import { describe, expect, it } from 'vitest';
import {
  average,
  benchmarkMet,
  change,
  fromHundredths,
  objectiveMarks,
  percentOf,
  progressPercent,
  strength,
  toHundredths,
} from './rules.ts';

describe('progress', () => {
  it('rounds down so only everything done is 100', () => {
    expect(progressPercent(0, 3)).toBe(0);
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(2, 3)).toBe(66);
    expect(progressPercent(199, 200)).toBe(99);
    expect(progressPercent(3, 3)).toBe(100);
  });

  it('is null when nothing counts, and never above 100', () => {
    expect(progressPercent(0, 0)).toBeNull();
    expect(progressPercent(4, 3)).toBe(100);
  });
});

describe('percentages and change', () => {
  it('parses and formats 2-decimal values', () => {
    expect(toHundredths('85.71')).toBe(8571);
    expect(toHundredths('0.05')).toBe(5);
    expect(toHundredths('-3.50')).toBe(-350);
    expect(() => toHundredths('85.7')).toThrow();
    expect(fromHundredths(8571)).toBe('85.71');
    expect(fromHundredths(1800, true)).toBe('+18.00');
    expect(fromHundredths(0, true)).toBe('0.00');
    expect(fromHundredths(-5, true)).toBe('-0.05');
  });

  it('is post minus pre in points, signed, only with both', () => {
    expect(change('50.00', '68.00')).toBe('+18.00');
    expect(change('85.71', '71.43')).toBe('-14.28');
    expect(change('60.00', '60.00')).toBe('0.00');
    expect(change(null, '60.00')).toBeNull();
    expect(change('60.00', null)).toBeNull();
  });

  it('averages with half away from zero', () => {
    expect(average([])).toBeNull();
    expect(average(['50.00', '33.00'])).toBe('41.50');
    expect(average(['0.01', '0.02'])).toBe('0.02'); // 1.5 hundredths → 2
    expect(average(['-0.01', '-0.02'], true)).toBe('-0.02');
    expect(average(['10.00', '-4.00'], true)).toBe('+3.00');
    expect(average(['33.33', '33.33', '33.34'])).toBe('33.33');
  });
});

describe('objectives', () => {
  it('pools marks per objective; a shared question counts in both', () => {
    const marks = objectiveMarks([
      { objectiveIds: ['a'], awarded: 1, max: 1 },
      { objectiveIds: ['a', 'b'], awarded: 2, max: 4 },
      { objectiveIds: ['b'], awarded: 0, max: 1 },
      { objectiveIds: [], awarded: 5, max: 5 },
    ]);
    expect(marks.get('a')).toEqual({ marks: 3, maxMarks: 5 });
    expect(marks.get('b')).toEqual({ marks: 2, maxMarks: 5 });
    expect(marks.size).toBe(2);
    expect(percentOf({ marks: 2, maxMarks: 3 })).toBe('66.67');
  });

  it('is strong at 80% or more and weak below 60%, without rounding', () => {
    expect(strength({ marks: 4, maxMarks: 5 })).toBe('STRONG'); // 80
    expect(strength({ marks: 7999, maxMarks: 10000 })).toBeNull(); // 79.99
    expect(strength({ marks: 3, maxMarks: 5 })).toBeNull(); // 60
    expect(strength({ marks: 5999, maxMarks: 10000 })).toBe('WEAK'); // 59.99
    // 2/3 rounds to 66.67 but is neither; 119/200 = 59.5 is weak even though it rounds to 60.
    expect(strength({ marks: 119, maxMarks: 200 })).toBe('WEAK');
  });
});

describe('benchmarks', () => {
  it('scores are met at or above the threshold as exact ratios', () => {
    const met = (marks: number, maxMarks: number, threshold: number) =>
      benchmarkMet({ metric: 'POST_SCORE', marks: { marks, maxMarks } }, threshold);
    expect(met(7, 10, 70)).toBe(true);
    expect(met(69, 100, 70)).toBe(false);
    expect(met(2, 3, 67)).toBe(false); // 66.67 shown, 66.666… compared
    expect(met(0, 4, 0)).toBe(true);
    expect(benchmarkMet({ metric: 'OBJECTIVE_SCORE', marks: { marks: 4, maxMarks: 5 } }, 80)).toBe(
      true,
    );
  });

  it('improvement compares the change in points', () => {
    const met = (delta: string, threshold: number) =>
      benchmarkMet({ metric: 'IMPROVEMENT', change: delta }, threshold);
    expect(met('+10.00', 10)).toBe(true);
    expect(met('+9.99', 10)).toBe(false);
    expect(met('0.00', 0)).toBe(true);
    expect(met('-0.01', 0)).toBe(false);
  });
});
