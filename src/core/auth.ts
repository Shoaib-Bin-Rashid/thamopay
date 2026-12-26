import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import pg from 'pg';
import { audit, inTx, type Deps, type Tx, type User } from './db.ts';
import { AppError } from './errors.ts';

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
  if (!/^\d{5}$/.test(pin)) return true;
  const steps = new Set([...pin].slice(1).map((digit, i) => Number(digit) - Number(pin[i])));
  return steps.size === 1 && [0, 1, -1].includes([...steps][0]!);
}

/**
 * Checks a PIN under a row lock and commits the attempt on its own,
 * so parallel guesses are counted one by one and a failed request still counts.
 */
export async function verifyPin(deps: Deps, userId: string, pin: string): Promise<void> {
  const failure = await inTx(deps, async (tx) => {
    const { rows } = await tx.query<User>('SELECT * FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const user = rows[0];
    if (!user) return 'not_found' as const;
    const now = deps.now();
    if (user.pin_locked_until && user.pin_locked_until > now) return 'pin_locked' as const;
    if (await matches(deps, pin, user.pin_hash)) {
      await tx.query('UPDATE users SET failed_pins = 0, pin_locked_until = NULL WHERE id = $1', [userId]);
      return null;
    }
    const failed = user.failed_pins + 1;
    const lock = failed >= deps.policy.pinAttempts;
    await tx.query('UPDATE users SET failed_pins = $2, pin_locked_until = $3 WHERE id = $1', [
      userId, lock ? 0 : failed, lock ? new Date(now.getTime() + deps.policy.pinLockMs) : null,
    ]);
    await audit(tx, deps, userId, lock ? 'pin.locked' : 'pin.failed');
    return lock ? ('pin_locked' as const) : ('bad_pin' as const);
  });
  if (failure) throw new AppError(failure);
}

export type NewUser = { phone: string; name: string; pin: string; role?: User['role'] };

/** Creates the user, both ledger accounts and a first device that is trusted from the start. */
export async function register(deps: Deps, input: NewUser, deviceToken: string): Promise<User> {
  if (isWeakPin(input.pin)) throw new AppError('weak_pin');
  const pinHash = await hashPin(deps, input.pin);
  try {
    return await inTx(deps, async (tx) => {
      const { rows } = await tx.query<User>(
        'INSERT INTO users (phone, name, role, pin_hash, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [input.phone, input.name.trim(), input.role ?? 'user', pinHash, deps.now()],
      );
      const user = rows[0]!;
      await tx.query("INSERT INTO accounts (user_id, kind) VALUES ($1, 'wallet'), ($1, 'held')", [user.id]);
      await tx.query(
        'INSERT INTO devices (user_id, token_hash, trusted_at, created_at) VALUES ($1, $2, $3, $3)',
        [user.id, sha256(deviceToken), deps.now()],
      );
      await audit(tx, deps, user.id, 'user.registered');
      return user;
    });
  } catch (error) {
    if (error instanceof pg.DatabaseError && error.constraint === 'users_phone_key') throw new AppError('phone_taken');
    throw error;
  }
}

async function openSession(tx: Tx, deps: Deps, userId: string, deviceToken: string): Promise<string> {
  const now = deps.now();
  const { rows } = await tx.query<{ id: string; is_new: boolean }>(
    `INSERT INTO devices (user_id, token_hash, trusted_at, created_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, token_hash) DO UPDATE SET user_id = EXCLUDED.user_id
     RETURNING id, (xmax = 0) AS is_new`,
    [userId, sha256(deviceToken), new Date(now.getTime() + deps.policy.deviceTrustMs), now],
  );
  const token = newToken();
  await tx.query('INSERT INTO sessions (token_hash, user_id, device_id, expires_at) VALUES ($1, $2, $3, $4)', [
    sha256(token), userId, rows[0]!.id, new Date(now.getTime() + deps.policy.sessionMs),
  ]);
  await audit(tx, deps, userId, rows[0]!.is_new ? 'login.new_device' : 'login');
  return token;
}

export async function login(deps: Deps, phone: string, pin: string, deviceToken: string): Promise<string> {
  const { rows } = await deps.db.query<{ id: string }>('SELECT id FROM users WHERE phone = $1', [phone]);
  if (!rows[0]) {
    await derive(deps, pin, 'no-such-user'); // same work as a real check, so timing does not reveal accounts
    throw new AppError('bad_login');
  }
  const userId = rows[0].id;
  try {
    await verifyPin(deps, userId, pin);
  } catch (error) {
    if (error instanceof AppError && error.code === 'bad_pin') throw new AppError('bad_login');
    throw error;
  }
  return inTx(deps, (tx) => openSession(tx, deps, userId, deviceToken));
}

export type Actor = { user: User; deviceTrusted: boolean };

export async function getActor(deps: Deps, sessionToken: string): Promise<Actor | null> {
  const { rows } = await deps.db.query<User & { trusted_at: Date }>(
    `SELECT u.*, d.trusted_at FROM sessions s JOIN users u ON u.id = s.user_id JOIN devices d ON d.id = s.device_id
     WHERE s.token_hash = $1 AND s.expires_at > $2`,
    [sha256(sessionToken), deps.now()],
  );
  if (!rows[0]) return null;
  const { trusted_at, ...user } = rows[0];
  return { user, deviceTrusted: trusted_at <= deps.now() };
}

export async function logout(deps: Deps, sessionToken: string): Promise<void> {
  await deps.db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(sessionToken)]);
}

/** Changing the PIN signs out every other session, which is what you want after a leak. */
export async function changePin(deps: Deps, userId: string, oldPin: string, newPin: string, keepSession: string): Promise<void> {
  await verifyPin(deps, userId, oldPin);
  if (isWeakPin(newPin)) throw new AppError('weak_pin');
  const pinHash = await hashPin(deps, newPin);
  await inTx(deps, async (tx) => {
    await tx.query('UPDATE users SET pin_hash = $2 WHERE id = $1', [userId, pinHash]);
    await tx.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, sha256(keepSession)]);
    await audit(tx, deps, userId, 'pin.changed');
  });
}
