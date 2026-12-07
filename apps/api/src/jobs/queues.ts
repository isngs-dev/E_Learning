import type { Queue } from 'pg-boss';

/** Job queues. Created by `db:migrate` (migrator role) so the runtime role never needs DDL. */
export const QUEUES = {
  sendPasswordLink: 'identity.send-password-link',
  purgeExpired: 'maintenance.purge-expired',
  verifyUpload: 'courses.verify-upload',
  purgeUploads: 'courses.purge-abandoned-uploads',
  expireAttempts: 'attempts.expire-overdue',
  aiAnalyse: 'ai.analyse',
  aiCompletions: 'ai.queue-course-completions',
  aiMarking: 'ai.grade-written-answers',
  sendEmailCode: 'identity.send-email-code',
  notifyBatchAdded: 'notifications.batch-added',
} as const;

export const QUEUE_OPTIONS: Record<(typeof QUEUES)[keyof typeof QUEUES], Omit<Queue, 'name'>> = {
  [QUEUES.sendPasswordLink]: { retryLimit: 5, retryDelay: 30, retryBackoff: true },
  [QUEUES.purgeExpired]: { retryLimit: 2, retryDelay: 60 },
  [QUEUES.verifyUpload]: { retryLimit: 5, retryDelay: 30, retryBackoff: true },
  [QUEUES.purgeUploads]: { retryLimit: 2, retryDelay: 60 },
  [QUEUES.expireAttempts]: { retryLimit: 2, retryDelay: 30 },
  // One retry only for a crashed worker: provider failures are stored, not thrown.
  [QUEUES.aiAnalyse]: { retryLimit: 1, retryDelay: 60 },
  // Runs every minute; a missed run is picked up by the next.
  [QUEUES.aiCompletions]: { retryLimit: 0 },
  // Runs every minute; each attempt gets one try, recorded in ai_gradings.
  [QUEUES.aiMarking]: { retryLimit: 0 },
  // Short retries: a code is only useful for 15 minutes.
  [QUEUES.sendEmailCode]: { retryLimit: 3, retryDelay: 10, retryBackoff: true },
  [QUEUES.notifyBatchAdded]: { retryLimit: 5, retryDelay: 30, retryBackoff: true },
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

export interface SendEmailCodeJob {
  codeId: string;
}

export interface NotifyBatchAddedJob {
  notificationId: string;
}
