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

export const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** "3 questions · 10 marks" */
export function countsLabel(questions: number, marks: number): string {
  return `${questions} ${questions === 1 ? 'question' : 'questions'} · ${marks} ${marks === 1 ? 'mark' : 'marks'}`;
}
