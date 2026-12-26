import { createHash } from 'node:crypto';
import { verifyPin, type Actor } from './auth.ts';
import { audit, inTx, lockUsers, type Deps, type Pool, type Tx, type User } from './db.ts';
import { AppError } from './errors.ts';
import { activeGuardian } from './guardians.ts';
import { post, type AccountRef } from './ledger.ts';
import { assessRisk, type RiskReason, type RiskResult } from './risk.ts';

export type TransferKind = 'send' | 'cash_in' | 'cash_out' | 'payment' | 'bill' | 'issue';
export type TransferState = 'awaiting_guardian' | 'held' | 'completed' | 'cancelled' | 'rejected' | 'expired';
export const BILLERS = ['gas', 'electricity', 'water', 'internet'] as const;
export type Biller = (typeof BILLERS)[number];

export type Transfer = {
  id: string;
  kind: TransferKind;
  sender_id: string;
  recipient_id: string | null;
  biller: Biller | null;
  amount_minor: number;
  fee_minor: number;
  note: string;
  state: TransferState;
  risk_score: number;
  risk_reasons: RiskReason[];
  hold_minutes: number;
  release_at: Date | null;
  expires_at: Date | null;
  request_hash: string;
  created_at: Date;
  settled_at: Date | null;
};

const wallet = (user: string): AccountRef => ({ user, kind: 'wallet' });
const held = (user: string): AccountRef => ({ user, kind: 'held' });
const after = (from: Date, ms: number) => new Date(from.getTime() + ms);

export async function findByPhone(db: Pool, phone: string, role: User['role']): Promise<User> {
  const { rows } = await db.query<User>('SELECT * FROM users WHERE phone = $1', [phone]);
  if (!rows[0]) throw new AppError('no_recipient');
  if (rows[0].role !== role) throw new AppError('wrong_role');
  return rows[0];
}

type Request = {
  kind: TransferKind;
  recipientId: string | null;
  biller: Biller | null;
  amount: number;
  note: string;
  idempotencyKey: string;
};

const fingerprint = (r: Request) =>
  createHash('sha256').update(JSON.stringify([r.kind, r.recipientId, r.biller, r.amount, r.note])).digest('hex');

/** A retry with the same key returns the first result instead of moving money twice. */
async function findReplay(tx: Tx, senderId: string, request: Request): Promise<Transfer | null> {
  const { rows } = await tx.query<Transfer>(
    'SELECT * FROM transfers WHERE sender_id = $1 AND idempotency_key = $2', [senderId, request.idempotencyKey],
  );
  if (rows[0] && rows[0].request_hash !== fingerprint(request)) throw new AppError('idempotency_conflict');
  return rows[0] ?? null;
}

async function spentToday(tx: Tx | Pool, deps: Deps, senderId: string): Promise<number> {
  const { rows } = await tx.query<{ total: number }>(
    `SELECT coalesce(sum(amount_minor), 0)::bigint AS total FROM transfers
     WHERE sender_id = $1 AND created_at > $2 AND state IN ('completed', 'held', 'awaiting_guardian')`,
    [senderId, after(deps.now(), -deps.policy.dayMs)],
  );
  return rows[0]!.total;
}

async function assertCanSpend(tx: Tx, deps: Deps, sender: User, amount: number): Promise<number> {
  if (sender.panic_locked_at) throw new AppError('panic_locked');
  const spent = await spentToday(tx, deps, sender.id);
  const dailyCap = sender.role === 'user' ? deps.policy.maxPerDay : Infinity;
  if (amount > deps.policy.maxPerTransaction || spent + amount > dailyCap) throw new AppError('over_limit');
  return spent;
}

type Outcome = {
  state: TransferState;
  fee?: number;
  risk?: RiskResult;
  releaseAt?: Date;
  expiresAt?: Date;
};

async function insertTransfer(tx: Tx, deps: Deps, senderId: string, request: Request, outcome: Outcome): Promise<Transfer> {
  const now = deps.now();
  const { rows } = await tx.query<Transfer>(
    `INSERT INTO transfers (kind, sender_id, recipient_id, biller, amount_minor, fee_minor, note, state, risk_score,
       risk_reasons, hold_minutes, release_at, expires_at, idempotency_key, request_hash, created_at, settled_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING *`,
    [
      request.kind, senderId, request.recipientId, request.biller, request.amount, outcome.fee ?? 0, request.note,
      outcome.state, outcome.risk?.score ?? 0, JSON.stringify(outcome.risk?.reasons ?? []), outcome.risk?.holdMinutes ?? 0,
      outcome.releaseAt ?? null, outcome.expiresAt ?? null, request.idempotencyKey, fingerprint(request), now,
      outcome.state === 'completed' ? now : null,
    ],
  );
  return rows[0]!;
}

// Send Money ---------------------------------------------------------------

async function sendRisk(
  tx: Tx | Pool, deps: Deps, actor: Actor, recipient: User, amount: number,
): Promise<RiskResult> {
  const now = deps.now();
  const dayAgo = after(now, -deps.policy.dayMs);
  const { rows } = await tx.query<{
    balance: number; to_recipient: number; typical: number | null; paid_before: boolean; new_senders: number; disputers: number;
  }>(
    `SELECT
       (SELECT balance_minor FROM accounts WHERE user_id = $1 AND kind = 'wallet') AS balance,
       (SELECT coalesce(sum(amount_minor), 0)::bigint FROM transfers WHERE kind = 'send' AND sender_id = $1
          AND recipient_id = $2 AND created_at > $3 AND state IN ('completed', 'held', 'awaiting_guardian')) AS to_recipient,
       (SELECT (percentile_cont(0.5) WITHIN GROUP (ORDER BY amount_minor))::bigint FROM (
          SELECT amount_minor FROM transfers WHERE kind = 'send' AND sender_id = $1 AND state = 'completed'
          ORDER BY created_at DESC LIMIT 30) recent HAVING count(*) >= 3) AS typical,
       EXISTS (SELECT 1 FROM transfers t WHERE kind = 'send' AND sender_id = $1 AND recipient_id = $2 AND state = 'completed'
          AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.transfer_id = t.id AND d.state <> 'dismissed')) AS paid_before,
       (SELECT count(*) FROM (SELECT sender_id FROM transfers WHERE kind = 'send' AND recipient_id = $2
          AND state IN ('completed', 'held') GROUP BY sender_id HAVING min(created_at) > $3) fresh) AS new_senders,
       (SELECT count(DISTINCT opened_by) FROM disputes WHERE against = $2 AND state <> 'dismissed'
          AND created_at > $3::timestamptz - interval '90 days') AS disputers`,
    [actor.user.id, recipient.id, dayAgo],
  );
  const facts = rows[0]!;
  return assessRisk({
    amountToRecipientToday: facts.to_recipient + amount,
    balanceBefore: facts.balance,
    amount,
    typicalAmount: facts.typical,
    paidRecipientBefore: facts.paid_before,
    deviceTrusted: actor.deviceTrusted,
    recipientAccountAgeDays: (now.getTime() - recipient.created_at.getTime()) / 86_400_000,
    recipientNewSendersToday: facts.new_senders,
    recipientDisputers: facts.disputers,
  }, deps.policy);
}

/** Shows only the start of each name part: enough to spot a wrong number, not enough to harvest names. */
export function maskName(name: string): string {
  return name.split(/\s+/).map((part) => part.slice(0, 3) + '*'.repeat(Math.max(0, part.length - 3))).join(' ');
}

export type SendPreview = RiskResult & { recipientName: string; needsGuardian: boolean };

export async function previewSend(deps: Deps, actor: Actor, phone: string, amount: number): Promise<SendPreview> {
  const recipient = await findByPhone(deps.db, phone, 'user');
  if (recipient.id === actor.user.id) throw new AppError('self_transfer');
  const risk = await sendRisk(deps.db, deps, actor, recipient, amount);
  const guardian = await activeGuardian(deps.db, deps, actor.user.id);
  const overThreshold = guardian !== null && (await spentToday(deps.db, deps, actor.user.id)) + amount > guardian.threshold_minor;
  const toGuardian = guardian?.guardian_id === recipient.id;
  return {
    ...risk,
    holdMinutes: overThreshold && toGuardian ? deps.policy.longHoldMinutes : risk.holdMinutes,
    recipientName: risk.reasons.some((r) => r.code === 'new_recipient') ? maskName(recipient.name) : recipient.name,
    needsGuardian: overThreshold && !toGuardian,
  };
}

export type SendInput = { phone: string; amount: number; note?: string; pin: string; idempotencyKey: string };

export async function sendMoney(deps: Deps, actor: Actor, input: SendInput): Promise<Transfer> {
  if (actor.user.role !== 'user') throw new AppError('forbidden');
  await verifyPin(deps, actor.user.id, input.pin);
  const recipient = await findByPhone(deps.db, input.phone, 'user');
  const senderId = actor.user.id;
  if (recipient.id === senderId) throw new AppError('self_transfer');
  const request: Request = {
    kind: 'send', recipientId: recipient.id, biller: null, amount: input.amount, note: input.note ?? '', idempotencyKey: input.idempotencyKey,
  };

  return inTx(deps, async (tx) => {
    const users = await lockUsers(tx, [senderId, recipient.id]);
    const replay = await findReplay(tx, senderId, request);
    if (replay) return replay;

    const spent = await assertCanSpend(tx, deps, users.get(senderId)!, input.amount);
    const risk = await sendRisk(tx, deps, actor, recipient, input.amount);
    const guardian = await activeGuardian(tx, deps, senderId);
    const now = deps.now();

    let state: TransferState = risk.holdMinutes > 0 ? 'held' : 'completed';
    if (guardian && spent + input.amount > guardian.threshold_minor) {
      if (guardian.guardian_id === recipient.id) {
        // Nobody may approve money going to themselves, so time replaces the second pair of eyes.
        state = 'held';
        risk.holdMinutes = deps.policy.longHoldMinutes;
        risk.reasons.push({ code: 'to_guardian', points: 0, text: 'This goes to your trusted person, so they cannot approve it.' });
      } else {
        state = 'awaiting_guardian';
      }
    }

    const transfer = await insertTransfer(tx, deps, senderId, request, {
      state,
      risk,
      ...(state === 'held' && { releaseAt: after(now, risk.holdMinutes * 60_000) }),
      ...(state === 'awaiting_guardian' && { expiresAt: after(now, deps.policy.guardianDecisionMs) }),
    });
    await post(tx, deps, transfer.id, state === 'completed' ? 'send' : 'reserve', [{
      from: wallet(senderId), to: state === 'completed' ? wallet(recipient.id) : held(senderId), amount: input.amount,
    }]);
    await audit(tx, deps, senderId, `send.${state}`, transfer.id, { score: risk.score });
    return transfer;
  });
}

/** Loads a transfer with its people locked. All state changes go through here, so they cannot race. */
async function withLockedTransfer<T>(
  deps: Deps, transferId: string, work: (tx: Tx, transfer: Transfer) => Promise<T>,
): Promise<T> {
  return inTx(deps, async (tx) => {
    const found = await tx.query<Transfer>('SELECT * FROM transfers WHERE id = $1', [transferId]);
    if (!found.rows[0]) throw new AppError('not_found');
    await lockUsers(tx, [found.rows[0].sender_id, found.rows[0].recipient_id]);
    const { rows } = await tx.query<Transfer>('SELECT * FROM transfers WHERE id = $1 FOR UPDATE', [transferId]);
    return work(tx, rows[0]!);
  });
}

type FinalState = 'completed' | 'cancelled' | 'rejected' | 'expired';

/** Moves reserved money to the recipient, or back to the sender, and closes the transfer. */
export async function finish(tx: Tx, deps: Deps, transfer: Transfer, state: FinalState, actorId: string | null): Promise<void> {
  const to = state === 'completed' ? transfer.recipient_id! : transfer.sender_id;
  await post(tx, deps, transfer.id, state, [{ from: held(transfer.sender_id), to: wallet(to), amount: transfer.amount_minor }]);
  await tx.query('UPDATE transfers SET state = $2, settled_at = $3 WHERE id = $1', [transfer.id, state, deps.now()]);
  await audit(tx, deps, actorId, `send.${state}`, transfer.id);
}

const isWaiting = (t: Transfer, now: Date) =>
  (t.state === 'held' && t.release_at! > now) || (t.state === 'awaiting_guardian' && t.expires_at! > now);

/** Undo. No PIN: it can only bring your own money back. */
export async function cancelSend(deps: Deps, actorId: string, transferId: string): Promise<void> {
  await withLockedTransfer(deps, transferId, async (tx, transfer) => {
    if (transfer.sender_id !== actorId) throw new AppError('not_found');
    if (!isWaiting(transfer, deps.now())) throw new AppError('too_late');
    await finish(tx, deps, transfer, 'cancelled', actorId);
  });
}

export async function decideAsGuardian(
  deps: Deps, guardianId: string, transferId: string, approve: boolean, pin: string,
): Promise<void> {
  await verifyPin(deps, guardianId, pin);
  await withLockedTransfer(deps, transferId, async (tx, transfer) => {
    const guardian = await activeGuardian(tx, deps, transfer.sender_id);
    if (guardian?.guardian_id !== guardianId) throw new AppError('not_found');
    if (transfer.state !== 'awaiting_guardian' || !isWaiting(transfer, deps.now())) throw new AppError('too_late');
    if (!approve) return finish(tx, deps, transfer, 'rejected', guardianId);
    if (transfer.hold_minutes === 0) return finish(tx, deps, transfer, 'completed', guardianId);
    // Approval answers "should this person send it?". The risk hold still applies on top.
    await tx.query("UPDATE transfers SET state = 'held', release_at = $2 WHERE id = $1", [
      transferId, after(deps.now(), transfer.hold_minutes * 60_000),
    ]);
    await audit(tx, deps, guardianId, 'send.approved', transferId);
  });
}

/** Completes finished holds and returns money for unanswered approvals. Safe to run at any time, in parallel. */
export async function settleDue(deps: Deps, userId: string | null = null): Promise<number> {
  const { rows } = await deps.db.query<{ id: string }>(
    `SELECT id FROM transfers WHERE ($2::uuid IS NULL OR sender_id = $2 OR recipient_id = $2)
       AND ((state = 'held' AND release_at <= $1) OR (state = 'awaiting_guardian' AND expires_at <= $1))
     ORDER BY created_at LIMIT 200`,
    [deps.now(), userId],
  );
  let settled = 0;
  for (const { id } of rows) {
    await withLockedTransfer(deps, id, async (tx, transfer) => {
      const now = deps.now();
      if (transfer.state === 'held' && transfer.release_at! <= now) await finish(tx, deps, transfer, 'completed', null);
      else if (transfer.state === 'awaiting_guardian' && transfer.expires_at! <= now) await finish(tx, deps, transfer, 'expired', null);
      else return;
      settled += 1;
    });
  }
  return settled;
}

// Instant transactions -----------------------------------------------------

type InstantRequest = Request & { fee: number; from: AccountRef; to: AccountRef };

async function payNow(deps: Deps, actor: Actor, pin: string, request: InstantRequest): Promise<Transfer> {
  const senderId = actor.user.id;
  if (request.recipientId === senderId && request.kind !== 'issue') throw new AppError('self_transfer');
  await verifyPin(deps, senderId, pin);
  return inTx(deps, async (tx) => {
    const users = await lockUsers(tx, [senderId, request.recipientId]);
    const replay = await findReplay(tx, senderId, request);
    if (replay) return replay;
    if (request.kind !== 'issue') {
      const spent = await assertCanSpend(tx, deps, users.get(senderId)!, request.amount);
      // These cannot be held or undone, so a new device and the guardian limit block them outright.
      if (!actor.deviceTrusted && spent + request.amount > deps.policy.newDeviceSpendPerDay) throw new AppError('new_device_limit');
      const guardian = await activeGuardian(tx, deps, senderId);
      if (guardian && spent + request.amount > guardian.threshold_minor) throw new AppError('guardian_limit');
    }
    const transfer = await insertTransfer(tx, deps, senderId, request, { state: 'completed', fee: request.fee });
    await post(tx, deps, transfer.id, request.kind, [
      { from: request.from, to: request.to, amount: request.amount },
      { from: request.from, to: { code: 'fees' }, amount: request.fee },
    ]);
    await audit(tx, deps, senderId, request.kind, transfer.id);
    return transfer;
  });
}

type PayInput = { amount: number; pin: string; idempotencyKey: string };

export const cashOutFee = (deps: Pick<Deps, 'policy'>, amount: number) =>
  Math.round((amount * deps.policy.cashOutFeeBasisPoints) / 10_000);

export async function cashIn(deps: Deps, agent: Actor, input: PayInput & { phone: string }): Promise<Transfer> {
  if (agent.user.role !== 'agent') throw new AppError('forbidden');
  const customer = await findByPhone(deps.db, input.phone, 'user');
  return payNow(deps, agent, input.pin, {
    kind: 'cash_in', recipientId: customer.id, biller: null, amount: input.amount, note: '', idempotencyKey: input.idempotencyKey,
    fee: 0, from: wallet(agent.user.id), to: wallet(customer.id),
  });
}

export async function cashOut(deps: Deps, customer: Actor, input: PayInput & { phone: string }): Promise<Transfer> {
  if (customer.user.role !== 'user') throw new AppError('forbidden');
  const agent = await findByPhone(deps.db, input.phone, 'agent');
  return payNow(deps, customer, input.pin, {
    kind: 'cash_out', recipientId: agent.id, biller: null, amount: input.amount, note: '', idempotencyKey: input.idempotencyKey,
    fee: cashOutFee(deps, input.amount), from: wallet(customer.user.id), to: wallet(agent.id),
  });
}

export async function payMerchant(deps: Deps, customer: Actor, input: PayInput & { phone: string; note?: string }): Promise<Transfer> {
  if (customer.user.role !== 'user') throw new AppError('forbidden');
  const merchant = await findByPhone(deps.db, input.phone, 'merchant');
  return payNow(deps, customer, input.pin, {
    kind: 'payment', recipientId: merchant.id, biller: null, amount: input.amount, note: input.note ?? '',
    idempotencyKey: input.idempotencyKey, fee: 0, from: wallet(customer.user.id), to: wallet(merchant.id),
  });
}

export async function payBill(deps: Deps, customer: Actor, input: PayInput & { biller: Biller; reference: string }): Promise<Transfer> {
  if (customer.user.role !== 'user') throw new AppError('forbidden');
  return payNow(deps, customer, input.pin, {
    kind: 'bill', recipientId: null, biller: input.biller, amount: input.amount, note: input.reference,
    idempotencyKey: input.idempotencyKey, fee: 0, from: wallet(customer.user.id), to: { code: input.biller },
  });
}

/** Creates demo money for an agent. The issuance account goes negative by the same amount, so the books stay at zero. */
export async function issueToAgent(deps: Deps, admin: Actor, input: PayInput & { phone: string }): Promise<Transfer> {
  if (admin.user.role !== 'admin') throw new AppError('forbidden');
  const agent = await findByPhone(deps.db, input.phone, 'agent');
  return payNow(deps, admin, input.pin, {
    kind: 'issue', recipientId: agent.id, biller: null, amount: input.amount, note: '', idempotencyKey: input.idempotencyKey,
    fee: 0, from: { code: 'issuance' }, to: wallet(agent.id),
  });
}
