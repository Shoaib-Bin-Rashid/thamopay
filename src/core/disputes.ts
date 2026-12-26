import type { Actor } from './auth.ts';
import { audit, inTx, lockUsers, type Deps, type Tx } from './db.ts';
import { AppError } from './errors.ts';
import { post } from './ledger.ts';
import type { Transfer } from './transfers.ts';

export type Dispute = {
  id: string;
  transfer_id: string;
  opened_by: string;
  against: string;
  reason: 'wrong_number' | 'scam';
  details: string;
  frozen_minor: number;
  state: 'open' | 'contested' | 'refunded' | 'dismissed';
  reply: string;
  created_at: Date;
  resolved_at: Date | null;
};

/**
 * Freezes only the disputed amount, and only as much of it as the recipient still has.
 * The rest of their wallet keeps working, so a false report cannot shut somebody down.
 */
export async function openDispute(
  deps: Deps, actorId: string, input: { transferId: string; reason: Dispute['reason']; details: string },
): Promise<Dispute> {
  return inTx(deps, async (tx) => {
    const { rows } = await tx.query<Transfer>('SELECT * FROM transfers WHERE id = $1 AND sender_id = $2', [input.transferId, actorId]);
    const transfer = rows[0];
    if (!transfer) throw new AppError('not_found');
    const now = deps.now();
    const deadline = new Date(now.getTime() - deps.policy.disputeWindowMs);
    if (transfer.kind !== 'send' || transfer.state !== 'completed' || transfer.settled_at! < deadline) {
      throw new AppError('not_disputable');
    }
    const against = transfer.recipient_id!;
    await lockUsers(tx, [actorId, against]);

    const history = await tx.query<{ duplicate: boolean; open: number; dismissed: number }>(
      `SELECT coalesce(bool_or(transfer_id = $2), false) AS duplicate,
         count(*) FILTER (WHERE state IN ('open', 'contested')) AS open,
         count(*) FILTER (WHERE state = 'dismissed' AND created_at > $3::timestamptz - interval '90 days') AS dismissed
       FROM disputes WHERE opened_by = $1`,
      [actorId, transfer.id, now],
    );
    const past = history.rows[0]!;
    if (past.duplicate) throw new AppError('already_disputed');
    if (past.open >= deps.policy.maxOpenDisputes || past.dismissed >= deps.policy.maxDismissedDisputes) {
      throw new AppError('dispute_limit');
    }

    const balance = await tx.query<{ balance_minor: number }>(
      "SELECT balance_minor FROM accounts WHERE user_id = $1 AND kind = 'wallet'", [against],
    );
    const frozen = Math.min(transfer.amount_minor, balance.rows[0]!.balance_minor);
    await post(tx, deps, transfer.id, 'dispute_freeze', [
      { from: { user: against, kind: 'wallet' }, to: { user: against, kind: 'held' }, amount: frozen },
    ]);
    const created = await tx.query<Dispute>(
      `INSERT INTO disputes (transfer_id, opened_by, against, reason, details, frozen_minor, state, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'open', $7) RETURNING *`,
      [transfer.id, actorId, against, input.reason, input.details, frozen, now],
    );
    await audit(tx, deps, actorId, 'dispute.opened', created.rows[0]!.id, { frozen });
    return created.rows[0]!;
  });
}

async function withLockedDispute(deps: Deps, disputeId: string, work: (tx: Tx, dispute: Dispute) => Promise<void>): Promise<void> {
  await inTx(deps, async (tx) => {
    const found = await tx.query<Dispute>('SELECT * FROM disputes WHERE id = $1', [disputeId]);
    if (!found.rows[0]) throw new AppError('not_found');
    await lockUsers(tx, [found.rows[0].opened_by, found.rows[0].against]);
    const { rows } = await tx.query<Dispute>('SELECT * FROM disputes WHERE id = $1 FOR UPDATE', [disputeId]);
    await work(tx, rows[0]!);
  });
}

async function close(tx: Tx, deps: Deps, dispute: Dispute, refund: boolean, actorId: string): Promise<void> {
  await post(tx, deps, dispute.transfer_id, refund ? 'dispute_refund' : 'dispute_release', [{
    from: { user: dispute.against, kind: 'held' },
    to: { user: refund ? dispute.opened_by : dispute.against, kind: 'wallet' },
    amount: dispute.frozen_minor,
  }]);
  const state = refund ? 'refunded' : 'dismissed';
  await tx.query('UPDATE disputes SET state = $2, resolved_at = $3 WHERE id = $1', [dispute.id, state, deps.now()]);
  await audit(tx, deps, actorId, `dispute.${state}`, dispute.id);
}

/** The recipient can give the money back at once, or object and let an admin decide. */
export async function answerDispute(deps: Deps, actorId: string, disputeId: string, giveBack: boolean, reply: string): Promise<void> {
  await withLockedDispute(deps, disputeId, async (tx, dispute) => {
    if (dispute.against !== actorId) throw new AppError('not_found');
    if (dispute.state !== 'open') throw new AppError('too_late');
    if (giveBack) return close(tx, deps, dispute, true, actorId);
    await tx.query("UPDATE disputes SET state = 'contested', reply = $2 WHERE id = $1", [disputeId, reply]);
    await audit(tx, deps, actorId, 'dispute.contested', disputeId);
  });
}

export async function resolveDispute(deps: Deps, admin: Actor, disputeId: string, refund: boolean): Promise<void> {
  if (admin.user.role !== 'admin') throw new AppError('forbidden');
  await withLockedDispute(deps, disputeId, async (tx, dispute) => {
    if (dispute.state !== 'open' && dispute.state !== 'contested') throw new AppError('too_late');
    await close(tx, deps, dispute, refund, admin.user.id);
  });
}
