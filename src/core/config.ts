const TAKA = 100;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Demo policy values. They are design choices, not Bangladesh Bank limits. */
export const POLICY = {
  maxPerTransaction: 50_000 * TAKA,
  maxPerDay: 100_000 * TAKA,
  cashOutFeeBasisPoints: 100,

  pinAttempts: 5,
  pinLockMs: 15 * MINUTE,
  sessionMs: 12 * HOUR,

  deviceTrustMs: 72 * HOUR,
  newDeviceSpendPerDay: 1_000 * TAKA,

  holdMinutes: 30,
  longHoldMinutes: 120,
  newDeviceHoldMinutes: 24 * 60,
  /** A person counts as known only when an undisputed payment to them is at least this old. */
  knownAfterMs: 24 * HOUR,
  maxCancelsPerDay: 5,

  guardianDecisionMs: 24 * HOUR,
  guardianRemovalMs: 24 * HOUR,
  panicUnlockMs: 12 * HOUR,

  disputeWindowMs: 24 * HOUR,
  maxOpenDisputes: 2,
  maxDismissedDisputes: 3,
  shipWithinMs: 3 * 24 * HOUR,
  deliveryReleaseMs: 7 * 24 * HOUR,
  boxOutMs: 24 * HOUR,

  dayMs: 24 * HOUR,
};

export type Policy = typeof POLICY;
