import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ActionForm, Field, Submit } from '../../../../components/form.tsx';
import { AutoRefresh, Countdown } from '../../../../components/live.tsx';
import { describe, formatTime, STATE_LABEL } from '../../../../components/transfer.tsx';
import { formatTaka } from '../../../../core/money.ts';
import { getDisputeFor, getTransfer } from '../../../../core/queries.ts';
import { cancelAction, openDisputeAction } from '../../../../server/actions.ts';
import { getDeps, requirePageActor } from '../../../../server/context.ts';

export const metadata: Metadata = { title: 'Transaction' };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DISPUTE_TEXT = {
  open: 'Waiting for the recipient to answer.', contested: 'The recipient objects. An admin will decide.',
  refunded: 'Closed. The frozen money went back to the sender.', dismissed: 'Closed. The money stayed with the recipient.',
};

export default async function TransferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requirePageActor();
  const deps = getDeps();
  const t = UUID.test(id) ? await getTransfer(deps, user.id, id) : null;
  if (!t) notFound();
  const dispute = t.dispute_id ? await getDisputeFor(deps, user.id, t.id) : null;
  const { out, title, other, phone } = describe(t, user.id);
  const waiting = t.state === 'held' || t.state === 'awaiting_guardian';
  const until = t.state === 'held' ? t.release_at : t.expires_at;
  const canReport = out && t.kind === 'send' && t.state === 'completed' && !dispute
    && t.settled_at!.getTime() > deps.now().getTime() - deps.policy.disputeWindowMs;
  const facts = [
    [t.kind === 'bill' ? 'Customer number' : out ? 'To' : 'From', phone ? `${other}, ${phone}` : other],
    ...(t.fee_minor && out ? [['Fee', formatTaka(t.fee_minor)]] : []),
    ...(t.note && t.kind !== 'bill' ? [['Note', t.note]] : []),
    ['Date', formatTime(t.created_at)], ['Transaction ID', t.id.slice(0, 8).toUpperCase()],
  ];

  return (
    <>
      {waiting && <AutoRefresh seconds={10} />}
      <h1 className="text-3xl font-bold">{title}</h1>
      <section className="card grid gap-3">
        <p className="text-4xl font-bold tabular-nums">{formatTaka(t.amount_minor)}</p>
        <p data-testid="state" className={`font-semibold ${waiting ? 'text-warn' : t.state === 'completed' ? 'text-brand' : 'text-dim'}`}>{STATE_LABEL[t.state]}</p>
        <dl className="grid gap-2 text-sm">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-dim">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>
      </section>

      {waiting && until && (
        <section className="grid gap-3 rounded-2xl bg-warn-soft p-4 text-warn">
          {!out ? <p><strong>This money is not yours yet.</strong> It arrives in <Countdown until={until.toISOString()} /> unless the sender cancels. Do not hand over goods before then.</p>
            : t.state === 'held' ? <p>Arrives in <strong><Countdown until={until.toISOString()} /></strong>. Until then you can take it back.</p>
            : <p>Your trusted person has <strong><Countdown until={until.toISOString()} /></strong> to decide. If they do not answer, the money comes back.</p>}
          {t.risk_reasons.length > 0 && <ul className="grid list-disc gap-1 pl-5 text-sm">{t.risk_reasons.map((r) => <li key={r.code}>{r.text}</li>)}</ul>}
          {out && <ActionForm action={cancelAction}><input type="hidden" name="id" value={t.id} /><Submit className="btn-bad">Cancel and take it back</Submit></ActionForm>}
        </section>
      )}

      {dispute && (
        <section className="card grid gap-1">
          <h2 className="font-semibold">Report</h2>
          <p>{DISPUTE_TEXT[dispute.state]}</p>
          <p className="text-sm text-dim">Amount frozen: {formatTaka(dispute.frozen_minor)}</p>
        </section>
      )}

      {canReport && (
        <details className="card">
          <summary className="font-semibold">Report a problem</summary>
          <div className="mt-4">
            <ActionForm action={openDisputeAction}>
              <input type="hidden" name="id" value={t.id} />
              <fieldset className="grid gap-2">
                <legend className="mb-1.5 text-sm font-medium">What happened?</legend>
                <label className="flex min-h-11 items-center gap-3"><input type="radio" name="reason" value="wrong_number" defaultChecked className="size-5" />I sent it to the wrong number</label>
                <label className="flex min-h-11 items-center gap-3"><input type="radio" name="reason" value="scam" className="size-5" />I was tricked</label>
              </fieldset>
              <Field label="Details" name="details" maxLength={500} optional />
              <p className="text-sm text-dim">We freeze this amount if the recipient still has it. They can give it back or object. False reports limit your future reports.</p>
              <Submit className="btn-bad">Send report</Submit>
            </ActionForm>
          </div>
        </details>
      )}
    </>
  );
}
