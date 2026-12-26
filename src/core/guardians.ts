import { verifyPin, type Actor } from './auth.ts';
import { alert, audit, inTx, lockUsers, type Deps, type Pool, type Tx, type User } from './db.ts';
import { AppError } from './errors.ts';

export type Guardian = {
  ward_id: string;
  guardian_id: string;
  threshold_minor: number;
  state: 'invited' | 'active';
  accepted_at: Date | null;
  remove_at: Date | null;
};

/** The guardian link as of now. A removal only counts after its waiting time has passed. */
export async function currentGuardian(tx: Tx | Pool, deps: Deps, wardId: string): Promise<Guardian | null> {
  const { rows } = await tx.query<Guardian>(
    'SELECT * FROM guardians WHERE ward_id = $1 AND (remove_at IS NULL OR remove_at > $2)', [wardId, deps.now()],
  );
  return rows[0] ?? null;
}

export async function activeGuardian(tx: Tx | Pool, deps: Deps, wardId: string): Promise<Guardian | null> {
  const guardian = await currentGuardian(tx, deps, wardId);
  return guardian?.state === 'active' ? guardian : null;
}

export async function inviteGuardian(
  deps: Deps, ward: Actor, input: { phone: string; threshold: number; pin: string },
): Promise<void> {
  const wardId = ward.user.id;
  if (!ward.deviceTrusted) throw new AppError('trusted_device');
  await verifyPin(deps, wardId, input.pin);
  const { rows } = await deps.db.query<User>("SELECT * FROM users WHERE phone = $1 AND role = 'user'", [input.phone]);
  const guardian = rows[0];
  if (!guardian) throw new AppError('no_recipient');
  if (guardian.id === wardId) throw new AppError('forbidden');
  await inTx(deps, async (tx) => {
    const users = await lockUsers(tx, [wardId, guardian.id]);
    if (users.get(wardId)!.role !== 'user') throw new AppError('forbidden');
    if (users.get(wardId)!.panic_locked_at) throw new AppError('locked_guardian');
    if (await currentGuardian(tx, deps, wardId)) throw new AppError('guardian_exists');
    await tx.query('DELETE FROM guardians WHERE ward_id = $1', [wardId]);
    await tx.query(
      "INSERT INTO guardians (ward_id, guardian_id, threshold_minor, state, created_at) VALUES ($1, $2, $3, 'invited', $4)",
      [wardId, guardian.id, input.threshold, deps.now()],
    );
    await alert(tx, deps, guardian.id, `${ward.user.name} asked you to be their trusted person.`, '/safety');
    await audit(tx, deps, wardId, 'guardian.invited', guardian.id);
  });
}

export async function acceptGuardian(deps: Deps, guardianId: string, wardId: string): Promise<void> {
  await inTx(deps, async (tx) => {
    const users = await lockUsers(tx, [wardId, guardianId]);
    if (users.get(wardId)!.panic_locked_at) throw new AppError('locked_guardian');
    const { rowCount } = await tx.query(
      "UPDATE guardians SET state = 'active', accepted_at = $3 WHERE ward_id = $1 AND guardian_id = $2 AND state = 'invited'",
      [wardId, guardianId, deps.now()],
    );
    if (!rowCount) throw new AppError('not_found');
    await audit(tx, deps, guardianId, 'guardian.accepted', wardId);
  });
}

/**
 * The ward has to wait before an active guardian is gone. Otherwise a scammer on the phone
 * would simply say "remove your trusted person first". The guardian can step down at once.
 */
export async function removeGuardian(deps: Deps, actor: Actor, wardId: string): Promise<void> {
  const actorId = actor.user.id;
  if (actorId === wardId && !actor.deviceTrusted) throw new AppError('trusted_device');
  await inTx(deps, async (tx) => {
    const ward = (await lockUsers(tx, [wardId, actorId])).get(wardId)!;
    if (actorId === wardId && ward.panic_locked_at) throw new AppError('locked_guardian');
    const guardian = await currentGuardian(tx, deps, wardId);
    if (!guardian || (actorId !== wardId && actorId !== guardian.guardian_id)) throw new AppError('not_found');
    if (actorId === guardian.guardian_id || guardian.state === 'invited') {
      await tx.query('DELETE FROM guardians WHERE ward_id = $1', [wardId]);
    } else if (!guardian.remove_at) {
      await tx.query('UPDATE guardians SET remove_at = $2 WHERE ward_id = $1', [
        wardId, new Date(deps.now().getTime() + deps.policy.guardianRemovalMs),
      ]);
    }
    await audit(tx, deps, actorId, 'guardian.removal', wardId);
  });
}
