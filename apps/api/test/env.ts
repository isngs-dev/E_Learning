import { z } from 'zod';

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

/** Integration tests run only against the isolated test database. */
export const testEnv = z
  .object({
    TEST_DATABASE_URL: postgresUrl,
    TEST_DATABASE_MIGRATOR_URL: postgresUrl,
    DATABASE_RUNTIME_ROLE: z.string().default('app_runtime'),
    STORAGE_ENDPOINT: z.url(),
    STORAGE_ACCESS_KEY_ID: z.string().min(1),
    STORAGE_SECRET_ACCESS_KEY: z.string().min(1),
    TEST_STORAGE_BUCKET: z.string().default('elearning-test'),
  })
  .parse(process.env);

/** Storage settings for integration tests: the local emulator, with a test-only bucket. */
export const testStorageEnv = {
  STORAGE_ENDPOINT: testEnv.STORAGE_ENDPOINT,
  STORAGE_BUCKET: testEnv.TEST_STORAGE_BUCKET,
  STORAGE_ACCESS_KEY_ID: testEnv.STORAGE_ACCESS_KEY_ID,
  STORAGE_SECRET_ACCESS_KEY: testEnv.STORAGE_SECRET_ACCESS_KEY,
};
