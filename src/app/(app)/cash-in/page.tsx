import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActionForm, AmountField, PhoneField, PinField, Submit } from '../../../components/form.tsx';
import { phonePaymentAction } from '../../../server/actions.ts';
import { requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Cash-in' };

export default async function Page({ searchParams }: { searchParams: Promise<{ phone?: string }> }) {
  const { user } = await requirePageActor();
  if (user.role !== 'agent') redirect('/home');
  const { phone } = await searchParams;
  return (
    <>
      <h1 className="text-3xl font-bold">Cash-in</h1>
      <p className="text-dim">Take the cash first, then add the same amount to the wallet of the customer.</p>
      <ActionForm action={phonePaymentAction}>
        <input type="hidden" name="kind" value="cash_in" /><input type="hidden" name="idempotencyKey" value={randomUUID()} />
        <PhoneField label="Customer number" defaultValue={typeof phone === 'string' ? phone : ''} />
        <AmountField />
        <PinField />
        <Submit>Cash-in</Submit>
      </ActionForm>
    </>
  );
}
