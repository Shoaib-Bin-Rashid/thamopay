import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActionForm, AmountField, PhoneField, PinField, Submit } from '../../../components/form.tsx';
import { phonePaymentAction } from '../../../server/actions.ts';
import { requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Pay shop' };

export default async function Page({ searchParams }: { searchParams: Promise<{ phone?: string }> }) {
  const { user } = await requirePageActor();
  if (user.role !== 'user') redirect('/home');
  const { phone } = await searchParams;
  return (
    <>
      <h1 className="text-3xl font-bold">Pay shop</h1>
      <p className="text-dim">Scan the QR code of the shop with your phone camera, or type its number. No fee.</p>
      <ActionForm action={phonePaymentAction}>
        <input type="hidden" name="kind" value="payment" /><input type="hidden" name="idempotencyKey" value={randomUUID()} />
        <PhoneField label="Shop number" defaultValue={typeof phone === 'string' ? phone : ''} />
        <AmountField />
        <PinField />
        <Submit>Pay shop</Submit>
      </ActionForm>
    </>
  );
}
