import type { Metadata } from 'next';
import Link from 'next/link';
import { Admin } from '../../../components/admin.tsx';
import { ActionForm, Field, PinField, Submit } from '../../../components/form.tsx';
import { Icon, type IconName } from '../../../components/icons.tsx';
import { AutoRefresh, Countdown } from '../../../components/live.tsx';
import { TransferRow } from '../../../components/transfer.tsx';
import { formatTaka } from '../../../core/money.ts';
import { getOverview, listApprovals, listDisputesAgainst, listTransfers } from '../../../core/queries.ts';
import { answerDisputeAction, decideAction } from '../../../server/actions.ts';
import { getDeps, requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Home' };

const ACTIONS: Record<'user' | 'agent' | 'merchant', { href: string; label: string; icon: IconName }[]> = {
  user: [
    { href: '/send', label: 'Send Money', icon: 'send' }, { href: '/cash-out', label: 'Cash-out', icon: 'cash' },
    { href: '/pay', label: 'Pay shop', icon: 'shop' }, { href: '/delivery', label: 'Delivery Pay', icon: 'box' },
    { href: '/bill', label: 'Pay bill', icon: 'bill' }, { href: '/savings', label: 'Savings', icon: 'save' },
  ],
  agent: [{ href: '/cash-in', label: 'Cash-in', icon: 'cash' }, { href: '/qr', label: 'My QR', icon: 'qr' }],
  merchant: [{ href: '/qr', label: 'My QR', icon: 'qr' }, { href: '/activity', label: 'Orders', icon: 'box' }, { href: '/cash-out', label: 'Cash-out', icon: 'cash' }],
};

export default async function Home() {
  const { user } = await requirePageActor();
  const deps = getDeps();
  if (user.role === 'admin') return <Admin user={user} />;
  const [overview, recent, approvals, disputes] = await Promise.all([
    getOverview(deps, user.id), listTransfers(deps, user.id, 5), listApprovals(deps, user.id), listDisputesAgainst(deps, user.id),
  ]);
  const extra = [
    { label: 'Savings', value: overview.saved },
    { label: 'Waiting to leave', value: overview.reserved },
    { label: 'On the way to you, not yours yet', value: overview.incoming },
    { label: 'Frozen by a report', value: overview.frozen },
  ].filter((row) => row.value > 0);

  return (
    <>
      <AutoRefresh />
      <section className="hero rounded-3xl p-6 text-on-brand shadow-lg">
        <p className="font-medium">{user.name}</p>
        <h1 className="mt-3 text-sm">Available balance</h1>
        <p className="text-5xl font-bold tabular-nums tracking-tight" data-testid="balance">{formatTaka(overview.available)}</p>
        {extra.length > 0 && (
          <dl className="mt-4 grid gap-1 border-t border-on-brand/25 pt-3 text-sm">
            {extra.map((row) => <div key={row.label} className="flex justify-between gap-4"><dt>{row.label}</dt><dd className="shrink-0 font-semibold tabular-nums">{formatTaka(row.value)}</dd></div>)}
          </dl>
        )}
      </section>

      {approvals.map((t) => (
        <section key={t.id} className="card grid gap-3 border-warn">
          <h2 className="text-lg font-semibold">{t.sender_name} needs your approval</h2>
          <p>Send <strong>{formatTaka(t.amount_minor)}</strong> to <strong>{t.recipient_name}</strong> ({t.recipient_phone}){t.note && <>, note: "{t.note}"</>}</p>
          {t.risk_reasons.length > 0 && (
            <ul className="grid gap-1 rounded-xl bg-warn-soft p-3 text-sm text-warn">
              {t.risk_reasons.map((r) => <li key={r.code}>{r.text.replace(/^You have/, 'They have').replace('you usually send', 'they usually send').replace('your balance', 'their balance')}</li>)}
            </ul>
          )}
          <p className="text-sm text-dim">Call them before you approve. This request ends in <Countdown until={t.expires_at!.toISOString()} />.</p>
          <ActionForm action={decideAction}>
            <input type="hidden" name="id" value={t.id} />
            <PinField hint="Only needed to approve." />
            <div className="grid grid-cols-2 gap-3">
              <Submit name="decision" value="reject" className="btn-bad">Reject</Submit>
              <Submit name="decision" value="approve">Approve</Submit>
            </div>
          </ActionForm>
        </section>
      ))}

      {disputes.map((d) => (
        <section key={d.id} className="card grid gap-3 border-warn">
          <h2 className="text-lg font-semibold">{d.opener_name} reported a transfer</h2>
          <p>They sent you {formatTaka(d.amount_minor)} and say it was {d.reason === 'scam' ? 'a scam' : 'sent to the wrong number'}. {formatTaka(d.frozen_minor)} is frozen until this is settled. Giving it back returns the full amount.</p>
          {d.state === 'contested' ? <p className="text-sm text-dim">You objected. An admin will decide.</p> : (
            <ActionForm action={answerDisputeAction}>
              <input type="hidden" name="id" value={d.id} />
              <Field label="Your side" name="reply" maxLength={500} optional />
              <Submit name="answer" value="contest" className="btn-soft">Object</Submit>
            </ActionForm>
          )}
          {d.state === 'open' && (
            <ActionForm action={answerDisputeAction}>
              <input type="hidden" name="id" value={d.id} /><PinField /><Submit name="answer" value="refund">Give it back</Submit>
            </ActionForm>
          )}
        </section>
      ))}

      <nav aria-label="Actions" className="grid grid-cols-3 gap-3">
        {ACTIONS[user.role].map((action) => (
          <Link key={action.href} href={action.href} className="card flex flex-col items-center gap-2 px-1 text-center text-sm font-medium">
            <span className="grid size-12 place-items-center rounded-2xl bg-brand-soft text-brand"><Icon name={action.icon} /></span>{action.label}
          </Link>
        ))}
      </nav>

      <section>
        <div className="flex items-baseline justify-between"><h2 className="text-lg font-semibold">Recent activity</h2><Link href="/activity" className="text-sm font-semibold text-brand">See all</Link></div>
        {recent.length === 0 ? <p className="py-4 text-dim">Nothing yet. An agent can add money to your number, {user.phone}.</p>
          : <ul className="divide-y divide-line">{recent.map((t) => <TransferRow key={t.id} t={t} me={user.id} />)}</ul>}
      </section>
    </>
  );
}
