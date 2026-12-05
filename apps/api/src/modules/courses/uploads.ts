import { randomUUID } from 'node:crypto';
import {
  FILE_TYPES,
  fileExtension,
  type ResourceInput,
  type UploadStartResponse,
} from '@elearning/contracts';
import { and, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database } from '../../db/client.ts';
import { fileObjects, learningResources, modules, topics } from '../../db/schema/index.ts';
import type { JobQueue } from '../../jobs/queue.ts';
import { QUEUES, type VerifyUploadJob } from '../../jobs/queues.ts';
import { AppError } from '../../lib/errors.ts';
import type { Scanner } from '../../lib/malware-scan.ts';
import type { Storage } from '../../lib/storage.ts';
import { recordAudit } from '../audit/record.ts';
import { checkSignature } from './file-signature.ts';
import { courseIdOfTopic, getAdminCourse, insertResource, type Actor } from './service.ts';

const MIB = 1_048_576;
const MIN_PART_SIZE = 16 * MIB;
const MAX_PARTS = 10_000;
/** Uploads never completed, or completed but never attached, are removed after this. */
const ABANDONED_AFTER = '24 hours';

const NOT_FOUND = new AppError(404, 'not-found', 'This item does not exist.');

export const ALLOWED_TYPES_MESSAGE = 'Choose a PDF, Word, PowerPoint, Excel, MP4 or WebM file.';

function sizeLabel(bytes: number): string {
  return bytes >= 1024 * MIB ? `${bytes / (1024 * MIB)} GB` : `${bytes / MIB} MB`;
}

/** Checks the declared name and size, and opens a multipart upload into quarantine. */
export async function startUpload(
  database: Database,
  storage: Storage,
  actor: Actor,
  topicId: string,
  input: { filename: string; sizeBytes: number },
): Promise<UploadStartResponse> {
  const ext = fileExtension(input.filename);
  if (ext === null) {
    throw new AppError(422, 'file-type-not-allowed', ALLOWED_TYPES_MESSAGE, [
      { path: '/file', message: ALLOWED_TYPES_MESSAGE },
    ]);
  }
  const type = FILE_TYPES[ext];
  if (input.sizeBytes > type.maxBytes) {
    const message = `This file is larger than the ${sizeLabel(type.maxBytes)} limit for .${ext} files.`;
    throw new AppError(422, 'file-too-large', message, [{ path: '/file', message }]);
  }
  const [topic] = await database.db
    .select({ id: topics.id })
    .from(topics)
    .innerJoin(modules, eq(modules.id, topics.moduleId))
    .where(and(eq(topics.id, topicId), isNull(topics.archivedAt), isNull(modules.archivedAt)));
  if (topic === undefined) throw NOT_FOUND;

  const storageKey = randomUUID();
  const uploadId = await storage.startUpload(storageKey, type.mimeType);
  const [file] = await database.db
    .insert(fileObjects)
    .values({
      storageKey,
      originalFilename: input.filename,
      mimeType: type.mimeType,
      sizeBytes: input.sizeBytes,
      uploadId,
      uploadedBy: actor.actorUserId,
    })
    .returning({ id: fileObjects.id });
  if (file === undefined) throw new Error('insert failed');

  const partSize = Math.max(MIN_PART_SIZE, Math.ceil(input.sizeBytes / MAX_PARTS));
  return { fileId: file.id, partSize, partCount: Math.ceil(input.sizeBytes / partSize) };
}

async function openUpload(database: Database, fileId: string) {
  const [file] = await database.db
    .select()
    .from(fileObjects)
    .where(and(eq(fileObjects.id, fileId), isNotNull(fileObjects.uploadId)));
  if (file?.uploadId === undefined || file.uploadId === null) throw NOT_FOUND;
  return { ...file, uploadId: file.uploadId };
}

export async function presignParts(
  database: Database,
  storage: Storage,
  fileId: string,
  partNumbers: number[],
) {
  const file = await openUpload(database, fileId);
  const parts = await Promise.all(
    [...new Set(partNumbers)].map(async (partNumber) => ({
      partNumber,
      url: await storage.partUrl(file.storageKey, file.uploadId, partNumber),
    })),
  );
  return { parts };
}

/**
 * Finishes the multipart upload, adds the resource to the topic and queues the
 * verification job. The file stays in quarantine until that job passes it.
 */
export async function completeUpload(
  database: Database,
  storage: Storage,
  jobs: JobQueue,
  actor: Actor,
  fileId: string,
  input: ResourceInput & { topicId: string; parts: { partNumber: number; etag: string }[] },
) {
  const file = await openUpload(database, fileId);
  const ext = fileExtension(file.originalFilename);
  if (ext === null) throw NOT_FOUND;
  const parts = [...input.parts].sort((a, b) => a.partNumber - b.partNumber);
  try {
    await storage.completeUpload(file.storageKey, file.uploadId, parts);
  } catch {
    throw new AppError(
      409,
      'upload-incomplete',
      'The upload did not finish. Try uploading the file again.',
    );
  }

  return database.transaction(async (tx) => {
    const [claimed] = await tx.db
      .update(fileObjects)
      .set({ uploadId: null })
      .where(and(eq(fileObjects.id, fileId), isNotNull(fileObjects.uploadId)))
      .returning({ id: fileObjects.id });
    if (claimed === undefined) throw NOT_FOUND;
    const resourceId = await insertResource(tx.db, input.topicId, {
      title: input.title,
      description: input.description,
      isRequired: input.isRequired,
      fileObjectId: fileId,
      kind: FILE_TYPES[ext].kind,
    });
    const job: VerifyUploadJob = { fileId };
    await jobs.send(QUEUES.verifyUpload, job, tx.sql);
    const courseId = await courseIdOfTopic(tx.db, input.topicId);
    await recordAudit(tx.db, actor, {
      action: 'resource.created',
      entityType: 'resource',
      entityId: resourceId,
      metadata: { courseId, fileId },
    });
    return getAdminCourse(tx.db, courseId);
  });
}

/** Abandons an upload that has not been attached to a resource. */
export async function cancelUpload(database: Database, storage: Storage, fileId: string) {
  const file = await openUpload(database, fileId);
  await storage.abortUpload(file.storageKey, file.uploadId);
  await database.db
    .delete(fileObjects)
    .where(and(eq(fileObjects.id, fileId), isNotNull(fileObjects.uploadId)));
}

export interface UploadJobDeps {
  database: Database;
  storage: Storage;
  logger: Pick<Logger, 'info' | 'warn'>;
}

export const MALWARE_MESSAGE =
  'This file was rejected because the malware scan found a threat. It has been deleted.';

/**
 * Worker: checks the stored size, the file signature and the malware scan, then promotes
 * the file to the content area (AVAILABLE) or deletes it (REJECTED, with a reason for the
 * Admin). Storage and scanner errors throw so the job is retried; the file stays
 * quarantined meanwhile (fails closed).
 */
export async function verifyUpload(
  { database, storage, logger, scan }: UploadJobDeps & { scan: Scanner },
  job: VerifyUploadJob,
) {
  const [file] = await database.db
    .select()
    .from(fileObjects)
    .where(
      and(
        eq(fileObjects.id, job.fileId),
        eq(fileObjects.status, 'QUARANTINED'),
        isNull(fileObjects.uploadId),
      ),
    );
  if (file === undefined) return;

  const ext = fileExtension(file.originalFilename);
  const size = await storage.size('quarantine', file.storageKey);
  let reason: string | null = null;
  if (ext === null) reason = ALLOWED_TYPES_MESSAGE;
  else if (size === null) {
    // A retry after the promotion succeeded but the status update did not.
    if ((await storage.size('content', file.storageKey)) === file.sizeBytes) {
      await database.db
        .update(fileObjects)
        .set({ status: 'AVAILABLE' })
        .where(eq(fileObjects.id, file.id));
      return;
    }
    reason = 'The upload did not finish. Upload the file again.';
  } else if (size !== file.sizeBytes || size > FILE_TYPES[ext].maxBytes) {
    reason = 'The uploaded file is not the size that was declared. Upload it again.';
  } else {
    const read = (start: number, end: number) =>
      storage.readRange('quarantine', file.storageKey, start, end);
    const result = await checkSignature(ext, size, read);
    if (!result.ok) reason = result.reason;
    else {
      const verdict = await scan(read, size);
      if (!verdict.clean) {
        reason = MALWARE_MESSAGE;
        logger.warn({ fileId: file.id, signature: verdict.signature }, 'malware found in upload');
      }
    }
  }

  if (reason === null) {
    await storage.promote(file.storageKey, file.mimeType);
    await database.db
      .update(fileObjects)
      .set({ status: 'AVAILABLE' })
      .where(eq(fileObjects.id, file.id));
    logger.info({ fileId: file.id }, 'upload verified');
  } else {
    if (size !== null) await storage.remove('quarantine', file.storageKey);
    await database.db
      .update(fileObjects)
      .set({ status: 'REJECTED', rejectionReason: reason })
      .where(eq(fileObjects.id, file.id));
    logger.warn({ fileId: file.id }, 'upload rejected');
  }
}

/** Worker (scheduled): removes uploads that were started but never attached to a resource. */
export async function purgeAbandonedUploads({ database, storage, logger }: UploadJobDeps) {
  const abandoned = await database.db
    .select({
      id: fileObjects.id,
      storageKey: fileObjects.storageKey,
      uploadId: fileObjects.uploadId,
    })
    .from(fileObjects)
    .leftJoin(learningResources, eq(learningResources.fileObjectId, fileObjects.id))
    .where(
      and(
        eq(fileObjects.status, 'QUARANTINED'),
        isNull(learningResources.id),
        lt(fileObjects.createdAt, sql`now() - ${ABANDONED_AFTER}::interval`),
      ),
    )
    .limit(500);
  for (const file of abandoned) {
    if (file.uploadId !== null) await storage.abortUpload(file.storageKey, file.uploadId);
    await storage.remove('quarantine', file.storageKey);
    await database.db.delete(fileObjects).where(eq(fileObjects.id, file.id));
  }
  if (abandoned.length > 0) logger.info({ count: abandoned.length }, 'abandoned uploads removed');
}
