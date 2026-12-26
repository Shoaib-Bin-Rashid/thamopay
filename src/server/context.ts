import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { getActor, type Actor } from '../core/auth.ts';
import { createDeps, type Deps } from '../core/db.ts';
import { finishUnlock } from '../core/panic.ts';
import { settleDue } from '../core/transfers.ts';

const store = globalThis as typeof globalThis & { mycashDeps?: Deps };

export function getDeps(): Deps {
  if (store.mycashDeps) return store.mycashDeps;
  const { DATABASE_URL, PIN_PEPPER, HOLD_MINUTES } = process.env;
  if (!DATABASE_URL || !PIN_PEPPER) throw new Error('DATABASE_URL and PIN_PEPPER must be set. See .env.example.');
  const holdMinutes = HOLD_MINUTES ? Number(HOLD_MINUTES) : undefined;
  if (holdMinutes !== undefined && !(Number.isInteger(holdMinutes) && holdMinutes > 0)) throw new Error('HOLD_MINUTES must be a whole number above 0');
  store.mycashDeps = createDeps(DATABASE_URL, PIN_PEPPER, holdMinutes ? { holdMinutes, longHoldMinutes: holdMinutes * 4 } : {});
  return store.mycashDeps;
}

export const isDemo = () => process.env.DEMO_MODE === '1';
export const SESSION_COOKIE = 'mycash_session';
export const DEVICE_COOKIE = 'mycash_device';

export const cookieOptions = {
  httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/',
} as const;

export const currentActor = cache(async (): Promise<Actor | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? getActor(getDeps(), token) : null;
});

export async function requireActor(): Promise<Actor> {
  return (await currentActor()) ?? redirect('/login');
}

/**
 * For pages: also applies anything that became due for this person, so what they see is
 * correct even if the scheduled job is late.
 */
export const requirePageActor = cache(async (): Promise<Actor> => {
  const actor = await requireActor();
  await settleDue(getDeps(), actor.user.id);
  if (actor.user.unlock_requested_at && (await finishUnlock(getDeps(), actor.user.id))) {
    actor.user.panic_locked_at = null;
    actor.user.unlock_requested_at = null;
  }
  return actor;
});
