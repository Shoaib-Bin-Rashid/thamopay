import { verifyPin, type Actor } from './auth.ts';
import { alert, audit, inTx, lockUsers, type Deps } from './db.ts';
import { AppError } from './errors.ts';
import { activeGuardian } from './guardians.ts';
import { finish, type Transfer } from './transfers.ts';

/** One tap, no PIN: blocks all outgoing money and pulls back everything that has not settled yet. */
export async function panicLock(deps: Deps, userId: string): Promise<number> {
  return inTx(deps, async (tx) => {
    // The sender's lock is enough: cancelling only moves money between the sender's own accounts,
    // and settling the same transfer needs this lock too.
    await lockUsers(tx, [userId]);
    await tx.query(
      'UPDATE users SET panic_locked_at = coalesce(panic_locked_at, $2), unlock_requested_at = NULL WHERE id = $1',
      [userId, deps.now()],
    );
    const { rows } = await tx.query<Transfer>(
      `SELECT * FROM transfers WHERE sender_id = $1 AND ((state = 'held' AND release_at > $2)
         OR state IN ('awaiting_guardian', 'escrow')) ORDER BY id FOR UPDATE`,
      [userId, deps.now()],
    );
    for (const transfer of rows) await finish(tx, deps, transfer, 'cancelled', userId);
    await audit(tx, deps, userId, 'panic.locked', '', { returned: rows.length });
    return rows.length;
  });
}

/** Unlocking needs the PIN and a wait, because a thief may know the PIN. A trusted person can skip the wait. */
export async function requestUnlock(deps: Deps, userId: string, pin: string): Promise<void> {
  await verifyPin(deps, userId, pin);
  await inTx(deps, async (tx) => {
    const user = (await lockUsers(tx, [userId])).get(userId)!;
    if (!user.panic_locked_at) throw new AppError('not_locked');
    await tx.query('UPDATE users SET unlock_requested_at = coalesce(unlock_requested_at, $2) WHERE id = $1', [userId, deps.now()]);
    await alert(tx, deps, userId, 'Someone with your PIN asked to unlock your account. If it was not you, lock it again.', '/safety');
    await audit(tx, deps, userId, 'panic.unlock_requested');
  });
}

export async function finishUnlock(deps: Deps, userId: string): Promise<boolean> {
  const readyBefore = new Date(deps.now().getTime() - deps.policy.panicUnlockMs);
  return inTx(deps, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE users SET panic_locked_at = NULL, unlock_requested_at = NULL
       WHERE id = $1 AND panic_locked_at IS NOT NULL AND unlock_requested_at <= $2`, [userId, readyBefore],
    );
    if (rowCount) await audit(tx, deps, userId, 'panic.unlocked');
    return Boolean(rowCount);
  });
}

/** Only somebody who was trusted well before the lock counts, or a thief could invite a friend and unlock at once. */
export async function unlockAsGuardian(deps: Deps, actor: Actor, wardId: string, pin: string): Promise<void> {
  const guardianId = actor.user.id;
  if (!actor.deviceTrusted) throw new AppError('trusted_device');
  if (actor.user.panic_locked_at) throw new AppError('panic_locked');
  await verifyPin(deps, guardianId, pin);
  await inTx(deps, async (tx) => {
    const ward = (await lockUsers(tx, [wardId, guardianId])).get(wardId)!;
    const guardian = await activeGuardian(tx, deps, wardId);
    if (guardian?.guardian_id !== guardianId) throw new AppError('not_found');
    if (!ward.panic_locked_at || !ward.unlock_requested_at) throw new AppError('not_locked');
    if (guardian.accepted_at!.getTime() > ward.panic_locked_at.getTime() - deps.policy.dayMs) throw new AppError('guardian_too_new');
    await tx.query('UPDATE users SET panic_locked_at = NULL, unlock_requested_at = NULL WHERE id = $1', [wardId]);
    await audit(tx, deps, guardianId, 'panic.unlocked_by_guardian', wardId);
  });
}
