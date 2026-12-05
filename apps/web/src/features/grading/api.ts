import {
  AdminAttemptSchema,
  AssessmentAttemptsResponseSchema,
  GradingQueueResponseSchema,
  type GradeRequest,
} from '@elearning/contracts';
import { queryOptions } from '@tanstack/react-query';
import { getJson, postJson } from '../../lib/api-client.ts';

const enc = encodeURIComponent;
export const GRADING_KEY = ['admin', 'grading'] as const;

export const gradingQueueQuery = () =>
  queryOptions({
    queryKey: [...GRADING_KEY, 'queue'],
    queryFn: ({ signal }) =>
      getJson('/api/v1/admin/grading', { schema: GradingQueueResponseSchema, signal }),
  });

export const attemptQuery = (id: string) =>
  queryOptions({
    queryKey: [...GRADING_KEY, 'attempt', id],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/attempts/${enc(id)}`, { schema: AdminAttemptSchema, signal }),
  });

export const assessmentAttemptsQuery = (assessmentId: string) =>
  queryOptions({
    queryKey: [...GRADING_KEY, 'assessment', assessmentId],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/assessments/${enc(assessmentId)}/attempts`, {
        schema: AssessmentAttemptsResponseSchema,
        signal,
      }),
  });

export const gradeAttempt = (id: string, grades: GradeRequest['grades']) =>
  postJson(`/api/v1/admin/attempts/${enc(id)}/grades`, { grades }, AdminAttemptSchema);

export const releaseResult = (id: string) =>
  postJson(`/api/v1/admin/attempts/${enc(id)}/release`, undefined, AdminAttemptSchema);

export const grantAttempt = (assessmentId: string, enrolmentId: string) =>
  postJson(
    `/api/v1/admin/assessments/${enc(assessmentId)}/attempt-grants`,
    { enrolmentId },
    AssessmentAttemptsResponseSchema,
  );
