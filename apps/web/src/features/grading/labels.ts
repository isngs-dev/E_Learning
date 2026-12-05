import type { AttemptStatus } from '@elearning/contracts';
import type { StatusTone } from '../../design-system/components/StatusLabel.tsx';

export const ATTEMPT_STATUS: Record<AttemptStatus, { label: string; tone: StatusTone }> = {
  IN_PROGRESS: { label: 'In progress', tone: 'neutral' },
  PENDING_REVIEW: { label: 'Needs grading', tone: 'warning' },
  GRADED: { label: 'Graded', tone: 'success' },
};

export const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});
