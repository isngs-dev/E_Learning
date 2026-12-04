import { pino } from 'pino';
import { z } from 'zod';
import { loggerOptions } from '../lib/logger.ts';
import { createStorage } from '../lib/storage.ts';

/**
 * Creates the storage bucket if needed and sets its CORS rule so browsers on
 * PUBLIC_ORIGIN can upload. Used for the local emulator and to provision a Spaces
 * bucket (run once with that environment's settings).
 */
const env = z
  .object({
    PUBLIC_ORIGIN: z.url().transform((value) => new URL(value).origin),
    STORAGE_ENDPOINT: z.url(),
    STORAGE_REGION: z.string().default('us-east-1'),
    STORAGE_BUCKET: z.string().min(3),
    STORAGE_ACCESS_KEY_ID: z.string().min(1),
    STORAGE_SECRET_ACCESS_KEY: z.string().min(1),
  })
  .parse(process.env);

await createStorage(env).ensureBucket([env.PUBLIC_ORIGIN]);
pino(loggerOptions('info', 'storage-setup')).info(
  { bucket: env.STORAGE_BUCKET, uploadOrigin: env.PUBLIC_ORIGIN },
  'storage bucket ready',
);
