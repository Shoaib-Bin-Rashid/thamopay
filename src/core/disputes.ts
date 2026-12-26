import { verifyPin, type Actor } from './auth.ts';
import { alert, audit, inTx, lockUsers, type Deps, type Pool, type Tx } from './db.ts';
import { AppError } from './errors.ts';
import { post, type AccountRef } from './ledger.ts';
import { formatTaka } from './money.ts';
import { finish, type Transfer } from './transfers.ts';

export type Dispute = {
  id: string;
  transfer_id: string;
  opened_by: string;
  against: string;
  reason: 'wrong_number' | 'scam';
  details: string;
  frozen_minor: number;
  returned_minor: number;
  decided_by: 'recipient' | 'admin' | null;
  state: 'open' | 'contested' | 'refunded' | 'dismissed';
  reply: string;
  created_at: Date;
  resolved_at: Date | null;
};

/** Small or brand-new accounts and "wrong number" reports do not mark anybody as a scammer. */
const MIN_REPORT_MINOR = 10_000;

/** People whose scam report counts: not dismissed, not settled by giving the money back, and not from a fresh account. */
export async function reporters(tx: Tx | Pool, deps: Deps, userId: string): Promise<{ latest: Date }[]> {
  const { rows } = await tx.query<{ latest: Date }>(
    `SELECT max(d.created_at) AS latest FROM disputes d
       JOIN transfers t ON t.id = d.transfer_id JOIN users o ON o.id = d.opened_by
     WHERE d.against = $1 AND d.reason = 'scam' AND d.state <> 'dismissed' AND d.decided_by IS DISTINCT FROM 'recipient'
       AND t.amount_minor >= $3 AND o.created_at < d.created_at - interval '7 days'
       AND d.created_at > $2::timestamptz - interval '90 days'
     GROUP BY d.opened_by`,
    [userId, deps.now(), MIN_REPORT_MINOR]);
  return rows;
}

const balanceOf = async (tx: Tx, userId: string, kind: 'wallet' | 'box'): Promise<number> =>
  (await tx.query<{ balance_minor: number }>('SELECT balance_minor FROM accounts WHERE user_id = $1 AND kind = $2', [userId, kind])).rows[0]!.balance_minor;

/** Freezes more of the reported person's money, up to the reported amount. */
async function freeze(tx: Tx, deps: Deps, dispute: Dispute & { amount_minor: number }, kind: 'wallet' | 'box'): Promise<void> {
  const amount = Math.min(dispute.amount_minor - dispute.frozen_minor, await balanceOf(tx, dispute.against, kind));
  if (amount <= 0) return;
  await post(tx, deps, dispute.transfer_id, 'dispute_freeze', [
    { from: { user: dispute.against, kind }, to: { user: dispute.against, kind: 'held' }, amount },
  ]);
  await tx.query('UPDATE disputes SET frozen_minor = frozen_minor + $2 WHERE id = $1', [dispute.id, amount]);
}

const OPEN = `SELECT d.*, t.amount_minor FROM disputes d JOIN transfers t ON t.id = d.transfer_id
  WHERE d.against = $1 AND d.state IN ('open', 'contested') AND d.frozen_minor < t.amount_minor ORDER BY d.created_at, d.id`;

/** Called whenever money reaches a wallet, so emptying the account before a report does not help. */
export async function topUpDisputes(tx: Tx, deps: Deps, userId: string): Promise<void> {
  const { rows } = await tx.query<Dispute & { amount_minor: number }>(OPEN, [userId]);
  for (const dispute of rows) await freeze(tx, deps, dispute, 'wallet');
}

/**
 * Freezes only the disputed amount, and only as much of it as the recipient still has.
 * Money they hid in transfers that have not finished, or in their savings, counts too.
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
         count(DISTINCT against) FILTER (WHERE state IN ('open', 'contested') AND against <> $4) AS open,
         count(*) FILTER (WHERE state = 'dismissed' AND created_at > $3::timestamptz - interval '90 days') AS dismissed
       FROM disputes WHERE opened_by = $1`,
      [actorId, transfer.id, now, against],
    );
    const past = history.rows[0]!;
    if (past.duplicate) throw new AppError('already_disputed');
    if (past.open >= deps.policy.maxOpenDisputes || past.dismissed >= deps.policy.maxDismissedDisputes) {
      throw new AppError('dispute_limit');
    }

    const created = await tx.query<Dispute>(
      `INSERT INTO disputes (transfer_id, opened_by, against, reason, details, frozen_minor, state, created_at)
       VALUES ($1, $2, $3, $4, $5, 0, 'open', $6) RETURNING *`,
      [transfer.id, actorId, against, input.reason, input.details, now],
    );
    const id = created.rows[0]!.id;
    const missing = async () => (await tx.query<Dispute & { amount_minor: number }>(`SELECT * FROM (${OPEN}) o WHERE id = $2`, [against, id])).rows[0];
    await topUpDisputes(tx, deps, against);
    const waiting = await tx.query<Transfer>(
      `SELECT * FROM transfers WHERE sender_id = $1 AND state IN ('held', 'awaiting_guardian', 'escrow') ORDER BY created_at DESC, id FOR UPDATE`, [against]);
    for (const other of waiting.rows) {
      if (!(await missing())) break;
      await finish(tx, deps, other, 'cancelled', null); // returns the money, which tops up this report
    }
    const short = await missing();
    if (short) await freeze(tx, deps, short, 'box');

    const dispute = (await tx.query<Dispute>('SELECT * FROM disputes WHERE id = $1', [id])).rows[0]!;
    await alert(tx, deps, against, `Someone reported a payment of ${formatTaka(transfer.amount_minor)} to you. Please answer.`, '/safety');
    await audit(tx, deps, actorId, 'dispute.opened', id, { frozen: dispute.frozen_minor });
    return dispute;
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

async function close(
  tx: Tx, deps: Deps, dispute: Dispute, refund: boolean, by: 'recipient' | 'admin', actorId: string, fromWallet = 0,
): Promise<void> {
  const target = { user: refund ? dispute.opened_by : dispute.against, kind: 'wallet' } satisfies AccountRef;
  await post(tx, deps, dispute.transfer_id, refund ? 'dispute_refund' : 'dispute_release', [
    { from: { user: dispute.against, kind: 'held' }, to: target, amount: dispute.frozen_minor },
    { from: { user: dispute.against, kind: 'wallet' }, to: target, amount: fromWallet },
  ]);
  const state = refund ? 'refunded' : 'dismissed';
  const returned = refund ? dispute.frozen_minor + fromWallet : 0;
  await tx.query('UPDATE disputes SET state = $2, decided_by = $3, returned_minor = $4, resolved_at = $5 WHERE id = $1', [
    dispute.id, state, by, returned, deps.now()]);
  await topUpDisputes(tx, deps, target.user);
  await alert(tx, deps, dispute.opened_by, refund ? `${formatTaka(returned)} came back from your report.` : 'Your report was closed without a refund.', `/activity/${dispute.transfer_id}`);
  if (by === 'admin') await alert(tx, deps, dispute.against, refund ? 'A report against you was decided for the sender.' : 'A report against you was dismissed.', `/activity/${dispute.transfer_id}`);
  await audit(tx, deps, actorId, `dispute.${state}`, dispute.id, { returned });
}

/**
 * The recipient can give the money back, or object and let an admin decide.
 * Giving back closes the report only with the full amount. A partial refund would hide the case from the admin.
 */
export async function answerDispute(
  deps: Deps, actor: Actor, disputeId: string, answer: { giveBack: true; pin: string } | { giveBack: false; reply: string },
): Promise<void> {
  const actorId = actor.user.id;
  if (answer.giveBack) {
    if (actor.user.panic_locked_at) throw new AppError('panic_locked');
    await verifyPin(deps, actorId, answer.pin);
  }
  await withLockedDispute(deps, disputeId, async (tx, dispute) => {
    if (dispute.against !== actorId) throw new AppError('not_found');
    if (dispute.state !== 'open') throw new AppError('too_late');
    if (answer.giveBack) {
      const { rows } = await tx.query<{ amount_minor: number }>('SELECT amount_minor FROM transfers WHERE id = $1', [dispute.transfer_id]);
      const rest = rows[0]!.amount_minor - dispute.frozen_minor;
      if (rest > (await balanceOf(tx, actorId, 'wallet'))) throw new AppError('not_full_refund');
      return close(tx, deps, dispute, true, 'recipient', actorId, rest);
    }
    await tx.query("UPDATE disputes SET state = 'contested', reply = $2 WHERE id = $1", [disputeId, answer.reply]);
    await audit(tx, deps, actorId, 'dispute.contested', disputeId);
  });
}

export async function resolveDispute(deps: Deps, admin: Actor, disputeId: string, refund: boolean): Promise<void> {
  if (admin.user.role !== 'admin') throw new AppError('forbidden');
  if (!admin.deviceTrusted) throw new AppError('trusted_device');
  await withLockedDispute(deps, disputeId, async (tx, dispute) => {
    if (dispute.state !== 'open' && dispute.state !== 'contested') throw new AppError('too_late');
    await close(tx, deps, dispute, refund, 'admin', admin.user.id);
  });
}
