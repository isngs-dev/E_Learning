import {
  AdminAssessmentSchema,
  BenchmarkListResponseSchema,
  BenchmarkSchema,
  CourseAssessmentsSchema,
  ObjectiveListResponseSchema,
  ObjectiveSchema,
  type AssessmentItemInput,
  type BenchmarkInput,
  type CreateAssessmentRequest,
  type DraftSettingsRequest,
} from '@elearning/contracts';
import { queryOptions } from '@tanstack/react-query';
import { deleteJsonAs, getJson, postJson, putJson } from '../../lib/api-client.ts';

const enc = encodeURIComponent;
export const ASSESSMENTS_KEY = ['admin', 'assessments'] as const;

export const courseAssessmentsQuery = (courseId: string) =>
  queryOptions({
    queryKey: [...ASSESSMENTS_KEY, 'course', courseId],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/courses/${enc(courseId)}/assessments`, {
        schema: CourseAssessmentsSchema,
        signal,
      }),
  });

export const objectivesQuery = (courseId: string) =>
  queryOptions({
    queryKey: [...ASSESSMENTS_KEY, 'objectives', courseId],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/courses/${enc(courseId)}/objectives`, {
        schema: ObjectiveListResponseSchema,
        signal,
      }),
  });

export const benchmarksQuery = (courseId: string) =>
  queryOptions({
    queryKey: [...ASSESSMENTS_KEY, 'benchmarks', courseId],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/courses/${enc(courseId)}/benchmarks`, {
        schema: BenchmarkListResponseSchema,
        signal,
      }),
  });

export const assessmentQuery = (id: string) =>
  queryOptions({
    queryKey: [...ASSESSMENTS_KEY, 'detail', id],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/assessments/${enc(id)}`, { schema: AdminAssessmentSchema, signal }),
  });

// Objectives
export const createObjective = (courseId: string, statement: string) =>
  postJson(`/api/v1/admin/courses/${enc(courseId)}/objectives`, { statement }, ObjectiveSchema);
export const updateObjective = (id: string, statement: string) =>
  putJson(`/api/v1/admin/objectives/${enc(id)}`, { statement }, ObjectiveSchema);
export const setObjectiveArchived = (id: string, archived: boolean) =>
  postJson(
    `/api/v1/admin/objectives/${enc(id)}/${archived ? 'archive' : 'reactivate'}`,
    {},
    ObjectiveSchema,
  );

// Assessments
export const createAssessment = (courseId: string, body: CreateAssessmentRequest) =>
  postJson(`/api/v1/admin/courses/${enc(courseId)}/assessments`, body, AdminAssessmentSchema);
export const renameAssessment = (id: string, title: string) =>
  putJson(`/api/v1/admin/assessments/${enc(id)}`, { title }, AdminAssessmentSchema);
export const archiveAssessment = (id: string) =>
  postJson(`/api/v1/admin/assessments/${enc(id)}/archive`, {});
export const updateDraftSettings = (id: string, body: DraftSettingsRequest) =>
  putJson(`/api/v1/admin/assessments/${enc(id)}/draft`, body, AdminAssessmentSchema);
export type AssessmentAction = 'versions' | 'publish' | 'copy-pre-questions';
export const runAssessmentAction = (id: string, action: AssessmentAction) =>
  postJson(`/api/v1/admin/assessments/${enc(id)}/${action}`, {}, AdminAssessmentSchema);

// Draft questions
export const addItem = (assessmentId: string, body: AssessmentItemInput) =>
  postJson(`/api/v1/admin/assessments/${enc(assessmentId)}/items`, body, AdminAssessmentSchema);
export const updateItem = (itemId: string, body: AssessmentItemInput) =>
  putJson(`/api/v1/admin/assessment-items/${enc(itemId)}`, body, AdminAssessmentSchema);
export const moveItem = (itemId: string, direction: 'up' | 'down') =>
  postJson(
    `/api/v1/admin/assessment-items/${enc(itemId)}/move`,
    { direction },
    AdminAssessmentSchema,
  );
export const removeItem = (itemId: string) =>
  deleteJsonAs(`/api/v1/admin/assessment-items/${enc(itemId)}`, AdminAssessmentSchema);

// Benchmarks
export const createBenchmark = (courseId: string, body: BenchmarkInput) =>
  postJson(`/api/v1/admin/courses/${enc(courseId)}/benchmarks`, body, BenchmarkSchema);
export const updateBenchmark = (id: string, body: BenchmarkInput) =>
  putJson(`/api/v1/admin/benchmarks/${enc(id)}`, body, BenchmarkSchema);
export const setBenchmarkArchived = (id: string, archived: boolean) =>
  postJson(
    `/api/v1/admin/benchmarks/${enc(id)}/${archived ? 'archive' : 'reactivate'}`,
    {},
    BenchmarkSchema,
  );
