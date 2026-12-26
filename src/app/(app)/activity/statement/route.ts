import { describe } from '../../../../components/transfer.tsx';
import { listTransfers } from '../../../../core/queries.ts';
import { getDeps, requireActor } from '../../../../server/context.ts';

/** Quotes a value, and stops spreadsheets from running text that starts like a formula. */
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export async function GET(): Promise<Response> {
  const { user } = await requireActor();
  const rows = (await listTransfers(getDeps(), user.id, 1000)).map((t) => {
    const { out, title, other } = describe(t, user.id);
    const taka = ((out ? -1 : 1) * (t.amount_minor + (out ? t.fee_minor : 0))) / 100;
    return [t.created_at.toISOString(), title, other, t.note, t.state, t.id].map(cell).join(',') + `,${taka.toFixed(2)}`;
  });
  return new Response(['Date,Type,Other side,Note,State,Transaction ID,Amount in taka', ...rows].join('\r\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="thamopay-statement.csv"', 'Cache-Control': 'no-store' },
  });
}
