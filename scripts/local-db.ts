import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function findBin(): string {
  const candidates = [
    process.env.PG_BIN,
    '/opt/homebrew/opt/postgresql@18/bin',
    '/opt/homebrew/opt/postgresql@17/bin',
    '/usr/lib/postgresql/18/bin',
    '/usr/lib/postgresql/17/bin',
    '/usr/lib/postgresql/16/bin',
  ];
  const found = candidates.find((path) => path && existsSync(join(path, 'initdb')));
  if (!found) throw new Error('PostgreSQL was not found. Install it or set PG_BIN to its bin folder.');
  return found;
}

/** Runs a private PostgreSQL that listens on 127.0.0.1 only. No Docker and no system service. */
export async function startPostgres(dataDir: string, port: number): Promise<{ url: string; process: ChildProcess; stop: () => Promise<void> }> {
  const bin = findBin();
  const data = resolve(dataDir);
  if (!existsSync(join(data, 'PG_VERSION'))) {
    mkdirSync(data, { recursive: true });
    execFileSync(join(bin, 'initdb'), ['-D', data, '-U', 'thamopay', '--auth=trust', '-E', 'UTF8', '--locale=C'], { stdio: 'pipe' });
  }
  const child = spawn(join(bin, 'postgres'), [
    '-D', data, '-p', String(port), '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=', '-c', 'shared_buffers=32MB',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  child.stderr!.on('data', (chunk: Buffer) => { log = (log + chunk.toString()).slice(-4000); });
  const exited = new Promise<void>((done) => child.once('exit', () => done()));

  for (let attempt = 0; ; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`PostgreSQL did not start:\n${log}`);
    try {
      execFileSync(join(bin, 'pg_isready'), ['-h', '127.0.0.1', '-p', String(port)], { stdio: 'ignore' });
      break;
    } catch {
      if (attempt > 100) throw new Error(`PostgreSQL is not ready:\n${log}`);
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  return {
    url: `postgres://thamopay@127.0.0.1:${port}/postgres`,
    process: child,
    stop: async () => { child.kill('SIGINT'); await exited; },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await startPostgres('.local-db', 54329);
  console.log(`PostgreSQL is running at ${server.url}\nPress Ctrl+C to stop.`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void server.stop().then(() => process.exit(0)));
}
