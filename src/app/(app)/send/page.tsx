import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActionForm, Field, PinField, Submit } from '../../../components/form.tsx';
import { Payee, readPayment, Step, type Query } from '../../../components/payment.tsx';
import { RequestKey } from '../../../components/request-key.tsx';
import { previewSend } from '../../../core/transfers.ts';
import { sendAction } from '../../../server/actions.ts';
import { getDeps, requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Send Money' };

const waitText = (minutes: number) => (minutes >= 120 ? `${Math.round(minutes / 60)} hours` : minutes === 1 ? '1 minute' : `${minutes} minutes`);

export default async function Send({ searchParams }: { searchParams: Query }) {
  const actor = await requirePageActor();
  if (actor.user.role !== 'user') redirect('/home');
  const { preview, amount, ...step } = await readPayment(searchParams, (phone, minor) => previewSend(getDeps(), actor, phone, minor));
  if (!preview) return <><h1 className="title">Send Money</h1><Step label="Send to" {...step} /></>;

  const wait = preview.needsGuardian || preview.holdMinutes > 0;
  return (
    <>
      <h1 className="title">Check before you send</h1>
      <Payee amount={amount} name={preview.recipientName} phone={step.phone} />
      <section className={`grid gap-2 rounded-2xl p-4 ${wait ? 'bg-warn-soft text-warn' : 'bg-soft'}`} data-testid="risk">
        <h2 className="font-semibold">
          {preview.needsGuardian ? 'Your trusted person has to approve this' : preview.holdMinutes > 0 ? `This will wait ${waitText(preview.holdMinutes)}` : 'This will arrive at once'}
        </h2>
        {preview.reasons.length > 0 && <ul className="grid list-disc gap-1 pl-5 text-sm">{preview.reasons.map((r) => <li key={r.code}>{r.text}</li>)}</ul>}
        {wait
          ? <p className="text-sm">You can cancel until it completes. If someone on the phone is telling you to send this, stop and call a person you know.</p>
          : <p className="text-sm">Check the number. You cannot cancel after sending.</p>}
      </section>
      <ActionForm action={sendAction}>
        <input type="hidden" name="phone" value={step.phone} /><input type="hidden" name="amount" value={step.amountText} />
        <RequestKey initial={randomUUID()} />
        <Field label="Note" name="note" maxLength={120} optional />
        <PinField />
        <div className="grid grid-cols-2 gap-3"><a href="/send" className="btn-soft">Change</a><Submit>Send</Submit></div>
      </ActionForm>
    </>
  );
}
