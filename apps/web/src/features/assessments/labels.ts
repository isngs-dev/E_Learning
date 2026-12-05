import type {
  AssessmentStage,
  BenchmarkMetric,
  PairingMode,
  VersionStatus,
} from '@elearning/contracts';
import type { StatusTone } from '../../design-system/components/StatusLabel.tsx';

export const STAGE_LABELS: Record<AssessmentStage, string> = {
  COURSE_PRE: 'Course pre-assessment',
  MODULE_PRE: 'Module pre-assessment',
  MODULE_POST: 'Module post-assessment',
  COURSE_POST: 'Course post-assessment',
};

export const VERSION_STATUS: Record<VersionStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: 'Draft', tone: 'info' },
  PUBLISHED: { label: 'Published', tone: 'success' },
  SUPERSEDED: { label: 'Superseded', tone: 'neutral' },
};

export const PAIRING_LABELS: Record<PairingMode, { label: string; description: string }> = {
  EQUIVALENT_OBJECTIVES: {
    label: 'Equivalent objectives',
    description: 'Different questions that cover every objective of the pre-assessment.',
  },
  SAME_QUESTIONS: {
    label: 'Same questions',
    description: 'Exactly the questions of the published pre-assessment.',
  },
};

export const METRIC_LABELS: Record<BenchmarkMetric, { label: string; unit: string }> = {
  POST_SCORE: { label: 'Post-assessment score', unit: '%' },
  IMPROVEMENT: { label: 'Improvement from pre to post', unit: ' percentage points' },
  OBJECTIVE_SCORE: { label: 'Objective score', unit: '%' },
};

/** "Post-assessment score ≥ 80% · Module one" */
export function ruleText(b: { metric: BenchmarkMetric; threshold: number; scope: string | null }) {
  const { label, unit } = METRIC_LABELS[b.metric];
  const scope = b.metric === 'OBJECTIVE_SCORE' ? `“${b.scope ?? ''}”` : (b.scope ?? 'Whole course');
  return `${label} ≥ ${String(b.threshold)}${unit} · ${scope}`;
}

export const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** "3 questions · 10 marks" */
export function countsLabel(questions: number, marks: number): string {
  return `${questions} ${questions === 1 ? 'question' : 'questions'} · ${marks} ${marks === 1 ? 'mark' : 'marks'}`;
}

/** "45 minutes", "1 hour 30 minutes" */
export function minutesLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const part = (n: number, unit: string) => `${String(n)} ${unit}${n === 1 ? '' : 's'}`;
  return [
    ...(h > 0 ? [part(h, 'hour')] : []),
    ...(m > 0 || h === 0 ? [part(m, 'minute')] : []),
  ].join(' ');
}
