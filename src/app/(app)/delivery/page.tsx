import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PaymentPage, type Query } from '../../../components/payment.tsx';
import { requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Delivery Pay' };
const STEPS = ['You pay now. ThamoPay keeps the money.', 'The shop has 3 days to ship, or you get it back.', 'You check the parcel, then the shop is paid.', 'Something wrong? Stop the payment and an admin decides.'];

export default async function Page({ searchParams }: { searchParams: Query }) {
  const actor = await requirePageActor();
  if (actor.user.role !== 'user') redirect('/home');
  return (
    <PaymentPage actor={actor} searchParams={searchParams} kind="delivery" role="merchant" title="Delivery Pay" label="Shop number" button="Pay safely"
      intro="For online orders from a shop you do not know. No advance payment that can disappear."
      warning="The shop sees that the money is reserved, but gets it only after you confirm the parcel, or 7 days after shipping.">
      <ol className="card grid list-decimal gap-2 pl-8 text-sm">{STEPS.map((step) => <li key={step}>{step}</li>)}</ol>
    </PaymentPage>
  );
}
