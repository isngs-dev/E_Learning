import {
  AiAnalysesResponseSchema,
  AiAnalysisSchema,
  CoursePerformanceSchema,
  LearnerPerformanceSchema,
} from '@elearning/contracts';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { getJson, postJson, queryString } from '../../lib/api-client.ts';

const enc = encodeURIComponent;

export const coursePerformanceQuery = (courseId: string, batchId?: string) =>
  queryOptions({
    queryKey: ['admin', 'performance', 'course', courseId, batchId ?? 'all'],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/courses/${enc(courseId)}/performance?${queryString({ batchId })}`, {
        schema: CoursePerformanceSchema,
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const learnerPerformanceQuery = (enrolmentId: string) =>
  queryOptions({
    queryKey: ['admin', 'performance', 'enrolment', enrolmentId],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/enrolments/${enc(enrolmentId)}/performance`, {
        schema: LearnerPerformanceSchema,
        signal,
      }),
  });

export const aiAnalysesQuery = (enrolmentId: string) =>
  queryOptions({
    queryKey: ['admin', 'ai-analyses', enrolmentId],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/enrolments/${enc(enrolmentId)}/ai-analyses`, {
        schema: AiAnalysesResponseSchema,
        signal,
      }),
    // While an analysis is being prepared, look again every few seconds.
    refetchInterval: (query) => (query.state.data?.items[0]?.status === 'PENDING' ? 4000 : false),
  });

export const requestAiAnalysis = (enrolmentId: string) =>
  postJson(`/api/v1/admin/enrolments/${enc(enrolmentId)}/ai-analyses`, {}, AiAnalysisSchema);

export const reviewAiAnalysis = (id: string, decision: 'approve' | 'reject') =>
  postJson(`/api/v1/admin/ai-analyses/${enc(id)}/${decision}`, {}, AiAnalysisSchema);
