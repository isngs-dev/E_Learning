import { CoursePerformanceSchema, LearnerPerformanceSchema } from '@elearning/contracts';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { getJson, queryString } from '../../lib/api-client.ts';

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
