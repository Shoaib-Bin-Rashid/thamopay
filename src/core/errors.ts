/** Messages are shown to users as they are, so keep them plain and useful. */
const MESSAGES = {
  bad_login: 'Phone number or PIN is wrong.',
  bad_pin: 'That PIN is wrong.',
  pin_locked: 'Too many wrong PINs. Try again in 15 minutes.',
  weak_pin: 'Choose a harder PIN. Avoid repeated digits and sequences like 12345.',
  phone_taken: 'This phone number already has an account.',
  not_found: 'We could not find that.',
  forbidden: 'You cannot do that.',
  no_recipient: 'No MyCash account uses that number.',
  wrong_role: 'That number cannot be used for this kind of transaction.',
  self_transfer: 'You cannot send money to yourself.',
  insufficient_funds: 'You do not have enough balance.',
  over_limit: 'This goes over your limit for one transaction or for 24 hours.',
  idempotency_conflict: 'This request was already used for a different transaction.',
  panic_locked: 'Your account is locked. Unlock it before you move money.',
  not_locked: 'Your account is not locked.',
  guardian_limit: 'This goes over the limit you set with your trusted person. Only Send Money can be approved by them.',
  new_device_limit: 'This device is new. For the first 24 hours you can only spend a small amount this way.',
  guardian_exists: 'You already have a trusted person. Remove them first.',
  too_late: 'It is too late to change this transaction.',
  not_disputable: 'Only Send Money transactions completed in the last 24 hours can be disputed.',
  already_disputed: 'You already reported this transaction.',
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
