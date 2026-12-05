import type { PairingMode, QuestionContent } from '@elearning/contracts';
import type { FieldError } from '../../lib/errors.ts';

export interface CheckItem {
  questionId: string;
  position: number;
  marks: number;
  /** Sorted. */
  objectiveIds: string[];
  question: QuestionContent;
}

export interface PublishCheck {
  passMarkPercent: number | null;
  timeLimitMinutes: number | null;
  items: CheckItem[];
  objectives: Map<string, { statement: string; archived: boolean }>;
  moduleLive: boolean;
  /** Null when the assessment is not a post-assessment or its stage has no pre-assessment. */
  pairing: {
    mode: PairingMode;
    /** Items of the pre-assessment's published version; null if it is not published. */
    preItems: CheckItem[] | null;
  } | null;
}

/** JSON with object keys sorted, so equal content compares equal whatever the key order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** One question as compared for same-question pairing; position is ignored. */
const questionKey = (i: CheckItem) =>
  canonical({ id: i.questionId, marks: i.marks, objectives: i.objectiveIds, q: i.question });

const coveredObjectives = (items: CheckItem[]) => new Set(items.flatMap((i) => i.objectiveIds));

/** Everything that stops a draft from being published, as field errors (empty = publishable). */
export function publishProblems(c: PublishCheck): FieldError[] {
  const problems: FieldError[] = [];
  if (c.passMarkPercent === null) {
    problems.push({ path: '/passMarkPercent', message: 'Set a pass mark.' });
  }
  if (c.timeLimitMinutes === null) {
    problems.push({ path: '/timeLimitMinutes', message: 'Set a time limit.' });
  }
  if (c.items.length === 0) {
    problems.push({ path: '/items', message: 'Add at least one question.' });
  }
  for (const item of c.items) {
    if (item.objectiveIds.some((id) => c.objectives.get(id)?.archived !== false)) {
      problems.push({
        path: `/items/${item.position}`,
        message: `Question ${item.position} uses an archived learning objective. Choose another.`,
      });
    }
  }
  if (!c.moduleLive) {
    problems.push({ path: '/module', message: 'This module was removed from the course.' });
  }

  const pairing = c.pairing;
  if (pairing === null) return problems;
  if (pairing.preItems === null) {
    problems.push({ path: '/pairing', message: 'Publish the pre-assessment first.' });
    return problems;
  }
  if (pairing.mode === 'SAME_QUESTIONS') {
    const pre = pairing.preItems.map(questionKey).sort();
    const post = c.items.map(questionKey).sort();
    if (pre.length !== post.length || pre.some((key, i) => key !== post[i])) {
      problems.push({
        path: '/pairing',
        message:
          'The questions must match the published pre-assessment. Copy them from the pre-assessment again.',
      });
    }
  } else {
    const covered = coveredObjectives(c.items);
    for (const id of coveredObjectives(pairing.preItems)) {
      // An archived objective can no longer be added, so it is not required.
      if (!covered.has(id) && c.objectives.get(id)?.archived === false) {
        const statement = c.objectives.get(id)?.statement ?? 'an objective';
        problems.push({
          path: `/objectives/${id}`,
          message: `The pre-assessment covers “${statement}”. Add a question for it.`,
        });
      }
    }
  }
  return problems;
}
