import { afterAll, describe, expect, test } from 'vitest';
import { createDelivery, markShipped } from '../../src/core/delivery.ts';
import { moveToBox, takeFromBox } from '../../src/core/savings.ts';
import { checkLedger } from '../../src/core/ledger.ts';
import { cancelSend, cashOut, payBill, settleDue } from '../../src/core/transfers.ts';
import { answerDispute, openDispute } from '../../src/core/disputes.ts';
import { AppError } from '../../src/core/errors.ts';
import { createWorld, expectCode, HOUR, key, PIN, TK } from './world.ts';

const world = createWorld({ maxPerDay: 10_000_000 * TK });
const { deps } = world;
afterAll(() => deps.db.end());
const CLEAN = { total: 0, driftedAccounts: 0, unbalancedEntries: 0, heldMismatch: 0 };

describe('ledger rules enforced by the database', () => {
  test('rejects an entry that does not sum to zero', async () => {
    const user = await world.established(100);
    const tx = await deps.db.connect();
    try {
      await tx.query('BEGIN');
      const transfer = await tx.query<{ id: string }>('SELECT id FROM transfers WHERE recipient_id = $1', [user.user.id]);
      const entry = await tx.query<{ id: number }>(
        "INSERT INTO journal_entries (transfer_id, reason, created_at) VALUES ($1, 'forged', now()) RETURNING id", [transfer.rows[0]!.id]);
      await tx.query(
        "INSERT INTO postings (entry_id, account_id, amount_minor) SELECT $1, id, 5000 FROM accounts WHERE user_id = $2 AND kind = 'wallet'",
        [entry.rows[0]!.id, user.user.id]);
      await expect(tx.query('COMMIT')).rejects.toThrow(/not balanced/);
    } finally {
      tx.release();
    }
    expect(await world.balance(user)).toBe(100);
  });

  test('history cannot be edited or deleted', async () => {
    for (const table of ['postings', 'journal_entries', 'audit_log']) {
      await expect(deps.db.query(`DELETE FROM ${table}`)).rejects.toThrow(/append-only/);
      await expect(deps.db.query(`UPDATE ${table} SET id = DEFAULT`)).rejects.toThrow(/append-only/);
    }
  });
});

describe('concurrency on real PostgreSQL', () => {
  test('ten parallel sends cannot spend the same balance twice', async () => {
    const [from, to] = [await world.established(1_000), await world.established()];
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => world.send(from, to, 300)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    for (const r of results) if (r.status === 'rejected') expect((r.reason as AppError).code).toBe('insufficient_funds');
    expect(await world.balance(from)).toBe(100);
  });

  test('a retried request moves money once, even in parallel', async () => {
    const [from, to] = [await world.established(1_000), await world.established()];
    const same = key();
    const results = await Promise.all(Array.from({ length: 8 }, () => world.send(from, to, 200, same)));
    expect(new Set(results.map((t) => t.id)).size).toBe(1);
    expect(await world.balance(from)).toBe(800);
    await expectCode(world.send(from, to, 201, same), 'idempotency_conflict');
  });

  test('opposite transfers do not deadlock', async () => {
    const [a, b] = [await world.established(5_000), await world.established(5_000)];
    await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? world.send(a, b, 10) : world.send(b, a, 10))));
    expect((await world.balance(a)) + (await world.balance(b))).toBe(10_000);
  });

  test('cancel and settle racing on one transfer pay exactly one side', async () => {
    const [from, to] = [await world.established(20_000), await world.established()];
    const transfer = await world.send(from, to, 15_000);
    expect(transfer.state).toBe('held');
    await Promise.allSettled([
      cancelSend(deps, from.user.id, transfer.id), cancelSend(deps, from.user.id, transfer.id),
      settleDue({ ...deps, now: () => new Date(deps.now().getTime() + HOUR) }),
    ]);
    expect((await world.balance(from)) + (await world.balance(to))).toBe(20_000);
    expect(await world.balance(from, 'held')).toBe(0);
  });
});

test('500 random operations keep the books balanced', async () => {
  let seed = 20270110;
  const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
  const people = await Promise.all(Array.from({ length: 6 }, () => world.established(50_000)));
  const [agent, shop] = [await world.person('agent'), await world.person('merchant')];
  const sent: { id: string; from: number }[] = [];
  let done = 0;
  for (let batch = 0; batch < 50; batch += 1) {
    await Promise.all(Array.from({ length: 10 }, async () => {
      const [action, i, j, amount] = [random(10), random(6), random(6), 1 + random(1_500)];
      const pick = sent[random(Math.max(1, sent.length))];
      try {
        if (action <= 2) sent.push({ id: (await world.send(people[i]!, people[j]!, amount)).id, from: i });
        else if (action === 3) await cashOut(deps, people[i]!, { phone: agent.user.phone, amount: amount * TK, pin: PIN, idempotencyKey: key() });
        else if (action === 4) await payBill(deps, people[i]!, { biller: 'gas', reference: 'R1', amount: amount * TK, pin: PIN, idempotencyKey: key() });
        else if (action === 7) await moveToBox(deps, people[i]!, { amount: amount * TK, idempotencyKey: key() });
        else if (action === 8) sent.push({ id: (await takeFromBox(deps, people[i]!, { amount: amount * TK, pin: PIN, idempotencyKey: key() })).id, from: i });
        else if (action === 9) {
          const { id } = await createDelivery(deps, people[i]!, { phone: shop.user.phone, amount: amount * TK, note: 'Order', pin: PIN, idempotencyKey: key() });
          sent.push({ id, from: i });
          if (amount % 2) await markShipped(deps, shop.user.id, id, 'T1');
        } else if (action === 5 && pick) await cancelSend(deps, people[pick.from]!.user.id, pick.id);
        else if (pick) {
          const dispute = await openDispute(deps, people[pick.from]!.user.id, { transferId: pick.id, reason: 'scam', details: '' });
          const accused = people.find((who) => who.user.id === dispute.against)!;
          await answerDispute(deps, accused, dispute.id, { giveBack: true, pin: PIN });
        }
        done += 1;
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
      }
    }));
    world.advance(5 * 60_000);
    await settleDue(deps);
  }
  expect(done).toBeGreaterThan(150);
  expect(await checkLedger(deps)).toEqual(CLEAN);
});
