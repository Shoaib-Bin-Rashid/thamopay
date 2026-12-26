import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { startPostgres } from './local-db.ts';
import { migrate } from './migrate.ts';

/** One command for the whole demo: private PostgreSQL, tables, demo people and the built app. */
const folder = process.env.DEMO_DB_DIR ?? '.local-demo-db';
const port = process.env.PORT ?? '3000';
rmSync(folder, { recursive: true, force: true });
const server = await startPostgres(folder, Number(process.env.DEMO_DB_PORT ?? 54330));
const env = {
  ...process.env, DATABASE_URL: server.url, DEMO_MODE: '1', PORT: port, APP_ORIGIN: `http://localhost:${port}`,
  PIN_PEPPER: randomBytes(32).toString('hex'), HOLD_MINUTES: process.env.HOLD_MINUTES ?? '2',
};

await migrate(server.url);
const seed = spawnSync(process.execPath, ['scripts/seed.ts'], { env, stdio: 'inherit' });
if (seed.status !== 0) { await server.stop(); process.exit(1); }

const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', port], { env, stdio: 'inherit' });
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  app.kill('SIGTERM');
  await server.stop();
  process.exit(0);
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void stop());
app.once('exit', () => void stop());
