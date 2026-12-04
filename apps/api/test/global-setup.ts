import { runMigrations } from '../src/db/migrate.ts';
import { testEnv } from './env.ts';

export default async function setup(): Promise<void> {
  await runMigrations({
    migratorUrl: testEnv.TEST_DATABASE_MIGRATOR_URL,
    runtimeRole: testEnv.DATABASE_RUNTIME_ROLE,
    logger: { info: () => undefined },
  });
}
