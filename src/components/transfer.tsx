import Link from 'next/link';
import { formatTaka } from '../core/money.ts';
import type { TransferView } from '../core/queries.ts';

const when = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
export const formatTime = (date: Date) => when.format(date);

export const STATE_LABEL = {
  awaiting_guardian: 'Waiting for approval', held: 'On hold', escrow: 'Waiting for the shop to ship', shipped: 'Shipped',
  problem: 'Problem reported', completed: 'Completed',
  cancelled: 'Cancelled', rejected: 'Returned', expired: 'Expired',
} as const;

export function describe(t: TransferView, me: string) {
  const out = t.sender_id === me && t.kind !== 'issue' && t.kind !== 'box_out';
  const savings = t.kind === 'box_in' || t.kind === 'box_out';
  const bill = t.biller ? `${t.biller[0]!.toUpperCase()}${t.biller.slice(1)} bill` : '';
  const title = {
    send: out ? 'Send Money' : 'Received', cash_in: out ? 'Cash-in for customer' : 'Cash-in', cash_out: out ? 'Cash-out' : 'Cash-out for customer',
    payment: out ? 'Payment' : 'Payment received', bill, issue: 'Demo money issued',
    delivery: out ? 'Delivery Pay' : 'Order', box_in: 'Moved to savings', box_out: 'Taken from savings',
  }[t.kind];
  return { out, title, other: savings ? 'Savings' : (t.sender_id === me ? t.recipient_name : t.sender_name) ?? t.note, phone: savings ? null : t.sender_id === me ? t.recipient_phone : t.sender_phone };
}

const isWaiting = (state: TransferView['state']) => ['held', 'awaiting_guardian', 'escrow', 'shipped', 'problem'].includes(state);
const REPORT = { open: 'Reported', contested: 'Reported', refunded: 'Reported, returned', dismissed: '' } as const;

export function TransferRow({ t, me }: { t: TransferView; me: string }) {
  const { out, title, other } = describe(t, me);
  const waiting = isWaiting(t.state);
  const dead = !waiting && t.state !== 'completed';
  return (
    <li>
      <Link href={`/activity/${t.id}`} className="flex items-center justify-between gap-3 py-3">
        <span className="min-w-0">
          <span className="block truncate font-medium">{other || title}</span>
          <span className="block text-sm text-dim">{title}, {formatTime(t.created_at)}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className={`block font-semibold tabular-nums ${dead ? 'text-dim line-through' : !out && !waiting ? 'text-brand' : ''}`}>
            {out ? '-' : '+'}{formatTaka(t.amount_minor + (out ? t.fee_minor : 0))}
          </span>
          {t.state !== 'completed' && <span className={`text-sm ${waiting ? 'text-warn' : 'text-dim'}`}>{STATE_LABEL[t.state]}</span>}
          {t.dispute_state && <span className="text-sm text-warn">{REPORT[t.dispute_state]}</span>}
        </span>
      </Link>
    </li>
  );
}
