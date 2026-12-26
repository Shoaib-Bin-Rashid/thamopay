'use server';

import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import * as auth from '../core/auth.ts';
import { answerDispute, openDispute, resolveDispute } from '../core/disputes.ts';
import { confirmDelivery, createDelivery, decideDelivery, markShipped, refundDelivery, reportProblem } from '../core/delivery.ts';
import { AppError } from '../core/errors.ts';
import { acceptGuardian, inviteGuardian, removeGuardian } from '../core/guardians.ts';
import { parseTaka } from '../core/money.ts';
import { panicLock, requestUnlock, unlockAsGuardian } from '../core/panic.ts';
import { finishAddPasskey, removePasskey, startAddPasskey, startPasskeyLogin } from '../core/passkeys.ts';
import { markAlertsRead } from '../core/queries.ts';
import { moveToBox, takeFromBox } from '../core/savings.ts';
import { BILLERS, cancelSend, cashIn, cashOut, decideAsGuardian, issueToAgent, payBill, payMerchant, sendMoney, type Transfer } from '../core/transfers.ts';
import { cookieOptions, DEVICE_COOKIE, deviceLabel, getDeps, getSite, isDemo, limitByAddress, requireActor, safePath, SESSION_COOKIE } from './context.ts';
import { DEMO, DEMO_DEVICE, DEMO_PIN } from './demo.ts';

export type FormState = {
  error?: string;
  ok?: string;
  signInOptions?: PublicKeyCredentialRequestOptionsJSON;
  addOptions?: PublicKeyCredentialCreationOptionsJSON;
};

const phone = z.string().trim().regex(/^01[3-9]\d{8}$/, 'Enter an 11-digit mobile number, like 01712345678.');
const pin = z.string().regex(/^\d{5}$/, 'Your PIN has 5 digits.');
const id = z.uuid();
const amount = z.string().transform((value, ctx) => {
  const minor = parseTaka(value);
  if (minor === null) ctx.addIssue({ code: 'custom', message: 'Enter an amount in taka, like 500 or 500.50.' });
  return minor ?? z.NEVER;
});
/** Control characters have no use in a note, and PostgreSQL refuses some of them. */
const line = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`).regex(/^\P{Cc}*$/u, 'Use normal letters only.');
const text = (max: number) => line(max).default('');
/** A long random answer from the browser. The passkey library checks what is inside. */
const passkey = z.string().max(10_000);

const receipt = (transfer: Transfer) => `/activity/${transfer.id}${transfer.replayed ? '?again=1' : ''}`;
const money = { amount, pin, idempotencyKey: z.uuid() };

/** Validates the form, runs the work and turns expected errors into a message. Anything else is a real bug and is thrown. */
async function run<S extends z.ZodType>(schema: S, form: FormData, work: (input: z.output<S>) => Promise<FormState | string>): Promise<FormState> {
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  let result: FormState | string;
  try {
    result = await work(parsed.data);
  } catch (error) {
    if (error instanceof AppError) return { error: error.message };
    throw error;
  }
  if (typeof result === 'string') redirect(result);
  revalidatePath('/', 'layout');
  return result;
}

async function deviceToken(): Promise<string> {
  const jar = await cookies();
  const token = jar.get(DEVICE_COOKIE)?.value ?? auth.newToken();
  jar.set(DEVICE_COOKIE, token, { ...cookieOptions, maxAge: 31_536_000 });
  return token;
}

async function startSession(phoneNumber: string, pinCode: string, device: string, proof?: string): Promise<string> {
  const token = await auth.login(
    getDeps(), phoneNumber, pinCode, device, await deviceLabel(), proof ? { site: getSite(), response: proof } : undefined);
  (await cookies()).set(SESSION_COOKIE, token, { ...cookieOptions, maxAge: getDeps().policy.sessionMs / 1000 });
  return '/home';
}

export async function registerAction(_: FormState, form: FormData): Promise<FormState> {
  const name = line(60).min(2, 'Enter your name.');
  return run(z.object({ phone, name, pin }), form, async (input) => {
    await limitByAddress('register', 10);
    const device = await deviceToken();
    await auth.register(getDeps(), input, device, await deviceLabel());
    return startSession(input.phone, input.pin, device);
  });
}

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  return run(z.object({ phone, pin, passkey: passkey.optional(), next: z.string().optional() }), form, async (input) => {
    await limitByAddress('login', 60);
    try {
      await startSession(input.phone, input.pin, await deviceToken(), input.passkey);
      return safePath(input.next);
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'passkey_needed') throw error;
      return { signInOptions: await startPasskeyLogin(getDeps(), input.phone, getSite()) };
    }
  });
}

export async function demoLoginAction(_: FormState, form: FormData): Promise<FormState> {
  return run(z.object({ role: z.enum(['user', 'parent', 'agent', 'merchant', 'admin']) }), form, async ({ role }) => {
    if (!isDemo()) throw new AppError('forbidden');
    return startSession(DEMO[role], DEMO_PIN, DEMO_DEVICE);
  });
}

export async function logoutAction(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await auth.logout(getDeps(), token);
  jar.delete(SESSION_COOKIE);
  redirect('/');
}

export async function changePinAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ pin, newPin: pin }), form, async (input) => {
    assertNotDemo(actor);
    await auth.changePin(getDeps(), actor, input.pin, input.newPin);
    return { ok: 'PIN changed. Every other device was removed.' };
  });
}

/** Everybody shares the demo accounts, so one visitor must not be able to lock the others out. */
function assertNotDemo(actor: auth.Actor): void {
  if (isDemo() && Object.values<string>(DEMO).includes(actor.user.phone)) throw new AppError('demo_locked');
}

export async function deviceAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id, decision: z.enum(['trust', 'remove']) }), form, async (input) => {
    await auth.decideDevice(getDeps(), actor, input.id, input.decision);
    return { ok: input.decision === 'trust' ? 'Device approved.' : 'Device removed. Change your PIN if you did not know it.' };
  });
}

export async function startPasskeyAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ pin }), form, async (input) => {
    assertNotDemo(actor);
    if (!actor.deviceTrusted) throw new AppError('trusted_device');
    await auth.verifyPin(getDeps(), actor.user.id, input.pin);
    return { addOptions: await startAddPasskey(getDeps(), actor.user, getSite()) };
  });
}

export async function finishPasskeyAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ passkey }), form, async (input) => {
    if (!actor.deviceTrusted) throw new AppError('trusted_device');
    await finishAddPasskey(getDeps(), actor.user.id, getSite(), input.passkey, await deviceLabel());
    return { ok: 'Passkey added.' };
  });
}

export async function removePasskeyAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id: z.string().max(1500), pin }), form, async (input) => {
    if (!actor.deviceTrusted) throw new AppError('trusted_device');
    await auth.verifyPin(getDeps(), actor.user.id, input.pin);
    await removePasskey(getDeps(), actor.user.id, input.id);
    return { ok: 'Passkey removed.' };
  });
}

export async function readAlertsAction(): Promise<void> {
  const actor = await requireActor();
  await markAlertsRead(getDeps(), actor.user.id);
  revalidatePath('/', 'layout');
}

// Money --------------------------------------------------------------------

export async function sendAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ ...money, phone, note: text(120) }), form,
    async (input) => receipt(await sendMoney(getDeps(), actor, input)));
}

const PHONE_PAYMENTS = { cash_in: cashIn, cash_out: cashOut, payment: payMerchant, issue: issueToAgent, delivery: createDelivery };

export async function phonePaymentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ ...money, phone, kind: z.enum(['cash_in', 'cash_out', 'payment', 'issue', 'delivery']), note: text(120) }), form,
    async ({ kind, ...input }) => receipt(await PHONE_PAYMENTS[kind](getDeps(), actor, input)));
}

export async function billAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  const reference = line(40).min(3, 'Enter the customer number from your bill.');
  return run(z.object({ ...money, biller: z.enum(BILLERS), reference }), form,
    async (input) => receipt(await payBill(getDeps(), actor, input)));
}

export async function cancelAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id }), form, async (input) => {
    await cancelSend(getDeps(), actor.user.id, input.id);
    return { ok: 'Cancelled. The money is back in your balance.' };
  });
}

export async function savingsAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  const key = z.uuid();
  if (form.get('direction') === 'in') {
    return run(z.object({ amount, idempotencyKey: key }), form, async (input) => receipt(await moveToBox(getDeps(), actor, input)));
  }
  return run(z.object(money), form, async (input) => receipt(await takeFromBox(getDeps(), actor, input)));
}

export async function shopOrderAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id, step: z.enum(['ship', 'refund']), tracking: text(120) }), form, async (input) => {
    if (input.step === 'ship') await markShipped(getDeps(), actor.user.id, input.id, input.tracking);
    else await refundDelivery(getDeps(), actor.user.id, input.id);
    return {};
  });
}

export async function confirmDeliveryAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id, pin }), form, async (input) => {
    await confirmDelivery(getDeps(), actor, input.id, input.pin);
    return {};
  });
}

export async function deliveryProblemAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id, problem: line(500).min(5, 'Say what is wrong.') }), form, async (input) => {
    await reportProblem(getDeps(), actor.user.id, input.id, input.problem);
    return {};
  });
}

export async function decideDeliveryAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id, decision: z.enum(['pay', 'refund']) }), form, async (input) => {
    await decideDelivery(getDeps(), actor, input.id, input.decision === 'pay');
    return {};
  });
}

// Protection ---------------------------------------------------------------

export async function decideAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  const approve = form.get('decision') === 'approve';
  return run(z.object({ id, pin: approve ? pin : z.string(), decision: z.enum(['approve', 'reject']) }), form, async (input) => {
    await decideAsGuardian(getDeps(), actor, input.id, input.decision === 'approve', input.pin);
    return { ok: input.decision === 'approve' ? 'Approved.' : 'Rejected. The money went back.' };
  });
}

export async function inviteGuardianAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ phone, pin, threshold: amount }), form, async (input) => {
    await inviteGuardian(getDeps(), actor, input);
    return { ok: 'Invitation sent.' };
  });
}

export async function guardianLinkAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ ward: id, action: z.enum(['accept', 'remove']) }), form, async (input) => {
    if (input.action === 'accept') await acceptGuardian(getDeps(), actor.user.id, input.ward);
    else await removeGuardian(getDeps(), actor, input.ward);
    return {};
  });
}

export async function panicAction(): Promise<FormState> {
  const actor = await requireActor();
  const returned = await panicLock(getDeps(), actor.user.id);
  revalidatePath('/', 'layout');
  return { ok: `Locked. ${returned} waiting ${returned === 1 ? 'transfer was' : 'transfers were'} returned.` };
}

export async function unlockAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ pin }), form, async (input) => {
    await requestUnlock(getDeps(), actor.user.id, input.pin);
    return {};
  });
}

export async function unlockWardAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ ward: id, pin }), form, async (input) => {
    await unlockAsGuardian(getDeps(), actor, input.ward, input.pin);
    return {};
  });
}

export async function openDisputeAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id, reason: z.enum(['wrong_number', 'scam']), details: text(500) }), form, async (input) => {
    await openDispute(getDeps(), actor.user.id, { transferId: input.id, reason: input.reason, details: input.details });
    return {};
  });
}

export async function answerDisputeAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  const giveBack = form.get('answer') === 'refund';
  return run(z.object({ id, pin: giveBack ? pin : z.string(), reply: text(500) }), form, async (input) => {
    await answerDispute(getDeps(), actor, input.id, giveBack ? { giveBack: true, pin: input.pin } : { giveBack: false, reply: input.reply });
    return {};
  });
}

export async function resolveDisputeAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id, decision: z.enum(['refund', 'dismiss']) }), form, async (input) => {
    await resolveDispute(getDeps(), actor, input.id, input.decision === 'refund');
    return {};
  });
}
