import {
  BatchListResponseSchema,
  BatchSchema,
  EnrolmentListResponseSchema,
  EnrolmentSchema,
  EnrolResponseSchema,
  type BatchInput,
  type BatchStatus,
  type EnrolmentListQuery,
  type EnrolRequest,
} from '@elearning/contracts';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { getJson, postJson, putJson, queryString } from '../../lib/api-client.ts';

export const ENROLMENTS_KEY = ['admin', 'enrolments'] as const;
export const BATCHES_KEY = ['admin', 'batches'] as const;

const enc = encodeURIComponent;

export function enrolmentsQuery(query: EnrolmentListQuery) {
  return queryOptions({
    queryKey: [...ENROLMENTS_KEY, query],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/enrolments?${queryString(query)}`, {
        schema: EnrolmentListResponseSchema,
        signal,
      }),
    placeholderData: keepPreviousData,
  });
}

export function batchesQuery(status?: BatchStatus) {
  return queryOptions({
    queryKey: [...BATCHES_KEY, status ?? 'all'],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/batches?${queryString({ status })}`, {
        schema: BatchListResponseSchema,
        signal,
      }),
  });
}

export const enrolLearners = (courseId: string, body: EnrolRequest) =>
  postJson(`/api/v1/admin/courses/${enc(courseId)}/enrolments`, body, EnrolResponseSchema);

export const withdrawEnrolment = (id: string) =>
  postJson(`/api/v1/admin/enrolments/${enc(id)}/withdraw`, {}, EnrolmentSchema);

export const changeEnrolmentBatch = (id: string, batchId: string | null) =>
  putJson(`/api/v1/admin/enrolments/${enc(id)}`, { batchId }, EnrolmentSchema);

export const createBatch = (body: BatchInput) =>
  postJson('/api/v1/admin/batches', body, BatchSchema);

export const updateBatch = (id: string, body: BatchInput) =>
  putJson(`/api/v1/admin/batches/${enc(id)}`, body, BatchSchema);

export const setBatchArchived = (id: string, archived: boolean) =>
  postJson(
    `/api/v1/admin/batches/${enc(id)}/${archived ? 'archive' : 'reactivate'}`,
    {},
    BatchSchema,
  );

/** "3 learners enrolled. 1 restored. 2 were already enrolled." */
export function enrolSummary(result: {
  enrolled: number;
  restored: number;
  alreadyEnrolled: number;
}) {
  const n = (count: number, one: string, many: string) =>
    `${String(count)} ${count === 1 ? one : many}`;
  const parts = [];
  if (result.enrolled > 0) parts.push(`${n(result.enrolled, 'learner', 'learners')} enrolled.`);
  if (result.restored > 0)
    parts.push(`${n(result.restored, 'withdrawn enrolment', 'withdrawn enrolments')} restored.`);
  if (result.alreadyEnrolled > 0)
    parts.push(`${n(result.alreadyEnrolled, 'learner was', 'learners were')} already enrolled.`);
  return parts.join(' ');
}
