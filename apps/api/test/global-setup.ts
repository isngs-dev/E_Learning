import { runMigrations } from '../src/db/migrate.ts';
import { createStorage } from '../src/lib/storage.ts';
import { testEnv, testStorageEnv } from './env.ts';

export default async function setup(): Promise<void> {
  await runMigrations({
    migratorUrl: testEnv.TEST_DATABASE_MIGRATOR_URL,
    runtimeRole: testEnv.DATABASE_RUNTIME_ROLE,
    logger: { info: () => undefined },
  });
  await createStorage({ ...testStorageEnv, STORAGE_REGION: 'us-east-1' }).ensureBucket([
    'http://localhost:3100',
  ]);
}
