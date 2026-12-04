import type { Queue } from 'pg-boss';

/** Job queues. Created by `db:migrate` (migrator role) so the runtime role never needs DDL. */
export const QUEUES = {
  sendPasswordLink: 'identity.send-password-link',
  purgeExpired: 'maintenance.purge-expired',
} as const;

export const QUEUE_OPTIONS: Record<(typeof QUEUES)[keyof typeof QUEUES], Omit<Queue, 'name'>> = {
  [QUEUES.sendPasswordLink]: { retryLimit: 5, retryDelay: 30, retryBackoff: true },
  [QUEUES.purgeExpired]: { retryLimit: 2, retryDelay: 60 },
};

export interface SendPasswordLinkJob {
  userId: string;
  purpose: 'INVITATION' | 'PASSWORD_RESET';
}
