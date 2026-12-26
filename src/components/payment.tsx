import { randomUUID } from 'node:crypto';
import type { ReactNode } from 'react';
import type { Actor } from '../core/auth.ts';
import type { User } from '../core/db.ts';
import { AppError } from '../core/errors.ts';
import { formatTaka, parseTaka } from '../core/money.ts';
import { previewPayment } from '../core/transfers.ts';
import { phonePaymentAction } from '../server/actions.ts';
import { getDeps } from '../server/context.ts';
import { ActionForm, AmountField, Field, PhoneField, PinField, Submit } from './form.tsx';
import { RequestKey } from './request-key.tsx';

export type Query = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value.trim().slice(0, 20) : '');

/** Reads phone and amount from the address, and checks them when both are there. */
export async function readPayment<T>(searchParams: Query, check: (phone: string, amount: number) => Promise<T>) {
  const query = await searchParams;
  const [phone, amountText] = [one(query.phone), one(query.amount)];
  const amount = parseTaka(amountText);
  let [error, preview]: [string, T | null] = ['', null];
  if (phone && 'amount' in query) {
    if (!/^01[3-9]\d{8}$/.test(phone)) error = 'Enter an 11-digit mobile number, like 01712345678.';
    else if (amount === null) error = 'Enter an amount in taka, like 500 or 500.50.';
    else {
      try { preview = await check(phone, amount); } catch (e) {
        if (!(e instanceof AppError)) throw e;
        error = e.message;
      }
    }
  }
  return { phone, amountText, amount: amount ?? 0, error, preview };
}

export function Step({ label, phone, amountText, error }: { label: string; phone: string; amountText: string; error: string }) {
  return (
    <form className="grid gap-4">
      <PhoneField label={label} defaultValue={phone} />
      <AmountField defaultValue={amountText} />
      {error && <p role="alert" className="text-sm font-medium text-bad">{error}</p>}
      <button className="btn-main">Next</button>
    </form>
  );
}

export function Payee({ amount, name, phone, children }: { amount: number; name: string; phone: string; children?: ReactNode }) {
  return (
    <section className="card grid gap-1 p-6 text-center">
      <p className="text-4xl font-bold tabular-nums tracking-tight">{formatTaka(amount)}</p>
      <p>to <strong>{name}</strong></p>
      <p className="text-dim">{phone}</p>
      {children}
    </section>
  );
}

/** Pay a shop, cash-out, cash-in and Delivery Pay: first who and how much, then the name to check, then the PIN. */
export async function PaymentPage({ actor, searchParams, kind, role, title, intro, label, button, warning, children }: {
  actor: Actor; searchParams: Query; kind: 'payment' | 'cash_out' | 'cash_in' | 'delivery'; role: User['role'];
  title: string; intro: string; label: string; button: string; warning: string; children?: ReactNode;
}) {
  const { preview, ...step } = await readPayment(searchParams, (phone, amount) => previewPayment(getDeps(), actor, phone, role, kind, amount));
  if (!preview) return <><h1 className="title">{title}</h1><p className="text-dim">{intro}</p><Step label={label} {...step} />{children}</>;
  return (
    <>
      <h1 className="title">Check before you pay</h1>
      <Payee amount={step.amount} name={preview.name} phone={step.phone}>{preview.fee > 0 && <p className="text-dim">Fee: {formatTaka(preview.fee)}</p>}</Payee>
      <p className="rounded-2xl bg-warn-soft p-4 text-sm text-warn">{warning}</p>
      <ActionForm action={phonePaymentAction}>
        <input type="hidden" name="kind" value={kind} /><RequestKey initial={randomUUID()} />
        <input type="hidden" name="phone" value={step.phone} /><input type="hidden" name="amount" value={step.amountText} />
        {kind === 'delivery' && <Field label="What did you order?" name="note" maxLength={120} placeholder="Blue saree, size M" />}
        <PinField />
        <div className="grid grid-cols-2 gap-3"><a href="?" className="btn-soft">Change</a><Submit>{button}</Submit></div>
      </ActionForm>
    </>
  );
}
