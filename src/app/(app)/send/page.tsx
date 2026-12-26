import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActionForm, AmountField, Field, PhoneField, PinField, Submit } from '../../../components/form.tsx';
import { AppError } from '../../../core/errors.ts';
import { formatTaka, parseTaka } from '../../../core/money.ts';
import { previewSend, type SendPreview } from '../../../core/transfers.ts';
import { sendAction } from '../../../server/actions.ts';
import { getDeps, requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Send Money' };

export default async function Send({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePageActor();
  if (actor.user.role !== 'user') redirect('/home');
  const query = await searchParams;
  const phone = typeof query.phone === 'string' ? query.phone.trim() : '';
  const amountText = typeof query.amount === 'string' ? query.amount : '';
  const amount = parseTaka(amountText);

  let error = '';
  let preview: SendPreview | null = null;
  if (phone && amount === null) error = 'Enter an amount in taka, like 500 or 500.50.';
  else if (phone && amount !== null) {
    try {
      preview = await previewSend(getDeps(), actor, phone, amount);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      error = e.message;
    }
  }

  if (!preview || amount === null) {
    return (
      <>
        <h1 className="text-3xl font-bold">Send Money</h1>
        <form className="grid gap-4">
          <PhoneField label="Send to" defaultValue={phone} />
          <AmountField defaultValue={amountText} />
          {error && <p role="alert" className="text-sm font-medium text-bad">{error}</p>}
          <button className="btn-main">Next</button>
        </form>
      </>
    );
  }

  const wait = preview.needsGuardian || preview.holdMinutes > 0;
  return (
    <>
      <h1 className="text-3xl font-bold">Check before you send</h1>
      <section className="card grid gap-1">
        <p className="text-sm text-dim">You are sending</p>
        <p className="text-3xl font-bold tabular-nums">{formatTaka(amount)}</p>
        <p>to <strong>{preview.recipientName}</strong>, {phone}</p>
      </section>
      <section className={`grid gap-2 rounded-2xl p-4 ${wait ? 'bg-warn-soft text-warn' : 'bg-soft'}`} data-testid="risk">
        <h2 className="font-semibold">
          {preview.needsGuardian ? 'Your trusted person has to approve this' : preview.holdMinutes > 0 ? `This will wait ${preview.holdMinutes} ${preview.holdMinutes === 1 ? "minute" : "minutes"}` : 'This will arrive at once'}
        </h2>
        {preview.reasons.length > 0 && <ul className="grid list-disc gap-1 pl-5 text-sm">{preview.reasons.map((r) => <li key={r.code}>{r.text}</li>)}</ul>}
        {wait
          ? <p className="text-sm">You can cancel until it completes. If someone on the phone is telling you to send this, stop and call a person you know.</p>
          : <p className="text-sm">Check the number. You cannot cancel after sending.</p>}
      </section>
      <ActionForm action={sendAction}>
        <input type="hidden" name="phone" value={phone} /><input type="hidden" name="amount" value={amountText} />
        <input type="hidden" name="idempotencyKey" value={randomUUID()} />
        <Field label="Note" name="note" maxLength={120} optional />
        <PinField />
        <div className="grid grid-cols-2 gap-3"><a href="/send" className="btn-soft">Change</a><Submit>Send</Submit></div>
      </ActionForm>
    </>
  );
}
