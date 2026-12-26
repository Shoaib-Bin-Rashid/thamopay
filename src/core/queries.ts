import type { Deps, User } from './db.ts';
import type { Dispute } from './disputes.ts';
import type { Guardian } from './guardians.ts';
import { maskName, type Transfer } from './transfers.ts';

export type Overview = { available: number; saved: number; reserved: number; frozen: number; incoming: number };

export async function getOverview(deps: Deps, userId: string): Promise<Overview> {
  const { rows } = await deps.db.query<Overview>(
    `SELECT
       (SELECT balance_minor FROM accounts WHERE user_id = $1 AND kind = 'wallet') AS available,
       (SELECT balance_minor FROM accounts WHERE user_id = $1 AND kind = 'box') AS saved,
       (SELECT coalesce(sum(amount_minor), 0)::bigint FROM transfers WHERE sender_id = $1 AND state IN ('held', 'awaiting_guardian', 'escrow', 'shipped', 'problem')) AS reserved,
       (SELECT coalesce(sum(frozen_minor), 0)::bigint FROM disputes WHERE against = $1 AND state IN ('open', 'contested')) AS frozen,
       (SELECT coalesce(sum(amount_minor), 0)::bigint FROM transfers WHERE recipient_id = $1 AND sender_id <> $1 AND state IN ('held', 'escrow', 'shipped', 'problem')) AS incoming`,
    [userId],
  );
  return rows[0]!;
}

export type TransferView = Transfer & {
  sender_name: string; sender_phone: string; recipient_name: string | null; recipient_phone: string | null;
  dispute_id: string | null; dispute_state: Dispute['state'] | null;
};

const VIEW = `SELECT t.*, s.name AS sender_name, s.phone AS sender_phone, r.name AS recipient_name, r.phone AS recipient_phone,
    d.id AS dispute_id, d.state AS dispute_state
  FROM transfers t JOIN users s ON s.id = t.sender_id LEFT JOIN users r ON r.id = t.recipient_id
  LEFT JOIN disputes d ON d.transfer_id = t.id`;

/** A recipient only learns about a transfer once it is on its way: never about approvals still being decided. */
const VISIBLE = `(t.sender_id = $1 OR (t.recipient_id = $1 AND (t.kind = 'delivery' OR t.state IN ('held', 'completed') OR (t.state = 'cancelled' AND t.release_at IS NOT NULL))))`;

/**
 * Risk details belong to the sender: showing them to the recipient would teach scammers the rules.
 * The note reaches them only with the money, so nobody can use cancelled transfers as free messages.
 * The recipient's full name appears only once money arrived, so send-and-cancel cannot be used to look up names.
 */
const redact = (userId: string) => (t: TransferView): TransferView => {
  if (t.sender_id !== userId) {
    return { ...t, risk_score: 0, risk_reasons: [], note: t.kind === 'send' && t.state !== 'completed' ? '' : t.note };
  }
  const hideName = t.kind === 'send' && t.state !== 'completed' && t.recipient_name;
  return hideName ? { ...t, recipient_name: maskName(hideName) } : t;
};

export async function listTransfers(deps: Deps, userId: string, limit: number, offset = 0): Promise<TransferView[]> {
  const { rows } = await deps.db.query<TransferView>(
    `${VIEW} WHERE ${VISIBLE} ORDER BY t.created_at DESC, t.id LIMIT $2 OFFSET $3`, [userId, limit, offset]);
  return rows.map(redact(userId));
}

export async function getTransfer(deps: Deps, userId: string, transferId: string): Promise<TransferView | null> {
  const { rows } = await deps.db.query<TransferView>(`${VIEW} WHERE ${VISIBLE} AND t.id = $2`, [userId, transferId]);
  return rows.map(redact(userId))[0] ?? null;
}

/** Transfers waiting for this person's decision as a trusted person. */
export async function listApprovals(deps: Deps, guardianId: string): Promise<TransferView[]> {
  const { rows } = await deps.db.query<TransferView>(
    `${VIEW} JOIN guardians g ON g.ward_id = t.sender_id AND g.guardian_id = $1 AND g.state = 'active' AND (g.remove_at IS NULL OR g.remove_at > $2)
     WHERE t.state = 'awaiting_guardian' AND t.expires_at > $2 ORDER BY t.created_at`, [guardianId, deps.now()]);
  // This reason would let the trusted person work out the balance.
  return rows.map((t) => ({ ...t, risk_reasons: t.risk_reasons.filter((r) => r.code !== 'drains_wallet') }));
}

export type GuardianView = Guardian & { name: string; phone: string; unlock_requested_at: Date | null };

export async function getGuardianLinks(deps: Deps, userId: string): Promise<{ mine: GuardianView | null; wards: GuardianView[] }> {
  const { rows } = await deps.db.query<GuardianView>(
    `SELECT g.*, u.name, u.phone, u.unlock_requested_at FROM guardians g
       JOIN users u ON u.id = CASE WHEN g.ward_id = $1 THEN g.guardian_id ELSE g.ward_id END
     WHERE (g.ward_id = $1 OR g.guardian_id = $1) AND (g.remove_at IS NULL OR g.remove_at > $2) ORDER BY g.created_at`,
    [userId, deps.now()]);
  const mine = rows.find((g) => g.ward_id === userId) ?? null;
  if (mine?.state === 'invited') mine.name = maskName(mine.name);
  return { mine, wards: rows.filter((g) => g.guardian_id === userId) };
}

export type DisputeView = Dispute & { amount_minor: number; opener_name: string; against_name: string };

const DISPUTE_VIEW = `SELECT d.*, t.amount_minor, o.name AS opener_name, a.name AS against_name FROM disputes d
  JOIN transfers t ON t.id = d.transfer_id JOIN users o ON o.id = d.opened_by JOIN users a ON a.id = d.against`;

export async function listDisputesAgainst(deps: Deps, userId: string): Promise<DisputeView[]> {
  const { rows } = await deps.db.query<DisputeView>(
    `${DISPUTE_VIEW} WHERE d.against = $1 AND d.state IN ('open', 'contested') ORDER BY d.created_at`, [userId]);
  return rows;
}

export async function getDisputeFor(deps: Deps, userId: string, transferId: string): Promise<DisputeView | null> {
  const { rows } = await deps.db.query<DisputeView>(
    `${DISPUTE_VIEW} WHERE d.transfer_id = $2 AND (d.opened_by = $1 OR d.against = $1)`, [userId, transferId]);
  return rows[0] ?? null;
}

export type Alert = { id: number; message: string; link: string; created_at: Date; read_at: Date | null };

export async function listAlerts(deps: Deps, userId: string): Promise<Alert[]> {
  const { rows } = await deps.db.query<Alert>('SELECT * FROM alerts WHERE user_id = $1 ORDER BY id DESC LIMIT 50', [userId]);
  return rows;
}

export async function countUnread(deps: Deps, userId: string): Promise<number> {
  return (await deps.db.query<{ count: number }>('SELECT count(*) FROM alerts WHERE user_id = $1 AND read_at IS NULL', [userId])).rows[0]!.count;
}

export async function markAlertsRead(deps: Deps, userId: string): Promise<void> {
  await deps.db.query('UPDATE alerts SET read_at = $2 WHERE user_id = $1 AND read_at IS NULL', [userId, deps.now()]);
}

export type AdminData = {
  disputes: DisputeView[];
  problems: TransferView[];
  events: { id: number; action: string; name: string | null; created_at: Date }[];
  totals: { users: number; issued: number; held: number; fees: number };
};

export async function getAdminData(deps: Deps, admin: User): Promise<AdminData> {
  if (admin.role !== 'admin') throw new Error('admin only');
  const [disputes, problems, events, totals] = await Promise.all([
    deps.db.query<DisputeView>(`${DISPUTE_VIEW} WHERE d.state IN ('open', 'contested') ORDER BY d.created_at LIMIT 50`),
    deps.db.query<TransferView>(`${VIEW} WHERE t.state = 'problem' ORDER BY t.created_at LIMIT 50`),
    deps.db.query<AdminData['events'][number]>(
      `SELECT l.id, l.action, u.name, l.created_at FROM audit_log l LEFT JOIN users u ON u.id = l.actor_id ORDER BY l.id DESC LIMIT 12`),
    deps.db.query<AdminData['totals']>(`SELECT (SELECT count(*) FROM users) AS users,
      (SELECT -balance_minor FROM accounts WHERE code = 'issuance') AS issued,
      (SELECT coalesce(sum(balance_minor), 0)::bigint FROM accounts WHERE kind = 'held') AS held,
      (SELECT balance_minor FROM accounts WHERE code = 'fees') AS fees`),
  ]);
  return { disputes: disputes.rows, problems: problems.rows, events: events.rows, totals: totals.rows[0]! };
}

/** Money in and out since the first day of this month in Dhaka. Moves to and from savings are not spending. */
export async function getMonth(deps: Deps, userId: string): Promise<{ received: number; spent: number }> {
  const { rows } = await deps.db.query<{ received: number; spent: number }>(
    `SELECT coalesce(sum(amount_minor) FILTER (WHERE recipient_id = $1), 0)::bigint AS received,
       coalesce(sum(amount_minor + fee_minor) FILTER (WHERE sender_id = $1 AND kind <> 'issue'), 0)::bigint AS spent
     FROM transfers WHERE (sender_id = $1 OR recipient_id = $1) AND state = 'completed' AND kind NOT IN ('box_in', 'box_out')
       AND settled_at >= date_trunc('month', $2::timestamptz, 'Asia/Dhaka')`, [userId, deps.now()]);
  return rows[0]!;
}
