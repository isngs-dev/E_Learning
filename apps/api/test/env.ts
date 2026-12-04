import { z } from 'zod';

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

/** Integration tests run only against the isolated test database. */
export const testEnv = z
  .object({
    TEST_DATABASE_URL: postgresUrl,
    TEST_DATABASE_MIGRATOR_URL: postgresUrl,
    DATABASE_RUNTIME_ROLE: z.string().default('app_runtime'),
  })
  .parse(process.env);
