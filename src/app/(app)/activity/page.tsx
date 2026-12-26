import type { Metadata } from 'next';
import Link from 'next/link';
import { TransferRow } from '../../../components/transfer.tsx';
import { listTransfers } from '../../../core/queries.ts';
import { getDeps, requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Activity' };
const SIZE = 20;

export default async function Activity({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user } = await requirePageActor();
  const page = Math.min(1000, Math.max(1, Math.trunc(Number((await searchParams).page)) || 1));
  const rows = await listTransfers(getDeps(), user.id, SIZE + 1, (page - 1) * SIZE);
  return (
    <>
      <h1 className="text-3xl font-bold">Activity</h1>
      {rows.length === 0 ? <p className="text-dim">Nothing here yet.</p>
        : <ul className="divide-y divide-line">{rows.slice(0, SIZE).map((t) => <TransferRow key={t.id} t={t} me={user.id} />)}</ul>}
      <div className="flex justify-between">
        {page > 1 ? <Link className="btn-soft" href={`/activity?page=${page - 1}`}>Newer</Link> : <span />}
        {rows.length > SIZE && <Link className="btn-soft" href={`/activity?page=${page + 1}`}>Older</Link>}
      </div>
    </>
  );
}
