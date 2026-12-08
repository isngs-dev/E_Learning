import type {
  Answer,
  AssessmentStage,
  LearnerQuestion,
  QuestionContent,
  Result,
} from '@elearning/contracts';

/** Stored on every grade and result so later rule changes stay traceable. */
export const RULE_VERSION = 'v1';

// ---------------------------------------------------------------------------
// Gating (D-13)
// ---------------------------------------------------------------------------

export interface GateAssessment {
  id: string;
  stage: AssessmentStage;
  moduleId: string | null;
  title: string;
}

export interface GateInput {
  moduleIds: string[];
  /** Published assessments of live modules (and the course). */
  assessments: GateAssessment[];
  /** Assessments the learner has submitted at least once. */
  submitted: ReadonlySet<string>;
  /** Live modules with a required resource the learner has not marked complete. */
  unfinished: ReadonlySet<string>;
}

export interface GateOutput {
  /** Locked reason per module, or null when open. */
  modules: Map<string, string | null>;
  /** Locked reason per assessment, or null when open. */
  assessments: Map<string, string | null>;
}

const submitFirst = (a: GateAssessment) => `Submit “${a.title}” first.`;
const FINISH_MODULE = 'Complete the required lessons in this module first.';
const FINISH_COURSE = 'Complete the required lessons in every module first.';
/** Course pre-assessment first, then each module's pre and post, course post last. */
export const assessmentRank = (a: { stage: AssessmentStage; modulePosition: number | null }) =>
  a.stage === 'COURSE_PRE'
    ? -1
    : a.stage === 'COURSE_POST'
      ? Number.MAX_SAFE_INTEGER
      : (a.modulePosition ?? 0) * 2 + Number(a.stage === 'MODULE_POST');

/**
 * D-13 (revised 2026-12-08). Pre-assessments gate content: the course pre-assessment
 * opens every module, and a module's pre-assessment opens that module. Modules are in any
 * order. A module's post-assessment opens once the module is open and its required
 * lessons are complete. The course post-assessment opens once every module
 * post-assessment is submitted and every module's required lessons are complete.
 * Gating counts submissions, not scores.
 */
export function gating({ moduleIds, assessments, submitted, unfinished }: GateInput): GateOutput {
  const find = (stage: AssessmentStage, moduleId: string | null = null) =>
    assessments.find((a) => a.stage === stage && a.moduleId === moduleId);
  const open = (a: GateAssessment | undefined) => a === undefined || submitted.has(a.id);

  const coursePre = find('COURSE_PRE');
  const courseLock =
    coursePre === undefined || submitted.has(coursePre.id) ? null : submitFirst(coursePre);
  const modules = new Map<string, string | null>();
  const locks = new Map<string, string | null>();
  if (coursePre !== undefined) locks.set(coursePre.id, null);

  for (const moduleId of moduleIds) {
    const pre = find('MODULE_PRE', moduleId);
    const post = find('MODULE_POST', moduleId);
    const moduleLock =
      courseLock ?? (pre === undefined || submitted.has(pre.id) ? null : submitFirst(pre));
    modules.set(moduleId, moduleLock);
    if (pre !== undefined) locks.set(pre.id, courseLock);
    if (post !== undefined) {
      locks.set(post.id, moduleLock ?? (unfinished.has(moduleId) ? FINISH_MODULE : null));
    }
  }

  const coursePost = find('COURSE_POST');
  if (coursePost !== undefined) {
    const waiting = assessments.find(
      (a) => a.stage === 'MODULE_POST' && moduleIds.includes(a.moduleId ?? '') && !open(a),
    );
    const behind = moduleIds.some((id) => unfinished.has(id));
    locks.set(
      coursePost.id,
      courseLock ??
        (waiting === undefined ? (behind ? FINISH_COURSE : null) : submitFirst(waiting)),
    );
  }
  return { modules, assessments: locks };
}

// ---------------------------------------------------------------------------
// Questions and answers
// ---------------------------------------------------------------------------

/** What a learner may see of a question: no correct flags, answer or rubric (R-ASM-07). */
export function toLearnerQuestion(q: QuestionContent): LearnerQuestion {
  switch (q.type) {
    case 'SINGLE_CHOICE':
    case 'MULTIPLE_SELECT':
      return {
        type: q.type,
        stem: q.stem,
        options: q.options.map(({ id, text }) => ({ id, text })),
      };
    case 'TRUE_FALSE':
    case 'DESCRIPTIVE':
      return { type: q.type, stem: q.stem };
  }
}

/** Why an answer does not fit its question, or null when it does. */
export function answerProblem(q: QuestionContent, answer: Answer): string | null {
  if (q.type !== answer.type) return 'This answer does not match the question.';
  if (answer.type === 'SINGLE_CHOICE' && q.type === 'SINGLE_CHOICE') {
    return q.options.some((o) => o.id === answer.optionId) ? null : 'Choose one of the options.';
  }
  if (answer.type === 'MULTIPLE_SELECT' && q.type === 'MULTIPLE_SELECT') {
    const ids = new Set(q.options.map((o) => o.id));
    return answer.optionIds.every((id) => ids.has(id)) ? null : 'Choose from the options.';
  }
  return null;
}

/**
 * Deterministic automatic marks (D-06): all-or-nothing, unanswered = 0, no negative
 * marking. Returns null when an Admin must grade (a non-blank descriptive answer).
 */
export function autoMarks(q: QuestionContent, answer: Answer | null, marks: number): number | null {
  if (answer?.type !== q.type) return 0;
  switch (answer.type) {
    case 'SINGLE_CHOICE':
      return q.type === 'SINGLE_CHOICE' &&
        q.options.some((o) => o.isCorrect && o.id === answer.optionId)
        ? marks
        : 0;
    case 'MULTIPLE_SELECT': {
      if (q.type !== 'MULTIPLE_SELECT') return 0;
      const correct = q.options.filter((o) => o.isCorrect).map((o) => o.id);
      const chosen = new Set(answer.optionIds);
      return chosen.size === correct.length && correct.every((id) => chosen.has(id)) ? marks : 0;
    }
    case 'TRUE_FALSE':
      return q.type === 'TRUE_FALSE' && q.answer === answer.value ? marks : 0;
    case 'DESCRIPTIVE':
      return answer.text.trim() === '' ? 0 : null;
  }
}

/** True when the answer holds nothing (counts as unanswered). */
export function isBlank(answer: Answer | null): boolean {
  if (answer === null) return true;
  if (answer.type === 'MULTIPLE_SELECT') return answer.optionIds.length === 0;
  if (answer.type === 'DESCRIPTIVE') return answer.text.trim() === '';
  return false;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/**
 * Percentage = marks ÷ maximum × 100, rounded half up to 2 decimals, in integer
 * arithmetic. Passed = marks × 100 ≥ pass mark × maximum (exact, no rounding).
 */
export function calculateResult(marks: number, maxMarks: number, passMarkPercent: number): Result {
  if (maxMarks <= 0) throw new Error('an assessment has at least one mark');
  const hundredths = Math.floor((2 * marks * 10_000 + maxMarks) / (2 * maxMarks));
  const percentage = `${String(Math.floor(hundredths / 100))}.${String(hundredths % 100).padStart(2, '0')}`;
  return { marks, maxMarks, percentage, passed: marks * 100 >= passMarkPercent * maxMarks };
}

// ---------------------------------------------------------------------------
// Time limits (D-03 revised)
// ---------------------------------------------------------------------------

/**
 * Answers sent just before the deadline may arrive a moment after it. They are still taken
 * for this long; after it, the server submits what was saved.
 */
export const DEADLINE_GRACE_MS = 15_000;

export const deadlineFor = (startedAt: Date, minutes: number | null): Date | null =>
  minutes === null ? null : new Date(startedAt.getTime() + minutes * 60_000);

/** Whole seconds left, never negative; null when untimed. */
export const secondsLeft = (deadline: Date | null, now: Date): number | null =>
  deadline === null ? null : Math.max(0, Math.ceil((deadline.getTime() - now.getTime()) / 1000));

/** True once the deadline and its grace period have passed. */
export const isOverdue = (deadline: Date | null, now: Date): boolean =>
  deadline !== null && now.getTime() > deadline.getTime() + DEADLINE_GRACE_MS;
