import { verifyPin, type Actor } from './auth.ts';
import { alert, audit, inTx, lockUsers, type Deps } from './db.ts';
import { AppError } from './errors.ts';
import { post } from './ledger.ts';
import { formatTaka } from './money.ts';
import { after, box, findReplay, held, insertTransfer, wallet, type Request, type Transfer } from './transfers.ts';

type BoxInput = { amount: number; idempotencyKey: string };
const request = (kind: 'box_in' | 'box_out', userId: string, input: BoxInput): Request =>
  ({ kind, recipientId: userId, biller: null, amount: input.amount, note: '', idempotencyKey: input.idempotencyKey });

/** Putting money away is instant and needs no PIN: it only makes the money harder to steal. */
export async function moveToBox(deps: Deps, actor: Actor, input: BoxInput): Promise<Transfer> {
  const userId = actor.user.id;
  if (actor.user.role !== 'user') throw new AppError('forbidden');
  return inTx(deps, async (tx) => {
    await lockUsers(tx, [userId]);
    const wanted = request('box_in', userId, input);
    const replay = await findReplay(tx, userId, wanted);
    if (replay) return replay;
    const transfer = await insertTransfer(tx, deps, userId, wanted, { state: 'completed' });
    await post(tx, deps, transfer.id, 'box_in', [{ from: wallet(userId), to: box(userId), amount: input.amount }]);
    await audit(tx, deps, userId, 'box_in.completed', transfer.id);
    return transfer;
  });
}

/** Taking money out takes a day and can be cancelled, so a thief or a caller in a hurry cannot get at it. */
export async function takeFromBox(deps: Deps, actor: Actor, input: BoxInput & { pin: string }): Promise<Transfer> {
  const userId = actor.user.id;
  if (!actor.deviceTrusted) throw new AppError('trusted_device');
  await verifyPin(deps, userId, input.pin);
  return inTx(deps, async (tx) => {
    const user = (await lockUsers(tx, [userId])).get(userId)!;
    if (user.panic_locked_at) throw new AppError('panic_locked');
    const wanted = request('box_out', userId, input);
    const replay = await findReplay(tx, userId, wanted);
    if (replay) return replay;
    const transfer = await insertTransfer(tx, deps, userId, wanted, { state: 'held', releaseAt: after(deps.now(), deps.policy.boxOutMs) });
    await post(tx, deps, transfer.id, 'reserve', [{ from: box(userId), to: held(userId), amount: input.amount }]);
    await alert(tx, deps, userId, `${formatTaka(input.amount)} leaves your savings in 24 hours. Cancel it if it was not you.`, `/activity/${transfer.id}`);
    await audit(tx, deps, userId, 'box_out.held', transfer.id);
    return transfer;
  });
}
