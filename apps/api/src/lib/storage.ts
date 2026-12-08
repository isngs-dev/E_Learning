import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  NoSuchKey,
  NotFound,
  PutBucketCorsCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface StorageConfig {
  STORAGE_ENDPOINT: string;
  STORAGE_REGION: string;
  STORAGE_BUCKET: string;
  STORAGE_ACCESS_KEY_ID: string;
  STORAGE_SECRET_ACCESS_KEY: string;
}

/** `imports` holds files staged for a seed command (cli/seed-iti-courses.ts); never served. */
export type Area = 'quarantine' | 'content' | 'imports';

/** Presigned upload-part links. Long enough for one 16 MiB part on a slow connection. */
const PART_URL_SECONDS = 15 * 60;
/** Presigned download links (ADR 0005). */
export const DOWNLOAD_URL_SECONDS = 5 * 60;

/**
 * Private object storage (DigitalOcean Spaces in hosted environments, an S3-compatible
 * emulator locally). Objects are never public: every read and write is presigned or
 * made with the runtime key.
 */
export function createStorage(config: StorageConfig) {
  const bucket = config.STORAGE_BUCKET;
  const client = new S3Client({
    endpoint: config.STORAGE_ENDPOINT,
    region: config.STORAGE_REGION,
    // Path-style keeps one storage origin for the CSP and works on Spaces and emulators.
    forcePathStyle: true,
    // Presigned part URLs must not pin a checksum of an empty body.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: config.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: config.STORAGE_SECRET_ACCESS_KEY,
    },
  });
  const path = (area: Area, key: string) => `${area}/${key}`;

  return {
    /** Origin browsers upload to and download from (for the CSP). */
    origin: new URL(config.STORAGE_ENDPOINT).origin,

    async startUpload(key: string, contentType: string): Promise<string> {
      const { UploadId } = await client.send(
        new CreateMultipartUploadCommand({
          Bucket: bucket,
          Key: path('quarantine', key),
          ContentType: contentType,
        }),
      );
      if (UploadId === undefined) throw new Error('storage returned no upload id');
      return UploadId;
    },

    partUrl(key: string, uploadId: string, partNumber: number): Promise<string> {
      return getSignedUrl(
        client,
        new UploadPartCommand({
          Bucket: bucket,
          Key: path('quarantine', key),
          UploadId: uploadId,
          PartNumber: partNumber,
        }),
        { expiresIn: PART_URL_SECONDS },
      );
    },

    async completeUpload(
      key: string,
      uploadId: string,
      parts: { partNumber: number; etag: string }[],
    ): Promise<void> {
      await client.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: path('quarantine', key),
          UploadId: uploadId,
          MultipartUpload: {
            Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })),
          },
        }),
      );
    },

    async abortUpload(key: string, uploadId: string): Promise<void> {
      await client
        .send(
          new AbortMultipartUploadCommand({
            Bucket: bucket,
            Key: path('quarantine', key),
            UploadId: uploadId,
          }),
        )
        .catch((error: unknown) => {
          if (!isMissing(error)) throw error;
        });
    },

    /** Size in bytes, or null when the object does not exist. */
    async size(area: Area, key: string): Promise<number | null> {
      try {
        const head = await client.send(
          new HeadObjectCommand({ Bucket: bucket, Key: path(area, key) }),
        );
        return head.ContentLength ?? null;
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },

    /** Reads bytes [start, end] inclusive. */
    async readRange(area: Area, key: string, start: number, end: number): Promise<Buffer> {
      const result = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: path(area, key),
          Range: `bytes=${start}-${end}`,
        }),
      );
      if (result.Body === undefined) return Buffer.alloc(0);
      return Buffer.from(await result.Body.transformToByteArray());
    },

    /** Moves a verified object out of quarantine, fixing its stored content type. */
    async promote(key: string, contentType: string): Promise<void> {
      await client.send(
        new CopyObjectCommand({
          Bucket: bucket,
          Key: path('content', key),
          CopySource: `${bucket}/${path('quarantine', key)}`,
          ContentType: contentType,
          MetadataDirective: 'REPLACE',
        }),
      );
      await this.remove('quarantine', key);
    },

    async remove(area: Area, key: string): Promise<void> {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: path(area, key) }));
    },

    downloadUrl(
      key: string,
      options: { contentType: string; disposition: string },
    ): Promise<string> {
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: path('content', key),
          ResponseContentType: options.contentType,
          ResponseContentDisposition: options.disposition,
          ResponseCacheControl: 'private, no-store',
        }),
        { expiresIn: DOWNLOAD_URL_SECONDS },
      );
    },

    /** Creates the bucket if needed and allows browser uploads from `origins`. */
    async ensureBucket(origins: string[]): Promise<void> {
      try {
        await client.send(new HeadBucketCommand({ Bucket: bucket }));
      } catch (error) {
        if (!isMissing(error)) throw error;
        await client.send(new CreateBucketCommand({ Bucket: bucket }));
      }
      await client.send(
        new PutBucketCorsCommand({
          Bucket: bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: origins,
                AllowedMethods: ['PUT', 'GET', 'HEAD'],
                AllowedHeaders: ['*'],
                ExposeHeaders: ['ETag'],
                MaxAgeSeconds: 3600,
              },
            ],
          },
        }),
      );
    },
  };
}

export type Storage = ReturnType<typeof createStorage>;

function isMissing(error: unknown): boolean {
  if (error instanceof NoSuchKey || error instanceof NotFound) return true;
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'NoSuchUpload' || name === 'NoSuchBucket' || name === 'NotFound';
}
