import {
  AdminCourseSchema,
  CourseListResponseSchema,
  UploadPartsResponseSchema,
  UploadStartResponseSchema,
  type AdminCourse,
  type CourseInput,
  type CourseListQuery,
  type ItemInput,
  type ResourceInput,
} from '@elearning/contracts';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { ApiError, deleteJson, getJson, postJson, putJson } from '../../lib/api-client.ts';

export const COURSES_KEY = ['admin', 'courses'] as const;

const enc = encodeURIComponent;

export function coursesQuery(query: CourseListQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query) as [string, string | number | undefined][]) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return queryOptions({
    queryKey: [...COURSES_KEY, 'list', query],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/courses?${params.toString()}`, {
        schema: CourseListResponseSchema,
        signal,
      }),
    placeholderData: keepPreviousData,
  });
}

/** True while any file in the course is still being checked by the worker. */
export function hasPendingFiles(course: AdminCourse | undefined): boolean {
  return (
    course?.modules.some((m) =>
      m.topics.some((t) => t.resources.some((r) => r.file.status === 'QUARANTINED')),
    ) ?? false
  );
}

export function courseQuery(id: string) {
  return queryOptions({
    queryKey: [...COURSES_KEY, 'detail', id],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/courses/${enc(id)}`, { schema: AdminCourseSchema, signal }),
    // Refresh while uploads are being verified, so their status updates on its own.
    refetchInterval: (query) => (hasPendingFiles(query.state.data) ? 3000 : false),
  });
}

export const createCourse = (body: CourseInput) =>
  postJson('/api/v1/admin/courses', body, AdminCourseSchema);

export const updateCourse = (id: string, body: CourseInput) =>
  putJson(`/api/v1/admin/courses/${enc(id)}`, body, AdminCourseSchema);

export type CourseTransition = 'publish' | 'deactivate' | 'reactivate';
export const changeCourseStatus = (id: string, transition: CourseTransition) =>
  postJson(`/api/v1/admin/courses/${enc(id)}/${transition}`, {}, AdminCourseSchema);

export const addModule = (courseId: string, body: ItemInput) =>
  postJson(`/api/v1/admin/courses/${enc(courseId)}/modules`, body, AdminCourseSchema);

export const addTopic = (moduleId: string, body: ItemInput) =>
  postJson(`/api/v1/admin/modules/${enc(moduleId)}/topics`, body, AdminCourseSchema);

export type ItemKind = 'module' | 'topic' | 'resource';
const ITEM_PATH: Record<ItemKind, string> = {
  module: 'modules',
  topic: 'topics',
  resource: 'resources',
};

export const updateItem = (kind: ItemKind, id: string, body: ItemInput | ResourceInput) =>
  putJson(`/api/v1/admin/${ITEM_PATH[kind]}/${enc(id)}`, body, AdminCourseSchema);

export const moveItem = (kind: ItemKind, id: string, direction: 'up' | 'down') =>
  postJson(`/api/v1/admin/${ITEM_PATH[kind]}/${enc(id)}/move`, { direction }, AdminCourseSchema);

export const archiveItem = (kind: ItemKind, id: string) =>
  postJson(`/api/v1/admin/${ITEM_PATH[kind]}/${enc(id)}/archive`, {}, AdminCourseSchema);

/** Same-origin link that redirects to a short-lived file link. */
export const adminFileUrl = (resourceId: string) =>
  `/api/v1/admin/resources/${enc(resourceId)}/file`;

const PARALLEL_PARTS = 3;
const LINK_BATCH = 12;

/**
 * Uploads a file straight to private storage in parts, then creates the resource.
 * `onProgress` receives the fraction of bytes uploaded (per finished part).
 */
export async function uploadResource(
  topicId: string,
  file: File,
  details: ResourceInput,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (fraction: number) => void },
): Promise<AdminCourse> {
  const start = await postJson(
    `/api/v1/admin/topics/${enc(topicId)}/uploads`,
    { filename: file.name, sizeBytes: file.size },
    UploadStartResponseSchema,
  );
  const { fileId, partSize, partCount } = start;
  const etags = new Map<number, string>();
  let uploaded = 0;

  try {
    for (let first = 1; first <= partCount; first += LINK_BATCH) {
      const numbers = Array.from(
        { length: Math.min(LINK_BATCH, partCount - first + 1) },
        (_, i) => first + i,
      );
      const { parts } = await postJson(
        `/api/v1/admin/uploads/${enc(fileId)}/parts`,
        { partNumbers: numbers },
        UploadPartsResponseSchema,
      );
      const queue = [...parts];
      const worker = async () => {
        for (let part = queue.shift(); part !== undefined; part = queue.shift()) {
          const from = (part.partNumber - 1) * partSize;
          const blob = file.slice(from, Math.min(from + partSize, file.size));
          const response = await fetch(part.url, { method: 'PUT', body: blob, signal });
          const etag = response.headers.get('etag');
          if (!response.ok || etag === null) {
            throw new ApiError('The upload was interrupted. Check your connection and try again.');
          }
          etags.set(part.partNumber, etag);
          uploaded += blob.size;
          onProgress(uploaded / file.size);
        }
      };
      await Promise.all(Array.from({ length: PARALLEL_PARTS }, worker));
    }
    return await postJson(
      `/api/v1/admin/uploads/${enc(fileId)}/complete`,
      {
        ...details,
        topicId,
        parts: [...etags].map(([partNumber, etag]) => ({ partNumber, etag })),
      },
      AdminCourseSchema,
    );
  } catch (error) {
    // Best effort: leftovers are also removed by the worker after a day.
    void deleteJson(`/api/v1/admin/uploads/${enc(fileId)}`).catch(() => undefined);
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    if (error instanceof ApiError) throw error;
    throw new ApiError('The upload was interrupted. Check your connection and try again.');
  }
}
