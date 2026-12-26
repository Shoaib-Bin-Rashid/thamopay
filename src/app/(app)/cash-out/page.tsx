import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PaymentPage, type Query } from '../../../components/payment.tsx';
import { requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Cash-out' };

export default async function Page({ searchParams }: { searchParams: Query }) {
  const actor = await requirePageActor();
  if (actor.user.role !== 'user' && actor.user.role !== 'merchant') redirect('/home');
  return (
    <PaymentPage actor={actor} searchParams={searchParams} kind="cash_out" role="agent" title="Cash-out" label="Agent number" button="Cash-out"
      intro="Give this to the agent and take cash. The fee is 1%."
      warning="Do this only when you stand in front of this agent. Cash-out cannot be cancelled." />
  );
}
