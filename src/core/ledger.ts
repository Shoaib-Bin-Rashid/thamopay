import { type Deps, type Tx } from './db.ts';

export type AccountRef =
  | { user: string; kind: 'wallet' | 'held' | 'box' }
  | { code: 'issuance' | 'fees' | 'gas' | 'electricity' | 'water' | 'internet' };

export type Move = { from: AccountRef; to: AccountRef; amount: number };

async function accountId(tx: Tx, ref: AccountRef): Promise<string> {
  const { rows } = 'code' in ref
    ? await tx.query<{ id: string }>('SELECT id FROM accounts WHERE code = $1', [ref.code])
    : await tx.query<{ id: string }>('SELECT id FROM accounts WHERE user_id = $1 AND kind = $2', [ref.user, ref.kind]);
  if (!rows[0]) throw new Error(`missing ledger account: ${JSON.stringify(ref)}`);
  return rows[0].id;
}

/** Writes one balanced journal entry. The database updates balances and rejects overdrafts. */
export async function post(tx: Tx, deps: Deps, transferId: string, reason: string, moves: Move[]): Promise<void> {
  const real = moves.filter((move) => move.amount !== 0);
  if (real.some((move) => !Number.isSafeInteger(move.amount) || move.amount < 0)) throw new Error('invalid move amount');
  if (real.length === 0) return;
  const { rows } = await tx.query<{ id: number }>(
    'INSERT INTO journal_entries (transfer_id, reason, created_at) VALUES ($1, $2, $3) RETURNING id',
    [transferId, reason, deps.now()],
  );
  for (const move of real) {
    await tx.query('INSERT INTO postings (entry_id, account_id, amount_minor) VALUES ($1, $2, $3), ($1, $4, $5)', [
      rows[0]!.id, await accountId(tx, move.from), -move.amount, await accountId(tx, move.to), move.amount,
    ]);
  }
}

export type LedgerHealth = { total: number; driftedAccounts: number; unbalancedEntries: number; heldMismatch: number };

/** Independent recount of the books. Every number must be zero. */
export async function checkLedger(deps: Deps): Promise<LedgerHealth> {
  const { rows } = await deps.db.query<LedgerHealth>(`
    SELECT
      (SELECT coalesce(sum(balance_minor), 0)::bigint FROM accounts) AS total,
      (SELECT count(*) FROM accounts a
        WHERE a.balance_minor <> (SELECT coalesce(sum(p.amount_minor), 0) FROM postings p WHERE p.account_id = a.id)
      ) AS "driftedAccounts",
      (SELECT count(*) FROM (SELECT 1 FROM postings GROUP BY entry_id HAVING sum(amount_minor) <> 0) bad) AS "unbalancedEntries",
      (SELECT (SELECT coalesce(sum(balance_minor), 0) FROM accounts WHERE kind = 'held')
            - (SELECT coalesce(sum(amount_minor), 0) FROM transfers WHERE state IN ('held', 'awaiting_guardian', 'escrow', 'shipped', 'problem'))
            - (SELECT coalesce(sum(frozen_minor), 0) FROM disputes WHERE state IN ('open', 'contested')))::bigint AS "heldMismatch"
  `);
  return rows[0]!;
}
