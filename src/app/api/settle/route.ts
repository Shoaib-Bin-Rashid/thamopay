import { createHash, timingSafeEqual } from 'node:crypto';
import { settleDue } from '../../../core/transfers.ts';
import { getDeps } from '../../../server/context.ts';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Called by a scheduler. Completes finished holds and returns unanswered approvals. */
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get('authorization') ?? '';
  if (!secret || !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) return new Response('Unauthorized', { status: 401 });
  return Response.json({ settled: await settleDue(getDeps()) });
}
