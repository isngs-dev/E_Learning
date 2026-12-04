import type { EnrolmentStatus } from '@elearning/contracts';
import type { StatusTone } from '../../design-system/components/StatusLabel.tsx';

export const ENROLMENT_STATUS: Record<EnrolmentStatus, { label: string; tone: StatusTone }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  COMPLETED: { label: 'Completed', tone: 'info' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'neutral' },
};
