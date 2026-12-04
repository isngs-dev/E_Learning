import { LearnerCourseListResponseSchema, LearnerCourseSchema } from '@elearning/contracts';
import { queryOptions } from '@tanstack/react-query';
import { getJson } from '../../lib/api-client.ts';

export const myCoursesQuery = () =>
  queryOptions({
    queryKey: ['learner', 'courses'],
    queryFn: ({ signal }) =>
      getJson('/api/v1/learner/courses', { schema: LearnerCourseListResponseSchema, signal }),
  });

export const myCourseQuery = (id: string) =>
  queryOptions({
    queryKey: ['learner', 'courses', id],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/learner/courses/${encodeURIComponent(id)}`, {
        schema: LearnerCourseSchema,
        signal,
      }),
  });

/** Same-origin link that checks access, then redirects to a 5-minute file link. */
export const learnerFileUrl = (resourceId: string) =>
  `/api/v1/learner/resources/${encodeURIComponent(resourceId)}/file`;
