import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'My QR' };

/** The code is a normal link, so any phone camera can open it. No scanner or camera permission needed in the app. */
export default async function Qr() {
  const { user } = await requirePageActor();
  if (user.role !== 'merchant' && user.role !== 'agent') redirect('/home');
  const head = await headers();
  const host = head.get('x-forwarded-host') ?? head.get('host') ?? 'localhost';
  const protocol = head.get('x-forwarded-proto') ?? 'http';
  const link = `${protocol}://${host}/${user.role === 'merchant' ? 'pay' : 'cash-out'}?phone=${user.phone}`;
  const svg = await QRCode.toString(link, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  return (
    <>
      <h1 className="text-3xl font-bold">My QR</h1>
      <section className="card grid justify-items-center gap-4 p-6 text-center">
        <div role="img" aria-label={`QR code for ${user.name}`} className="w-64 overflow-hidden rounded-xl bg-white p-2" dangerouslySetInnerHTML={{ __html: svg }} />
        <div><p className="text-lg font-semibold">{user.name}</p><p className="text-dim">{user.phone}</p></div>
        <p className="text-sm text-dim">Customers scan this with their phone camera. Wait until the payment shows in your activity before you hand anything over.</p>
      </section>
    </>
  );
}
