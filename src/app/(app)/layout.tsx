import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon } from '../../components/icons.tsx';
import { Logo } from '../../components/logo.tsx';
import { Nav } from '../../components/nav.tsx';
import { countUnread } from '../../core/queries.ts';
import { logoutAction } from '../../server/actions.ts';
import { getDeps, requirePageActor } from '../../server/context.ts';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user, deviceTrusted } = await requirePageActor();
  const unread = await countUnread(getDeps(), user.id);
  return (
    <>
      <header className="mx-auto flex max-w-md items-center justify-between px-4 pt-4">
        <Link href="/home"><Logo /></Link>
        <div className="flex items-center gap-1">
        <Link href="/alerts" aria-label={unread ? `Alerts, ${unread} new` : 'Alerts'} className="relative grid size-11 place-items-center text-dim">
          <Icon name="bell" />
          {unread > 0 && <span className="absolute right-1 top-1 grid min-w-5 place-items-center rounded-full bg-bad px-1 text-xs font-bold text-page">{Math.min(unread, 99)}</span>}
        </Link>
        <form action={logoutAction}><button className="min-h-11 px-2 text-sm font-medium text-dim">Sign out</button></form>
        </div>
      </header>
      <main className="mx-auto grid max-w-md gap-5 px-4 pb-28 pt-2">
        {user.panic_locked_at && (
          <Link href="/safety" className="rounded-2xl bg-bad-soft p-4 font-medium text-bad">Your account is locked. No money can leave. Open Safety to unlock it.</Link>
        )}
        {!deviceTrusted && (
          <p className="rounded-2xl bg-warn-soft p-4 text-sm text-warn">This device is new. Every Send Money from here waits 24 hours and other payments have a small limit. Approve it in Safety on your old device to remove this.</p>
        )}
        {children}
      </main>
      <Nav role={user.role} />
    </>
  );
}
