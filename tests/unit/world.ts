import { randomUUID } from 'node:crypto';
import { expect, inject } from 'vitest';
import { register, type Actor } from '../../src/core/auth.ts';
import type { Policy } from '../../src/core/config.ts';
import { createDeps, type User } from '../../src/core/db.ts';
import { AppError, type ErrorCode } from '../../src/core/errors.ts';
import { cashIn, issueToAgent, sendMoney, type Transfer } from '../../src/core/transfers.ts';

export const PIN = '48291';
export const TK = 100;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
const START = new Date('2027-01-10T06:00:00Z').getTime();

let nextPhone = Math.floor(Math.random() * 9_000_000) * 10;
export const newPhone = () => `017${String(nextPhone++).padStart(8, '0')}`;
export const key = () => randomUUID();

/** A test world with its own clock. Each test makes its own people, so tests share a database safely. */
export function createWorld(policy: Partial<Policy> = {}) {
  let time = START;
  const deps = { ...createDeps(inject('databaseUrl'), 'test-pepper-test-pepper', policy), now: () => new Date(time) };
  let admin: Actor | undefined;
  let agent: Actor | undefined;

  const person = async (role: User['role'] = 'user', name = 'Test Person'): Promise<Actor> => ({
    user: await register(deps, { phone: newPhone(), name, pin: PIN, role }, key()), deviceId: key(), deviceTrusted: true,
  });

  return {
    deps,
    person,
    advance: (ms: number) => { time += ms; },
    async fund(who: Actor, taka: number) {
      admin ??= await person('admin');
      agent ??= await person('agent');
      for (let left = taka; left > 0; left -= 50_000) {
        const amount = Math.min(left, 50_000) * TK;
        await issueToAgent(deps, admin, { phone: agent.user.phone, amount, pin: PIN, idempotencyKey: key() });
        await cashIn(deps, agent, { phone: who.user.phone, amount, pin: PIN, idempotencyKey: key() });
      }
    },
    /** A person whose account is older than a week. */
    async established(taka = 0): Promise<Actor> {
      const who = await person();
      await deps.db.query("UPDATE users SET created_at = created_at - interval '60 days' WHERE id = $1", [who.user.id]);
      who.user.created_at = new Date(who.user.created_at.getTime() - 60 * DAY);
      if (taka) await this.fund(who, taka);
      return who;
    },
    send: (from: Actor, to: Actor, taka: number, idempotencyKey = key()): Promise<Transfer> =>
      sendMoney(deps, from, { phone: to.user.phone, amount: taka * TK, pin: PIN, idempotencyKey }),
    async balance(who: Actor, kind: 'wallet' | 'held' | 'box' = 'wallet'): Promise<number> {
      const { rows } = await deps.db.query<{ balance_minor: number }>(
        'SELECT balance_minor FROM accounts WHERE user_id = $1 AND kind = $2', [who.user.id, kind]);
      return rows[0]!.balance_minor / TK;
    },
    async state(id: string): Promise<string> {
      return (await deps.db.query<{ state: string }>('SELECT state FROM transfers WHERE id = $1', [id])).rows[0]!.state;
    },
  };
}

export async function expectCode(promise: Promise<unknown>, code: ErrorCode) {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}
