import type { Metadata } from 'next';
import Link from 'next/link';
import { formatTime } from '../../../components/transfer.tsx';
import { listAlerts } from '../../../core/queries.ts';
import { readAlertsAction } from '../../../server/actions.ts';
import { getDeps, requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Alerts' };

export default async function Alerts() {
  const { user } = await requirePageActor();
  const alerts = await listAlerts(getDeps(), user.id);
  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="title">Alerts</h1>
        {alerts.some((alert) => !alert.read_at) && <form action={readAlertsAction}><button className="btn-soft">Mark all as read</button></form>}
      </div>
      {alerts.length === 0 && <p className="text-dim">Nothing here yet.</p>}
      <ul className="grid gap-2">
        {alerts.map((alert) => (
          <li key={alert.id}>
            <Link href={alert.link} className={`card block ${alert.read_at ? '' : 'border-brand'}`}>
              <span className={alert.read_at ? '' : 'font-semibold'}>{alert.message}</span>
              <span className="block text-sm text-dim">{formatTime(alert.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
