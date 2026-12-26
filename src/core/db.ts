import pg from 'pg';
import { POLICY, type Policy } from './config.ts';
import { AppError } from './errors.ts';

pg.types.setTypeParser(pg.types.builtins.INT8, (value) => {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`bigint out of safe range: ${value}`);
  return parsed;
});

export type Pool = pg.Pool;
export type Tx = pg.PoolClient;

/** Everything the core needs from outside. Tests replace the clock and the policy. */
export type Deps = { db: Pool; now: () => Date; pepper: string; policy: Policy };

export function createDeps(connectionString: string, pepper: string, overrides: Partial<Policy> = {}): Deps {
  if (pepper.length < 16) throw new Error('PIN_PEPPER must be at least 16 characters');
  return {
    db: new pg.Pool({ connectionString, max: 10 }),
    now: () => new Date(),
    pepper,
    policy: { ...POLICY, ...overrides },
  };
}

export async function inTx<T>(deps: Deps, work: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await deps.db.connect();
  let broken: Error | undefined;
  try {
    await tx.query('BEGIN');
    const result = await work(tx);
    await tx.query('COMMIT');
    return result;
  } catch (error) {
    await tx.query('ROLLBACK').catch((e: Error) => { broken = e; });
    if (error instanceof pg.DatabaseError && error.constraint === 'no_overdraft') {
      throw new AppError('insufficient_funds');
    }
    throw error;
  } finally {
    tx.release(broken);
  }
}

export type User = {
  id: string;
  phone: string;
  name: string;
  role: 'user' | 'agent' | 'merchant' | 'admin';
  pin_hash: string;
  failed_pins: number;
  pin_locked_until: Date | null;
  panic_locked_at: Date | null;
  unlock_requested_at: Date | null;
  created_at: Date;
};

/**
 * Locks users in id order. Every operation that moves money calls this first,
 * so two operations touching the same people always queue and never deadlock.
 */
export async function lockUsers(tx: Tx, ids: (string | null)[]): Promise<Map<string, User>> {
  const unique = [...new Set(ids.filter((id) => id !== null))];
  const { rows } = await tx.query<User>('SELECT * FROM users WHERE id = ANY($1) ORDER BY id FOR UPDATE', [unique]);
  if (rows.length !== unique.length) throw new AppError('not_found');
  return new Map(rows.map((user) => [user.id, user]));
}

export async function audit(
  tx: Tx, deps: Deps, actorId: string | null, action: string, subject = '', data: Record<string, unknown> = {},
): Promise<void> {
  await tx.query(
    'INSERT INTO audit_log (actor_id, action, subject, data, created_at) VALUES ($1, $2, $3, $4, $5)',
    [actorId, action, subject, JSON.stringify(data), deps.now()],
  );
}
