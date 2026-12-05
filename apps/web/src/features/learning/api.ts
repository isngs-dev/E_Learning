import {
  LearnerAssessmentSchema,
  LearnerCourseListResponseSchema,
  LearnerCourseSchema,
  LearnerResultsSchema,
  SavedResponseSchema,
  type Answer,
} from '@elearning/contracts';
import { queryOptions } from '@tanstack/react-query';
import { deleteJson, getJson, postJson, putJson } from '../../lib/api-client.ts';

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

export const myResultsQuery = (courseId: string) =>
  queryOptions({
    queryKey: ['learner', 'courses', courseId, 'results'],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/learner/courses/${encodeURIComponent(courseId)}/results`, {
        schema: LearnerResultsSchema,
        signal,
      }),
  });

/** Same-origin download of the learner's own certificate. */
export const myCertificatePdfUrl = (id: string) =>
  `/api/v1/learner/certificates/${encodeURIComponent(id)}/pdf`;

/** Marks a resource complete, or undoes it (D-12). */
export const setResourceCompleted = (resourceId: string, completed: boolean) => {
  const path = `/api/v1/learner/resources/${encodeURIComponent(resourceId)}/completion`;
  return completed ? putJson(path) : deleteJson(path);
};

/** Same-origin link that checks access, then redirects to a 5-minute file link. */
export const learnerFileUrl = (resourceId: string) =>
  `/api/v1/learner/resources/${encodeURIComponent(resourceId)}/file`;

export const myAssessmentQuery = (id: string) =>
  queryOptions({
    queryKey: ['learner', 'assessments', id],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/learner/assessments/${encodeURIComponent(id)}`, {
        schema: LearnerAssessmentSchema,
        signal,
      }),
  });

export const startAttempt = (assessmentId: string) =>
  postJson(
    `/api/v1/learner/assessments/${encodeURIComponent(assessmentId)}/attempts`,
    undefined,
    LearnerAssessmentSchema,
  );

export const saveAnswer = (attemptId: string, itemId: string, answer: Answer | null) =>
  putJson(
    `/api/v1/learner/attempts/${encodeURIComponent(attemptId)}/responses/${encodeURIComponent(itemId)}`,
    { answer },
    SavedResponseSchema,
  );

export const submitAttempt = (attemptId: string) =>
  postJson(
    `/api/v1/learner/attempts/${encodeURIComponent(attemptId)}/submit`,
    undefined,
    LearnerAssessmentSchema,
  );
