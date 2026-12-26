import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PaymentPage, type Query } from '../../../components/payment.tsx';
import { requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Pay shop' };

export default async function Page({ searchParams }: { searchParams: Query }) {
  const actor = await requirePageActor();
  if (actor.user.role !== 'user') redirect('/home');
  return (
    <PaymentPage actor={actor} searchParams={searchParams} kind="payment" role="merchant" title="Pay shop" label="Shop number" button="Pay shop"
      intro="Scan the QR code of the shop with your phone camera, or type its number. No fee."
      warning="Is this the shop you are standing in? A shop payment arrives at once and cannot be cancelled.">
      <p className="card text-sm">Buying online? <Link href="/delivery" className="font-semibold text-brand">Use Delivery Pay</Link>, so the shop gets the money only after your parcel arrives.</p>
    </PaymentPage>
  );
}
