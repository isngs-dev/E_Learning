import type { Role, UserStatus } from '@elearning/contracts';
import type { StatusTone } from '../../design-system/components/StatusLabel.tsx';

export const ROLE_LABELS: Record<Role, string> = { ADMIN: 'Admin', LEARNER: 'User/Learner' };

export const STATUS_LABELS: Record<UserStatus, { label: string; tone: StatusTone }> = {
  INVITED: { label: 'Invited', tone: 'info' },
  ACTIVE: { label: 'Active', tone: 'success' },
  DEACTIVATED: { label: 'Deactivated', tone: 'neutral' },
};
