import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import { startPostgres } from '../../scripts/local-db.ts';
import { migrate } from '../../scripts/migrate.ts';

declare module 'vitest' {
  export interface ProvidedContext { databaseUrl: string }
}

/** Uses TEST_DATABASE_URL when CI provides one, otherwise starts a throwaway PostgreSQL. */
export default async function setup(project: TestProject) {
  const external = process.env.TEST_DATABASE_URL;
  if (external) {
    await migrate(external);
    project.provide('databaseUrl', external);
    return;
  }
  const folder = mkdtempSync(join(tmpdir(), 'thamopay-test-'));
  const server = await startPostgres(folder, 54331);
  await migrate(server.url);
  project.provide('databaseUrl', server.url);
  return async () => {
    await server.stop();
    rmSync(folder, { recursive: true, force: true });
  };
}
