import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import pg from 'pg';
import { alert, audit, inTx, lockUsers, type Deps, type Tx, type User } from './db.ts';
import { AppError } from './errors.ts';
import { hasPasskey, verifyPasskey, type Site } from './passkeys.ts';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

/**
 * A 5-digit PIN has only 100,000 values, so a slow hash alone cannot protect a leaked table.
 * The HMAC pepper lives outside the database, which makes a leaked table useless on its own.
 */
function derive(deps: Deps, pin: string, salt: string): Promise<Buffer> {
  const peppered = createHmac('sha256', deps.pepper).update(pin).digest();
  return new Promise((resolve, reject) => {
    scrypt(peppered, salt, 32, { N: 16384, r: 8, p: 1 }, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

async function hashPin(deps: Deps, pin: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(deps, pin, salt)).toString('hex')}`;
}

async function matches(deps: Deps, pin: string, stored: string): Promise<boolean> {
  const [salt = '', hash = ''] = stored.split(':');
  const expected = Buffer.from(hash, 'hex');
  const actual = await derive(deps, pin, salt);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function isWeakPin(pin: string): boolean {
  if (!/^\d{5}$/.test(pin) || new Set(pin).size < 3) return true;
  const steps = new Set([...pin].slice(1).map((digit, i) => Number(digit) - Number(pin[i])));
  return steps.size === 1 && [1, -1].includes([...steps][0]!);
}

type Scope = 'device' | 'signin';
const COLUMNS = {
  device: { failed: 'failed_pins', until: 'pin_locked_until' },
  signin: { failed: 'failed_signins', until: 'signin_locked_until' },
} as const;

/**
 * The slow hash runs without a lock or a connection, so many tries cannot stall the database.
 * Results are then counted one at a time. Once five wrong ones are counted, every later result
 * is refused, right or wrong, so sending guesses in parallel gives no extra tries.
 */
export async function verifyPin(deps: Deps, userId: string, pin: string, scope: Scope = 'device'): Promise<void> {
  const { failed, until } = COLUMNS[scope];
  const isLocked = (user: User) => user[until] !== null && user[until] > deps.now();
  const { rows } = await deps.db.query<User>('SELECT * FROM users WHERE id = $1', [userId]);
  const before = rows[0];
  if (!before) throw new AppError('not_found');
  if (isLocked(before)) throw new AppError('pin_locked');
  const right = await matches(deps, pin, before.pin_hash);

  const failure = await inTx(deps, async (tx) => {
    const user = (await lockUsers(tx, [userId])).get(userId)!;
    if (isLocked(user)) return 'pin_locked';
    if (user.pin_hash !== before.pin_hash) return 'bad_pin';
    if (right) {
      if (user[failed] > 0 || user[until]) await tx.query(`UPDATE users SET ${failed} = 0, ${until} = NULL WHERE id = $1`, [userId]);
      if (scope === 'signin' && user.signin_locks > 0) await tx.query('UPDATE users SET signin_locks = 0 WHERE id = $1', [userId]);
      return null;
    }
    const last = user[failed] + 1 >= deps.policy.pinAttempts;
    // Each sign-in lock lasts twice as long as the one before, up to a day.
    const lockMs = scope === 'signin' ? Math.min(deps.policy.pinLockMs * 2 ** user.signin_locks, deps.policy.dayMs) : deps.policy.pinLockMs;
    await tx.query(`UPDATE users SET ${failed} = $2, ${until} = $3, signin_locks = signin_locks + $4 WHERE id = $1`, [
      userId, last ? 0 : user[failed] + 1, last ? new Date(deps.now().getTime() + lockMs) : null, last && scope === 'signin' ? 1 : 0,
    ]);
    await audit(tx, deps, userId, last ? 'pin.locked' : 'pin.failed', scope);
    return last ? 'pin_locked' : 'bad_pin';
  });
  if (failure) throw new AppError(failure);
}

export type NewUser = { phone: string; name: string; pin: string; role?: User['role'] };

const RESERVED = /thamo|bkash|nagad|rocket|upay|bank|support|help|security|official|admin|customer care/i;

export function isBadName(name: string): boolean {
  return !/^[\p{L}\p{M}][\p{L}\p{M}\p{N} .'&-]{1,59}$/u.test(name) || RESERVED.test(name);
}

/** Creates the user, their ledger accounts and a first device that is trusted from the start. */
export async function register(deps: Deps, input: NewUser, deviceToken: string, label = 'First device'): Promise<User> {
  if (isWeakPin(input.pin)) throw new AppError('weak_pin');
  if ((input.role ?? 'user') !== 'admin' && isBadName(input.name.trim())) throw new AppError('bad_name');
  const pinHash = await hashPin(deps, input.pin);
  try {
    return await inTx(deps, async (tx) => {
      const { rows } = await tx.query<User>(
        'INSERT INTO users (phone, name, role, pin_hash, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [input.phone, input.name.trim(), input.role ?? 'user', pinHash, deps.now()],
      );
      const user = rows[0]!;
      await tx.query("INSERT INTO accounts (user_id, kind) VALUES ($1, 'wallet'), ($1, 'held'), ($1, 'box')", [user.id]);
      await tx.query(
        'INSERT INTO devices (user_id, token_hash, label, trusted_at, created_at) VALUES ($1, $2, $3, $4, $4)',
        [user.id, sha256(deviceToken), label, deps.now()],
      );
      await audit(tx, deps, user.id, 'user.registered');
      return user;
    });
  } catch (error) {
    if (error instanceof pg.DatabaseError && error.constraint === 'users_phone_key') throw new AppError('phone_taken');
    throw error;
  }
}

async function openSession(
  tx: Tx, deps: Deps, userId: string, deviceToken: string, label: string, confirmed: boolean,
): Promise<string> {
  const now = deps.now();
  const trustedAt = confirmed ? now : new Date(now.getTime() + deps.policy.deviceTrustMs);
  const { rows } = await tx.query<{ id: string; is_new: boolean }>(
    `INSERT INTO devices (user_id, token_hash, label, trusted_at, created_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, token_hash) DO UPDATE SET label = EXCLUDED.label, trusted_at = least(devices.trusted_at, EXCLUDED.trusted_at)
     RETURNING id, (xmax = 0) AS is_new`,
    [userId, sha256(deviceToken), label, trustedAt, now],
  );
  const device = rows[0]!;
  const token = newToken();
  await tx.query('INSERT INTO sessions (token_hash, user_id, device_id, expires_at) VALUES ($1, $2, $3, $4)', [
    sha256(token), userId, device.id, new Date(now.getTime() + deps.policy.sessionMs),
  ]);
  if (device.is_new) await alert(tx, deps, userId, `New sign-in on ${label}. If it was not you, remove it and change your PIN.`, '/safety');
  await audit(tx, deps, userId, device.is_new ? 'login.new_device' : 'login');
  return token;
}

export type PasskeyProof = { site: Site; response: string };

/**
 * Every failure looks the same from outside, so sign-in does not reveal which numbers exist.
 * An unknown device also needs the passkey if the account has one, and is trusted at once after that.
 */
export async function login(
  deps: Deps, phone: string, pin: string, deviceToken: string, label = 'Unknown device', proof?: PasskeyProof,
): Promise<string> {
  const { rows } = await deps.db.query<{ id: string; pin_hash: string; known: boolean }>(
    `SELECT u.id, u.pin_hash, EXISTS (SELECT 1 FROM devices d WHERE d.user_id = u.id AND d.token_hash = $2 AND d.trusted_at <= $3) AS known
     FROM users u WHERE u.phone = $1`,
    [phone, sha256(deviceToken), deps.now()],
  );
  const user = rows[0];
  if (!user) {
    await derive(deps, pin, 'no-such-user'); // same work as a real check, so the timing is similar
    throw new AppError('bad_login');
  }
  try {
    await verifyPin(deps, user.id, pin, user.known ? 'device' : 'signin');
  } catch (error) {
    throw error instanceof AppError ? new AppError('bad_login') : error;
  }
  const confirmed = !user.known && (await hasPasskey(deps, user.id));
  if (confirmed) {
    if (!proof) throw new AppError('passkey_needed');
    await verifyPasskey(deps, user.id, proof.site, proof.response);
  }
  return inTx(deps, async (tx) => {
    // The PIN may have changed while it was being checked. Then this sign-in must not survive.
    const now = (await lockUsers(tx, [user.id])).get(user.id)!;
    if (now.pin_hash !== user.pin_hash) throw new AppError('bad_login');
    return openSession(tx, deps, user.id, deviceToken, label, confirmed);
  });
}

export type Actor = { user: User; deviceId: string; deviceTrusted: boolean };

export async function getActor(deps: Deps, sessionToken: string): Promise<Actor | null> {
  const { rows } = await deps.db.query<User & { device_id: string; trusted_at: Date }>(
    `SELECT u.*, d.id AS device_id, d.trusted_at FROM sessions s JOIN users u ON u.id = s.user_id JOIN devices d ON d.id = s.device_id
     WHERE s.token_hash = $1 AND s.expires_at > $2`,
    [sha256(sessionToken), deps.now()],
  );
  if (!rows[0]) return null;
  const { device_id, trusted_at, ...user } = rows[0];
  return { user, deviceId: device_id, deviceTrusted: trusted_at <= deps.now() };
}

export async function logout(deps: Deps, sessionToken: string): Promise<void> {
  await deps.db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(sessionToken)]);
}

export type Device = { id: string; label: string; trusted_at: Date; created_at: Date };

export async function listDevices(deps: Deps, userId: string): Promise<Device[]> {
  const { rows } = await deps.db.query<Device>(
    'SELECT id, label, trusted_at, created_at FROM devices WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
  return rows;
}

async function removeDevices(tx: Tx, userId: string, where: 'only' | 'except', deviceId: string): Promise<number> {
  const match = where === 'only' ? '=' : '<>';
  await tx.query(`DELETE FROM sessions WHERE user_id = $1 AND device_id ${match} $2`, [userId, deviceId]);
  return (await tx.query(`DELETE FROM devices WHERE user_id = $1 AND id ${match} $2`, [userId, deviceId])).rowCount ?? 0;
}

/** Only a trusted device decides about the others. A thief who just signed in cannot throw the owner out. */
export async function decideDevice(deps: Deps, actor: Actor, deviceId: string, decision: 'trust' | 'remove'): Promise<void> {
  if (!actor.deviceTrusted) throw new AppError('trusted_device');
  if (deviceId === actor.deviceId) throw new AppError('forbidden');
  await inTx(deps, async (tx) => {
    await lockUsers(tx, [actor.user.id]);
    const changed = decision === 'remove'
      ? await removeDevices(tx, actor.user.id, 'only', deviceId)
      : (await tx.query('UPDATE devices SET trusted_at = least(trusted_at, $3) WHERE id = $2 AND user_id = $1', [actor.user.id, deviceId, deps.now()])).rowCount;
    if (!changed) throw new AppError('not_found');
    await audit(tx, deps, actor.user.id, `device.${decision}`, deviceId);
  });
}

/** Changing the PIN forgets every other device, which is what you want after a leak. */
export async function changePin(deps: Deps, actor: Actor, oldPin: string, newPin: string): Promise<void> {
  if (!actor.deviceTrusted) throw new AppError('trusted_device');
  await verifyPin(deps, actor.user.id, oldPin);
  if (isWeakPin(newPin)) throw new AppError('weak_pin');
  const pinHash = await hashPin(deps, newPin);
  await inTx(deps, async (tx) => {
    await lockUsers(tx, [actor.user.id]);
    await tx.query('UPDATE users SET pin_hash = $2 WHERE id = $1', [actor.user.id, pinHash]);
    await removeDevices(tx, actor.user.id, 'except', actor.deviceId);
    await audit(tx, deps, actor.user.id, 'pin.changed');
  });
}
