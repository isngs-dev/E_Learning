/**
 * Progress, change, objective and benchmark formulas (docs/SCORING.md). Pure and
 * deterministic: percentages travel as 2-decimal strings and are compared in integer
 * hundredths or as exact ratios, never as floating-point numbers.
 */
import type { BenchmarkMetric } from '@elearning/contracts';
import { calculateResult } from '../attempts/rules.ts';

/** Strong and weak objectives (R-PRF-03, answered 2026-12-05). */
export const STRONG_PERCENT = 80;
export const WEAK_PERCENT = 60;

/** Whole percent, rounded down so 100 means everything is done. Null when nothing counts. */
export function progressPercent(done: number, total: number): number | null {
  if (total === 0) return null;
  return Math.floor((Math.min(done, total) * 100) / total);
}

/** "85.71" → 8571; "-3.50" → -350; a signed change such as "+18.00" is read too. */
export function toHundredths(percentage: string): number {
  const match = /^([+-]?)(\d+)\.(\d{2})$/.exec(percentage);
  if (match === null) throw new Error(`not a 2-decimal percentage: ${percentage}`);
  const [, sign = '', whole = '0', fraction = '00'] = match;
  return (sign === '-' ? -1 : 1) * (Number(whole) * 100 + Number(fraction));
}

/** 8571 → "85.71"; with `signed`, 1800 → "+18.00", 0 → "0.00", -350 → "-3.50". */
export function fromHundredths(value: number, signed = false): string {
  const abs = Math.abs(value);
  const text = `${String(Math.floor(abs / 100))}.${String(abs % 100).padStart(2, '0')}`;
  if (value < 0) return `-${text}`;
  return signed && value > 0 ? `+${text}` : text;
}

/** Post % − pre % in percentage points, signed. Null unless both results exist. */
export function change(pre: string | null, post: string | null): string | null {
  if (pre === null || post === null) return null;
  return fromHundredths(toHundredths(post) - toHundredths(pre), true);
}

/**
 * Mean of 2-decimal values, rounded half away from zero to 2 decimals. Null for none.
 * Integer arithmetic only.
 */
export function average(values: string[], signed = false): string | null {
  if (values.length === 0) return null;
  const sum = values.reduce((s, v) => s + toHundredths(v), 0);
  const n = values.length;
  const rounded = Math.sign(sum) * Math.floor((2 * Math.abs(sum) + n) / (2 * n));
  return fromHundredths(rounded, signed);
}

export interface Marks {
  marks: number;
  maxMarks: number;
}

/** Marks as a percentage, rounded half up to 2 decimals (the same rule as results). */
export const percentOf = ({ marks, maxMarks }: Marks): string =>
  calculateResult(marks, maxMarks, 0).percentage;

export interface MarkedItem {
  objectiveIds: readonly string[];
  awarded: number;
  max: number;
}

/**
 * Marks per objective, pooled over every graded question mapped to it. A question mapped to
 * two objectives counts fully in both. Objectives with no marks available are left out.
 */
export function objectiveMarks(items: readonly MarkedItem[]): Map<string, Marks> {
  const totals = new Map<string, Marks>();
  for (const item of items) {
    for (const id of item.objectiveIds) {
      const t = totals.get(id) ?? { marks: 0, maxMarks: 0 };
      totals.set(id, { marks: t.marks + item.awarded, maxMarks: t.maxMarks + item.max });
    }
  }
  for (const [id, t] of totals) if (t.maxMarks === 0) totals.delete(id);
  return totals;
}

/** Strong at 80% or more, weak below 60% (exact ratio, no rounding), otherwise null. */
export function strength({ marks, maxMarks }: Marks): 'STRONG' | 'WEAK' | null {
  if (marks * 100 >= STRONG_PERCENT * maxMarks) return 'STRONG';
  if (marks * 100 < WEAK_PERCENT * maxMarks) return 'WEAK';
  return null;
}

/** What a benchmark is measured on: marks for score metrics, the change for improvement. */
export type BenchmarkValue =
  | { metric: Exclude<BenchmarkMetric, 'IMPROVEMENT'>; marks: Marks }
  | { metric: 'IMPROVEMENT'; change: string };

/**
 * Met when the value is at or above the threshold (D-14). Scores compare as exact ratios;
 * improvement compares the 2-decimal change in percentage points.
 */
export function benchmarkMet(value: BenchmarkValue, threshold: number): boolean {
  if (value.metric === 'IMPROVEMENT') return toHundredths(value.change) >= threshold * 100;
  return value.marks.marks * 100 >= threshold * value.marks.maxMarks;
}
