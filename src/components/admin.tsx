import { randomUUID } from 'node:crypto';
import type { User } from '../core/db.ts';
import { checkLedger } from '../core/ledger.ts';
import { formatTaka } from '../core/money.ts';
import { getAdminData } from '../core/queries.ts';
import { decideDeliveryAction, phonePaymentAction, resolveDisputeAction } from '../server/actions.ts';
import { getDeps } from '../server/context.ts';
import { ActionForm, AmountField, PhoneField, PinField, Submit } from './form.tsx';
import { RequestKey } from './request-key.tsx';
import { formatTime } from './transfer.tsx';

export async function Admin({ user }: { user: User }) {
  const [data, health] = await Promise.all([getAdminData(getDeps(), user), checkLedger(getDeps())]);
  const checks = [
    { label: 'Sum of all accounts', value: health.total },
    { label: 'Accounts that differ from their history', value: health.driftedAccounts },
    { label: 'Entries that do not balance', value: health.unbalancedEntries },
    { label: 'Held money without a reason', value: health.heldMismatch },
  ];
  const healthy = checks.every((check) => check.value === 0);
  const totals = [
    ['Accounts', String(data.totals.users)], ['Demo money issued', formatTaka(data.totals.issued)],
    ['Held or frozen', formatTaka(data.totals.held)], ['Fees earned', formatTaka(data.totals.fees)],
  ];
  return (
    <>
      <h1 className="title">Admin</h1>
      <section className={`rounded-2xl p-4 ${healthy ? 'bg-brand text-on-brand' : 'bg-bad-soft text-bad'}`}>
        <h2 className="text-lg font-semibold">{healthy ? 'Ledger is balanced' : 'Ledger problem found'}</h2>
        <dl className="mt-2 grid gap-1 text-sm">{checks.map((c) => <div key={c.label} className="flex justify-between"><dt>{c.label}</dt><dd className="tabular-nums">{c.value}</dd></div>)}</dl>
      </section>
      <dl className="grid grid-cols-2 gap-3">{totals.map(([label, value]) => <div key={label} className="card"><dt className="text-sm text-dim">{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd></div>)}</dl>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Disputes to decide</h2>
        {data.disputes.length === 0 && <p className="text-dim">No open disputes.</p>}
        {data.disputes.map((d) => (
          <article key={d.id} className="card grid gap-2">
            <p><strong>{d.opener_name}</strong> against <strong>{d.against_name}</strong>, {formatTaka(d.amount_minor)} ({formatTaka(d.frozen_minor)} frozen)</p>
            <p className="text-sm text-dim">{d.reason === 'scam' ? 'Scam' : 'Wrong number'}, {formatTime(d.created_at)}, {d.state === 'open' ? 'no answer yet' : 'recipient objects'}</p>
            {d.details && <p className="text-sm">Sender: {d.details}</p>}
            {d.reply && <p className="text-sm">Recipient: {d.reply}</p>}
            <ActionForm action={resolveDisputeAction} className="grid gap-2">
              <input type="hidden" name="id" value={d.id} />
              <div className="grid grid-cols-2 gap-3">
                <Submit name="decision" value="dismiss" className="btn-soft">Dismiss</Submit>
                <Submit name="decision" value="refund">Refund sender</Submit>
              </div>
            </ActionForm>
          </article>
        ))}
      </section>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Delivery problems to decide</h2>
        {data.problems.length === 0 && <p className="text-dim">No delivery problems.</p>}
        {data.problems.map((t) => (
          <article key={t.id} className="card grid gap-2">
            <p><strong>{t.sender_name}</strong> bought from <strong>{t.recipient_name}</strong>, {formatTaka(t.amount_minor)}: {t.note}</p>
            <p className="text-sm">Buyer: {t.problem}</p>
            <p className="text-sm text-dim">Tracking: {t.tracking || 'none'}</p>
            <ActionForm action={decideDeliveryAction} className="grid gap-2">
              <input type="hidden" name="id" value={t.id} />
              <div className="grid grid-cols-2 gap-3">
                <Submit name="decision" value="pay" className="btn-soft">Pay the shop</Submit>
                <Submit name="decision" value="refund">Refund buyer</Submit>
              </div>
            </ActionForm>
          </article>
        ))}
      </section>

      <section className="card grid gap-3">
        <h2 className="text-lg font-semibold">Issue demo money to an agent</h2>
        <ActionForm action={phonePaymentAction}>
          <input type="hidden" name="kind" value="issue" /><RequestKey initial={randomUUID()} />
          <PhoneField label="Agent number" /><AmountField /><PinField /><Submit>Issue</Submit>
        </ActionForm>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Latest events</h2>
        <ul className="divide-y divide-line text-sm">{data.events.map((e) => <li key={e.id} className="flex justify-between gap-3 py-2"><span>{e.name ?? 'System'}: {e.action.replaceAll(/[._]/g, ' ')}</span><span className="shrink-0 text-dim">{formatTime(e.created_at)}</span></li>)}</ul>
      </section>
    </>
  );
}
