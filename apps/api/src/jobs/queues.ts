import type { Queue } from 'pg-boss';

/** Job queues. Created by `db:migrate` (migrator role) so the runtime role never needs DDL. */
export const QUEUES = {
  sendPasswordLink: 'identity.send-password-link',
  purgeExpired: 'maintenance.purge-expired',
  verifyUpload: 'courses.verify-upload',
  purgeUploads: 'courses.purge-abandoned-uploads',
  expireAttempts: 'attempts.expire-overdue',
  aiAnalyse: 'ai.analyse',
} as const;

export const QUEUE_OPTIONS: Record<(typeof QUEUES)[keyof typeof QUEUES], Omit<Queue, 'name'>> = {
  [QUEUES.sendPasswordLink]: { retryLimit: 5, retryDelay: 30, retryBackoff: true },
  [QUEUES.purgeExpired]: { retryLimit: 2, retryDelay: 60 },
  [QUEUES.verifyUpload]: { retryLimit: 5, retryDelay: 30, retryBackoff: true },
  [QUEUES.purgeUploads]: { retryLimit: 2, retryDelay: 60 },
  [QUEUES.expireAttempts]: { retryLimit: 2, retryDelay: 30 },
  // One retry only for a crashed worker: provider failures are stored, not thrown.
  [QUEUES.aiAnalyse]: { retryLimit: 1, retryDelay: 60 },
};

export interface SendPasswordLinkJob {
  userId: string;
  purpose: 'INVITATION' | 'PASSWORD_RESET';
}

export interface VerifyUploadJob {
  fileId: string;
}

export interface AiAnalyseJob {
  analysisId: string;
}
