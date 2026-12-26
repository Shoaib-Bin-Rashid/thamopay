import type { Metadata } from 'next';
import Link from 'next/link';
import { TransferRow } from '../../../components/transfer.tsx';
import { formatTaka } from '../../../core/money.ts';
import { getMonth, listTransfers } from '../../../core/queries.ts';
import { getDeps, requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Activity' };
const SIZE = 20;

export default async function Activity({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user } = await requirePageActor();
  const page = Math.min(1000, Math.max(1, Math.trunc(Number((await searchParams).page)) || 1));
  const [rows, month] = await Promise.all([listTransfers(getDeps(), user.id, SIZE + 1, (page - 1) * SIZE), getMonth(getDeps(), user.id)]);
  return (
    <>
      <div className="flex items-center justify-between"><h1 className="title">Activity</h1><a href="/activity/statement" download className="btn-soft">Statement</a></div>
      {user.role !== 'admin' && (
        <dl className="grid grid-cols-2 gap-3">
          <div className="card"><dt className="text-sm text-dim">In this month</dt><dd className="text-lg font-semibold tabular-nums text-brand">{formatTaka(month.received)}</dd></div>
          <div className="card"><dt className="text-sm text-dim">Out this month</dt><dd className="text-lg font-semibold tabular-nums">{formatTaka(month.spent)}</dd></div>
        </dl>
      )}
      {rows.length === 0 ? <p className="text-dim">Nothing here yet.</p>
        : <ul className="divide-y divide-line">{rows.slice(0, SIZE).map((t) => <TransferRow key={t.id} t={t} me={user.id} />)}</ul>}
      <div className="flex justify-between">
        {page > 1 ? <Link className="btn-soft" href={`/activity?page=${page - 1}`}>Newer</Link> : <span />}
        {rows.length > SIZE && <Link className="btn-soft" href={`/activity?page=${page + 1}`}>Older</Link>}
      </div>
    </>
  );
}
