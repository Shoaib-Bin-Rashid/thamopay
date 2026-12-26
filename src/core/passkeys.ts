import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { alert, audit, inTx, type Deps, type User } from './db.ts';
import { AppError } from './errors.ts';

/** The browser signs for exactly this address, so a passkey cannot be used on a fake copy of the site. */
export type Site = { origin: string; host: string };
type Purpose = 'add' | 'sign_in';
const CHALLENGE_MS = 5 * 60_000;

async function saveChallenge(deps: Deps, userId: string, purpose: Purpose, challenge: string): Promise<void> {
  await deps.db.query(
    `INSERT INTO passkey_challenges (user_id, purpose, challenge, expires_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, purpose) DO UPDATE SET challenge = EXCLUDED.challenge, expires_at = EXCLUDED.expires_at`,
    [userId, purpose, challenge, new Date(deps.now().getTime() + CHALLENGE_MS)]);
}

/** Each challenge works once: it is deleted as it is read. */
async function takeChallenge(deps: Deps, userId: string, purpose: Purpose): Promise<string> {
  const { rows } = await deps.db.query<{ challenge: string }>(
    'DELETE FROM passkey_challenges WHERE user_id = $1 AND purpose = $2 AND expires_at > $3 RETURNING challenge', [userId, purpose, deps.now()]);
  if (!rows[0]) throw new AppError('passkey_failed');
  return rows[0].challenge;
}

/** Runs a check from the library. Malformed or forged answers throw there; to the user they are all the same. */
async function check<T extends { verified: boolean }>(work: () => Promise<T>): Promise<T> {
  const result = await work().catch(() => null);
  if (!result?.verified) throw new AppError('passkey_failed');
  return result;
}

export type Passkey = { id: string; label: string; created_at: Date };

export async function listPasskeys(deps: Deps, userId: string): Promise<Passkey[]> {
  return (await deps.db.query<Passkey>('SELECT id, label, created_at FROM passkeys WHERE user_id = $1 ORDER BY created_at', [userId])).rows;
}

export const hasPasskey = async (deps: Deps, userId: string): Promise<boolean> => (await listPasskeys(deps, userId)).length > 0;

export async function startAddPasskey(deps: Deps, user: User, site: Site): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const options = await generateRegistrationOptions({
    rpName: 'ThamoPay', rpID: site.host, userName: user.phone, userDisplayName: user.name, userID: new TextEncoder().encode(user.id),
    excludeCredentials: (await listPasskeys(deps, user.id)).map(({ id }) => ({ id })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
  });
  await saveChallenge(deps, user.id, 'add', options.challenge);
  return options;
}

/** The caller has already checked the PIN and that the device is trusted. */
export async function finishAddPasskey(deps: Deps, userId: string, site: Site, response: string, label: string): Promise<void> {
  const expectedChallenge = await takeChallenge(deps, userId, 'add');
  const { registrationInfo } = await check(async () => verifyRegistrationResponse({
    response: JSON.parse(response) as RegistrationResponseJSON, expectedChallenge, expectedOrigin: site.origin, expectedRPID: site.host,
    requireUserVerification: true,
  }));
  const { credential } = registrationInfo!;
  await inTx(deps, async (tx) => {
    const { rowCount } = await tx.query(
      `INSERT INTO passkeys (id, user_id, public_key, counter, label, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
      [credential.id, userId, Buffer.from(credential.publicKey), credential.counter, label, deps.now()]);
    if (!rowCount) throw new AppError('passkey_failed');
    await alert(tx, deps, userId, 'A passkey was added. New devices now need it as well as your PIN.', '/safety');
    await audit(tx, deps, userId, 'passkey.added');
  });
}

export async function removePasskey(deps: Deps, userId: string, passkeyId: string): Promise<void> {
  await inTx(deps, async (tx) => {
    const { rowCount } = await tx.query('DELETE FROM passkeys WHERE id = $1 AND user_id = $2', [passkeyId, userId]);
    if (!rowCount) throw new AppError('not_found');
    await alert(tx, deps, userId, 'A passkey was removed from your account.', '/safety');
    await audit(tx, deps, userId, 'passkey.removed');
  });
}

/** Called after login() answered passkey_needed, so the PIN was right. */
export async function startPasskeyLogin(deps: Deps, phone: string, site: Site): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const { rows } = await deps.db.query<{ id: string; user_id: string }>(
    'SELECT p.id, p.user_id FROM passkeys p JOIN users u ON u.id = p.user_id WHERE u.phone = $1', [phone]);
  if (!rows[0]) throw new AppError('passkey_failed');
  const options = await generateAuthenticationOptions({ rpID: site.host, userVerification: 'required', allowCredentials: rows.map(({ id }) => ({ id })) });
  await saveChallenge(deps, rows[0].user_id, 'sign_in', options.challenge);
  return options;
}

export async function verifyPasskey(deps: Deps, userId: string, site: Site, response: string): Promise<void> {
  const expectedChallenge = await takeChallenge(deps, userId, 'sign_in');
  const { authenticationInfo } = await check(async () => {
    const parsed = JSON.parse(response) as AuthenticationResponseJSON;
    const { rows } = await deps.db.query<{ id: string; public_key: Buffer; counter: number }>(
      'SELECT id, public_key, counter FROM passkeys WHERE id = $1 AND user_id = $2', [parsed.id, userId]);
    const passkey = rows[0];
    if (!passkey) return { verified: false as const, authenticationInfo: null };
    return verifyAuthenticationResponse({
      response: parsed, expectedChallenge, expectedOrigin: site.origin, expectedRPID: site.host, requireUserVerification: true,
      credential: { id: passkey.id, publicKey: new Uint8Array(passkey.public_key), counter: passkey.counter },
    });
  });
  await deps.db.query('UPDATE passkeys SET counter = $2 WHERE id = $1', [authenticationInfo!.credentialID, authenticationInfo!.newCounter]);
}
