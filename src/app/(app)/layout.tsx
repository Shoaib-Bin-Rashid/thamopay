import Link from 'next/link';
import type { ReactNode } from 'react';
import { Nav } from '../../components/nav.tsx';
import { logoutAction } from '../../server/actions.ts';
import { requirePageActor } from '../../server/context.ts';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user, deviceTrusted } = await requirePageActor();
  return (
    <>
      <header className="mx-auto flex max-w-md items-center justify-between px-4 pt-4">
        <Link href="/home" className="text-lg font-bold text-brand">MyCash</Link>
        <form action={logoutAction}><button className="min-h-11 px-2 text-sm font-medium text-dim">Sign out</button></form>
      </header>
      <main className="mx-auto grid max-w-md gap-5 px-4 pb-28 pt-2">
        {user.panic_locked_at && (
          <Link href="/safety" className="rounded-2xl bg-bad-soft p-4 font-medium text-bad">Your account is locked. No money can leave. Open Safety to unlock it.</Link>
        )}
        {!deviceTrusted && (
          <p className="rounded-2xl bg-warn-soft p-4 text-sm text-warn">This device is new. For 24 hours, every Send Money waits before it arrives and other payments have a small limit.</p>
        )}
        {children}
      </main>
      <Nav role={user.role} />
    </>
  );
}
