import type { Policy } from './config.ts';

/** Facts about one Send Money request. Collected in transfers.ts, scored here without any I/O. */
export type RiskFacts = {
  /** This amount plus everything sent to the same person in the last 24 hours, so splitting does not help. */
  amountToRecipientToday: number;
  balanceBefore: number;
  amount: number;
  typicalAmount: number | null;
  paidRecipientBefore: boolean;
  deviceTrusted: boolean;
  recipientAccountAgeDays: number;
  recipientNewSendersToday: number;
  recipientDisputers: number;
};

export type RiskReason = { code: string; points: number; text: string };
export type RiskResult = { score: number; reasons: RiskReason[]; holdMinutes: number };

const TAKA = 100;
const SMALL = 500 * TAKA;
const HOLD_AT = 50;
const LONG_HOLD_AT = 90;

/**
 * Plain rules instead of a trained model: there is no real fraud data to train on,
 * and every hold has to be explained to the person whose money it is.
 */
export function assessRisk(facts: RiskFacts, policy: Pick<Policy, 'holdMinutes' | 'longHoldMinutes'>): RiskResult {
  const rules: [boolean, RiskReason][] = [
    [!facts.deviceTrusted, { code: 'new_device', points: 60, text: 'This device signed in less than 24 hours ago.' }],
    [!facts.paidRecipientBefore, { code: 'new_recipient', points: 25, text: 'You have never sent money to this person.' }],
    [
      facts.amountToRecipientToday >= Math.max(5_000 * TAKA, 3 * (facts.typicalAmount ?? 0)),
      { code: 'large_amount', points: 30, text: 'This is much more than you usually send.' },
    ],
    [
      facts.amount >= 1_000 * TAKA && facts.amount >= 0.7 * facts.balanceBefore,
      { code: 'drains_wallet', points: 20, text: 'This would take most of your balance.' },
    ],
    [facts.recipientAccountAgeDays < 7, { code: 'recipient_new', points: 20, text: 'Their account is less than a week old.' }],
    [
      facts.recipientNewSendersToday >= 5,
      { code: 'recipient_busy', points: 25, text: 'Many people sent them money for the first time today.' },
    ],
    [facts.recipientDisputers >= 2, { code: 'recipient_disputed', points: 50, text: 'Several people have reported this account.' }],
  ];
  const reasons = rules.filter(([hit]) => hit).map(([, reason]) => reason);
  const score = Math.min(100, reasons.reduce((sum, reason) => sum + reason.points, 0));

  const seriousSignal = !facts.deviceTrusted || facts.recipientDisputers >= 2;
  const smallEnough = facts.amountToRecipientToday < SMALL && !seriousSignal;
  if (score < HOLD_AT || smallEnough) return { score, reasons, holdMinutes: 0 };
  return { score, reasons, holdMinutes: score >= LONG_HOLD_AT ? policy.longHoldMinutes : policy.holdMinutes };
}
