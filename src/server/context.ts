import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { getActor, type Actor } from '../core/auth.ts';
import { rateLimit } from '../core/db.ts';
import { finishUnlock } from '../core/panic.ts';
import { settleDue } from '../core/transfers.ts';
import { getDeps } from './deps.ts';

export { getDeps, getSite } from './deps.ts';

export const isDemo = () => process.env.DEMO_MODE === '1';
export const SESSION_COOKIE = 'thamopay_session';
export const DEVICE_COOKIE = 'thamopay_device';

export const cookieOptions = {
  httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/',
} as const;

export const currentActor = cache(async (): Promise<Actor | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? getActor(getDeps(), token) : null;
});

/** Only a path inside this app. "//evil.example" and "/\evil.example" would leave it. */
export const safePath = (path: string | null | undefined): string => (path && /^\/[a-z][\w\-/?=&.]*$/.test(path) ? path : '/home');

export async function requireActor(): Promise<Actor> {
  const actor = await currentActor();
  if (actor) return actor;
  const path = safePath((await headers()).get('x-thamopay-path')); // set in proxy.ts
  return redirect(path === '/home' ? '/login' : `/login?next=${encodeURIComponent(path)}`);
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

/** Limits tries per network address. Only behind a proxy that sets the header, because visitors can fake it otherwise. */
export async function limitByAddress(action: string, max: number): Promise<void> {
  if (process.env.TRUST_PROXY !== '1') return;
  const address = (await headers()).get('x-forwarded-for')?.split(',').at(-1)?.trim();
  if (address) await rateLimit(getDeps(), `${action}:${address}`, max, 3_600_000);
}

/** A short name such as "Chrome on Android", so people can recognise their devices. */
export async function deviceLabel(): Promise<string> {
  const agent = (await headers()).get('user-agent') ?? '';
  const find = (names: [RegExp, string][], fallback: string) => names.find(([pattern]) => pattern.test(agent))?.[1] ?? fallback;
  const browser = find([[/Edg/, 'Edge'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']], 'Browser');
  const system = find([[/Android/, 'Android'], [/iPhone|iPad/, 'iPhone or iPad'], [/Mac OS/, 'Mac'], [/Windows/, 'Windows'], [/Linux/, 'Linux']], 'unknown system');
  return `${browser} on ${system}`;
}
