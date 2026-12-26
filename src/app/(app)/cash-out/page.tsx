import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActionForm, AmountField, PhoneField, PinField, Submit } from '../../../components/form.tsx';
import { phonePaymentAction } from '../../../server/actions.ts';
import { requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Cash-out' };

export default async function Page({ searchParams }: { searchParams: Promise<{ phone?: string }> }) {
  const { user } = await requirePageActor();
  if (user.role !== 'user') redirect('/home');
  const { phone } = await searchParams;
  return (
    <>
      <h1 className="text-3xl font-bold">Cash-out</h1>
      <p className="text-dim">Give this to the agent and take cash. The fee is 1%. Cash-out cannot be cancelled.</p>
      <ActionForm action={phonePaymentAction}>
        <input type="hidden" name="kind" value="cash_out" /><input type="hidden" name="idempotencyKey" value={randomUUID()} />
        <PhoneField label="Agent number" defaultValue={typeof phone === 'string' ? phone : ''} />
        <AmountField />
        <PinField />
        <Submit>Cash-out</Submit>
      </ActionForm>
    </>
  );
}
