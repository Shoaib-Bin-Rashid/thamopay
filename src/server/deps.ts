import { createDeps, type Deps } from '../core/db.ts';
import type { Site } from '../core/passkeys.ts';

const store = globalThis as typeof globalThis & { thamopayDeps?: Deps };

export function getDeps(): Deps {
  if (store.thamopayDeps) return store.thamopayDeps;
  const { DATABASE_URL, PIN_PEPPER, HOLD_MINUTES } = process.env;
  if (!DATABASE_URL || !PIN_PEPPER) throw new Error('DATABASE_URL and PIN_PEPPER must be set. See .env.example.');
  const holdMinutes = HOLD_MINUTES ? Number(HOLD_MINUTES) : undefined;
  if (holdMinutes !== undefined && !(Number.isInteger(holdMinutes) && holdMinutes > 0)) throw new Error('HOLD_MINUTES must be a whole number above 0');
  store.thamopayDeps = createDeps(DATABASE_URL, PIN_PEPPER, holdMinutes ? { holdMinutes, longHoldMinutes: holdMinutes * 4 } : {});
  return store.thamopayDeps;
}

/** The public address. It comes from configuration and never from the request, because a visitor controls the Host header. */
export function getSite(): Site {
  const origin = process.env.APP_ORIGIN;
  if (!origin) throw new Error('APP_ORIGIN must be set, for example https://pay.example.com. See .env.example.');
  return { origin, host: new URL(origin).hostname };
}
