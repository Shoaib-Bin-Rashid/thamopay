/** Messages are shown to users as they are, so keep them plain and useful. */
const MESSAGES = {
  bad_login: 'Phone number or PIN is wrong. After several wrong tries, sign-in pauses for a while.',
  bad_pin: 'That PIN is wrong.',
  pin_locked: 'Too many wrong PINs. Try again in 15 minutes.',
  weak_pin: 'Choose a harder PIN. Use at least three different digits and no sequence like 12345.',
  phone_taken: 'This phone number already has an account.',
  not_found: 'We could not find that.',
  forbidden: 'You cannot do that.',
  no_recipient: 'No ThamoPay account uses that number.',
  wrong_role: 'That number cannot be used for this kind of transaction.',
  self_transfer: 'You cannot send money to yourself.',
  insufficient_funds: 'You do not have enough balance.',
  over_limit: 'This goes over your limit for one transaction or for 24 hours.',
  idempotency_conflict: 'This request was already used for a different transaction.',
  panic_locked: 'Your account is locked. Unlock it before you move money.',
  not_locked: 'Your account is not locked.',
  guardian_limit: 'This goes over the limit you set with your trusted person. Only Send Money can be approved by them.',
  new_device_limit: 'This device is new. Until you approve it on your old device, or 72 hours pass, you can only spend a small amount this way.',
  guardian_exists: 'You already have a trusted person. Remove them first.',
  too_late: 'It is too late to change this transaction.',
  not_disputable: 'Only Send Money transactions completed in the last 24 hours can be disputed.',
  already_disputed: 'You already reported this transaction.',
  trusted_device: 'Do this on a device you already trust.',
  locked_guardian: 'You cannot change your trusted person while your account is locked.',
  guardian_too_new: 'Someone who became your trusted person less than 24 hours before the lock cannot unlock it early.',
  cancel_limit: 'You cancelled many transactions today. Try again tomorrow.',
  too_many: 'Too many tries. Wait a while and try again.',
  bad_name: 'Use your real name. Names of payment services and support teams are not allowed.',
  not_full_refund: 'You need the full amount in your balance to give it back.',
  demo_locked: 'This is turned off for shared demo accounts.',
  passkey_needed: 'This account is protected by a passkey. Confirm with your passkey to sign in here.',
  passkey_failed: 'The passkey could not be confirmed. Try again.',
  dispute_limit: 'You cannot open another dispute right now.',
} as const;

export type ErrorCode = keyof typeof MESSAGES;

export class AppError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode) {
    super(MESSAGES[code]);
    this.name = 'AppError';
    this.code = code;
  }
}
