import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PaymentPage, type Query } from '../../../components/payment.tsx';
import { requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Cash-in' };

export default async function Page({ searchParams }: { searchParams: Query }) {
  const actor = await requirePageActor();
  if (actor.user.role !== 'agent') redirect('/home');
  return (
    <PaymentPage actor={actor} searchParams={searchParams} kind="cash_in" role="user" title="Cash-in" label="Customer number" button="Cash-in"
      intro="Take the cash first, then add the same amount to the wallet of the customer."
      warning="Ask the customer for their name and compare it. Cash-in cannot be cancelled." />
  );
}
