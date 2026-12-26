import type { Policy } from './config.ts';

/** Facts about one Send Money request. Collected in transfers.ts, scored here without any I/O. */
export type RiskFacts = {
  amount: number;
  balanceBefore: number;
  /** Undisputed money this person received from the sender more than a day ago. A test payment today does not count. */
  paidBefore: number;
  /** This amount plus the last 24 hours: to this person, and to everyone the sender does not know yet. */
  toRecipientToday: number;
  toStrangersToday: number;
  typicalAmount: number | null;
  deviceTrusted: boolean;
  recipientAccountAgeDays: number;
  recipientNewSendersToday: number;
  recipientReporters: number;
};

export type RiskReason = { code: string; points: number; text: string };
export type RiskResult = { score: number; reasons: RiskReason[]; holdMinutes: number };

const TAKA = 100;
const SMALL = 500 * TAKA;
const HOLD_AT = 50;
const LONG_HOLD_AT = 90;
const FAMILIAR_FACTOR = 10;

/**
 * Plain rules instead of a trained model: there is no real fraud data to train on,
 * and every hold has to be explained to the person whose money it is.
 */
export function assessRisk(
  facts: RiskFacts, policy: Pick<Policy, 'holdMinutes' | 'longHoldMinutes' | 'newDeviceHoldMinutes'>,
): RiskResult {
  const stranger = facts.paidBefore === 0;
  // For strangers the total over all of them counts, so splitting over several accounts does not help.
  const today = stranger ? facts.toStrangersToday : facts.toRecipientToday;
  const reported = facts.recipientReporters >= 2;
  const rules: [boolean, RiskReason][] = [
    [!facts.deviceTrusted, { code: 'new_device', points: 60, text: 'This device is new for your account.' }],
    [stranger, { code: 'new_recipient', points: 25, text: 'You have not sent money to this person before today.' }],
    [
      !stranger && facts.toRecipientToday > FAMILIAR_FACTOR * facts.paidBefore,
      { code: 'above_familiar', points: 25, text: 'This is far more than you have ever sent them.' },
    ],
    [
      today >= Math.max(5_000 * TAKA, 3 * (facts.typicalAmount ?? 0)),
      { code: 'large_amount', points: 30, text: 'This is much more than you usually send in a day.' },
    ],
    [
      today >= 1_000 * TAKA && today >= 0.7 * (facts.balanceBefore + today - facts.amount),
      { code: 'drains_wallet', points: 20, text: 'This would take most of your balance.' },
    ],
    [facts.recipientAccountAgeDays < 7, { code: 'recipient_new', points: 25, text: 'The other account is less than a week old.' }],
    [
      facts.recipientNewSendersToday >= 5,
      { code: 'recipient_busy', points: 25, text: 'Many people sent them money for the first time today.' },
    ],
    [reported, { code: 'recipient_reported', points: 50, text: 'Several people reported this account as a scam.' }],
  ];
  const reasons = rules.filter(([hit]) => hit).map(([, reason]) => reason);
  const score = Math.min(100, reasons.reduce((sum, reason) => sum + reason.points, 0));

  if (!facts.deviceTrusted) return { score, reasons, holdMinutes: policy.newDeviceHoldMinutes };
  if (score < HOLD_AT || (today < SMALL && !reported)) return { score, reasons, holdMinutes: 0 };
  return { score, reasons, holdMinutes: score >= LONG_HOLD_AT ? policy.longHoldMinutes : policy.holdMinutes };
}
