import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActionForm, AmountField, PinField, Submit } from '../../../components/form.tsx';
import { RequestKey } from '../../../components/request-key.tsx';
import { formatTaka } from '../../../core/money.ts';
import { getOverview } from '../../../core/queries.ts';
import { savingsAction } from '../../../server/actions.ts';
import { getDeps, requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Savings' };

export default async function Savings() {
  const { user } = await requirePageActor();
  if (user.role !== 'user') redirect('/home');
  const { saved, available } = await getOverview(getDeps(), user.id);
  return (
    <>
      <h1 className="title">Savings</h1>
      <section className="card grid gap-1 p-6">
        <p className="text-sm text-dim">Locked away</p>
        <p className="text-4xl font-bold tabular-nums tracking-tight" data-testid="saved">{formatTaka(saved)}</p>
        <p className="text-sm text-dim">Taking money out needs 24 hours and you can cancel it. Nobody can rush you, not even with your PIN.</p>
      </section>
      <section className="card grid gap-3">
        <h2 className="text-lg font-semibold">Put money away</h2>
        <ActionForm action={savingsAction}>
          <input type="hidden" name="direction" value="in" /><RequestKey initial={randomUUID()} />
          <AmountField hint={`You have ${formatTaka(available)} available.`} /><Submit>Move to savings</Submit>
        </ActionForm>
      </section>
      {saved > 0 && (
        <section className="card grid gap-3">
          <h2 className="text-lg font-semibold">Take money out</h2>
          <ActionForm action={savingsAction}>
            <input type="hidden" name="direction" value="out" /><RequestKey initial={randomUUID()} />
            <AmountField label="Amount to take out" /><PinField /><Submit className="btn-soft">Take out in 24 hours</Submit>
          </ActionForm>
        </section>
      )}
    </>
  );
}
