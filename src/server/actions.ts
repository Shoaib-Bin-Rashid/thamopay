'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import * as auth from '../core/auth.ts';
import { answerDispute, openDispute, resolveDispute } from '../core/disputes.ts';
import { AppError } from '../core/errors.ts';
import { acceptGuardian, inviteGuardian, removeGuardian } from '../core/guardians.ts';
import { parseTaka } from '../core/money.ts';
import { panicLock, requestUnlock, unlockAsGuardian } from '../core/panic.ts';
import { BILLERS, cancelSend, cashIn, cashOut, decideAsGuardian, issueToAgent, payBill, payMerchant, sendMoney } from '../core/transfers.ts';
import { cookieOptions, DEVICE_COOKIE, getDeps, isDemo, requireActor, SESSION_COOKIE } from './context.ts';
import { DEMO, DEMO_DEVICE, DEMO_PIN } from './demo.ts';

export type FormState = { error?: string; ok?: string };

const phone = z.string().trim().regex(/^01[3-9]\d{8}$/, 'Enter an 11-digit mobile number, like 01712345678.');
const pin = z.string().regex(/^\d{5}$/, 'Your PIN has 5 digits.');
const id = z.uuid();
const amount = z.string().transform((value, ctx) => {
  const minor = parseTaka(value);
  if (minor === null) ctx.addIssue({ code: 'custom', message: 'Enter an amount in taka, like 500 or 500.50.' });
  return minor ?? z.NEVER;
});
const text = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`).default('');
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

async function startSession(phoneNumber: string, pinCode: string, device: string): Promise<string> {
  const token = await auth.login(getDeps(), phoneNumber, pinCode, device);
  (await cookies()).set(SESSION_COOKIE, token, { ...cookieOptions, maxAge: getDeps().policy.sessionMs / 1000 });
  return '/home';
}

export async function registerAction(_: FormState, form: FormData): Promise<FormState> {
  const name = z.string().trim().min(2, 'Enter your name.').max(60);
  return run(z.object({ phone, name, pin }), form, async (input) => {
    const device = await deviceToken();
    await auth.register(getDeps(), input, device);
    return startSession(input.phone, input.pin, device);
  });
}

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  return run(z.object({ phone, pin }), form, async (input) => startSession(input.phone, input.pin, await deviceToken()));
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
    const session = (await cookies()).get(SESSION_COOKIE)!.value;
    await auth.changePin(getDeps(), actor.user.id, input.pin, input.newPin, session);
    return { ok: 'PIN changed. Other devices were signed out.' };
  });
}

// Money --------------------------------------------------------------------

export async function sendAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ ...money, phone, note: text(120) }), form,
    async (input) => `/activity/${(await sendMoney(getDeps(), actor, input)).id}`);
}

const PHONE_PAYMENTS = { cash_in: cashIn, cash_out: cashOut, payment: payMerchant, issue: issueToAgent };

export async function phonePaymentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ ...money, phone, kind: z.enum(['cash_in', 'cash_out', 'payment', 'issue']) }), form,
    async ({ kind, ...input }) => `/activity/${(await PHONE_PAYMENTS[kind](getDeps(), actor, input)).id}`);
}

export async function billAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  const reference = z.string().trim().min(3, 'Enter the customer number from your bill.').max(40);
  return run(z.object({ ...money, biller: z.enum(BILLERS), reference }), form,
    async (input) => `/activity/${(await payBill(getDeps(), actor, input)).id}`);
}

export async function cancelAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id }), form, async (input) => {
    await cancelSend(getDeps(), actor.user.id, input.id);
    return { ok: 'Cancelled. The money is back in your balance.' };
  });
}

// Protection ---------------------------------------------------------------

export async function decideAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ id, pin, decision: z.enum(['approve', 'reject']) }), form, async (input) => {
    await decideAsGuardian(getDeps(), actor.user.id, input.id, input.decision === 'approve', input.pin);
    return { ok: input.decision === 'approve' ? 'Approved.' : 'Rejected. The money went back.' };
  });
}

export async function inviteGuardianAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ phone, pin, threshold: amount }), form, async (input) => {
    await inviteGuardian(getDeps(), actor.user.id, input);
    return { ok: 'Invitation sent.' };
  });
}

export async function guardianLinkAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return run(z.object({ ward: id, action: z.enum(['accept', 'remove']) }), form, async (input) => {
    if (input.action === 'accept') await acceptGuardian(getDeps(), actor.user.id, input.ward);
    else await removeGuardian(getDeps(), actor.user.id, input.ward);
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
    await unlockAsGuardian(getDeps(), actor.user.id, input.ward, input.pin);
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
  return run(z.object({ id, answer: z.enum(['refund', 'contest']), reply: text(500) }), form, async (input) => {
    await answerDispute(getDeps(), actor.user.id, input.id, input.answer === 'refund', input.reply);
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
