import { verifyPin, type Actor } from './auth.ts';
import { alert, audit, inTx, lockUsers, type Deps } from './db.ts';
import { AppError } from './errors.ts';
import { post } from './ledger.ts';
import { formatTaka } from './money.ts';
import {
  after, assertCanPay, assertFewCancels, findByPhone, findReplay, finish, held, insertTransfer, wallet, withLockedTransfer,
  type Request, type Transfer,
} from './transfers.ts';

/**
 * Delivery Pay: the buyer pays now, but the shop gets the money only after the parcel arrives.
 * escrow -> shipped -> completed, with a refund when the shop does not ship in time.
 */
export async function createDelivery(
  deps: Deps, buyer: Actor, input: { phone: string; amount: number; note: string; pin: string; idempotencyKey: string },
): Promise<Transfer> {
  if (buyer.user.role !== 'user') throw new AppError('forbidden');
  const shop = await findByPhone(deps.db, input.phone, 'merchant');
  await verifyPin(deps, buyer.user.id, input.pin);
  const buyerId = buyer.user.id;
  const request: Request = {
    kind: 'delivery', recipientId: shop.id, biller: null, amount: input.amount, note: input.note, idempotencyKey: input.idempotencyKey,
  };
  return inTx(deps, async (tx) => {
    const users = await lockUsers(tx, [buyerId, shop.id]);
    const replay = await findReplay(tx, buyerId, request);
    if (replay) return replay;
    await assertCanPay(tx, deps, buyer, users.get(buyerId)!, input.amount);
    await assertFewCancels(tx, deps, buyerId);
    const transfer = await insertTransfer(tx, deps, buyerId, request, {
      state: 'escrow', expiresAt: after(deps.now(), deps.policy.shipWithinMs),
    });
    await post(tx, deps, transfer.id, 'reserve', [{ from: wallet(buyerId), to: held(buyerId), amount: input.amount }]);
    await alert(tx, deps, shop.id, `New order: ${formatTaka(input.amount)} is reserved for you. Ship it to get paid.`, `/activity/${transfer.id}`);
    await audit(tx, deps, buyerId, 'delivery.escrow', transfer.id);
    return transfer;
  });
}

/** The shop says the parcel is on its way. From now on the buyer cannot simply cancel. */
export async function markShipped(deps: Deps, shopId: string, transferId: string, tracking: string): Promise<void> {
  await withLockedTransfer(deps, transferId, async (tx, order) => {
    if (order.recipient_id !== shopId || order.kind !== 'delivery') throw new AppError('not_found');
    if (order.state !== 'escrow' || order.expires_at! <= deps.now()) throw new AppError('too_late');
    await tx.query("UPDATE transfers SET state = 'shipped', tracking = $2, release_at = $3 WHERE id = $1", [
      transferId, tracking, after(deps.now(), deps.policy.deliveryReleaseMs)]);
    await alert(tx, deps, order.sender_id, 'Your order was shipped. Check the parcel before you confirm.', `/activity/${transferId}`);
    await audit(tx, deps, shopId, 'delivery.shipped', transferId);
  });
}

/** The buyer has the parcel. Needs the PIN, because this pays the shop for good. */
export async function confirmDelivery(deps: Deps, buyer: Actor, transferId: string, pin: string): Promise<void> {
  if (buyer.user.panic_locked_at) throw new AppError('panic_locked');
  await verifyPin(deps, buyer.user.id, pin);
  await withLockedTransfer(deps, transferId, async (tx, order) => {
    if (order.sender_id !== buyer.user.id || order.kind !== 'delivery') throw new AppError('not_found');
    if (order.state !== 'shipped' && order.state !== 'problem') throw new AppError('too_late');
    await finish(tx, deps, order, 'completed', buyer.user.id);
  });
}

/** Stops the automatic payment until an admin has looked at the case. */
export async function reportProblem(deps: Deps, buyerId: string, transferId: string, problem: string): Promise<void> {
  await withLockedTransfer(deps, transferId, async (tx, order) => {
    if (order.sender_id !== buyerId || order.kind !== 'delivery') throw new AppError('not_found');
    if (order.state !== 'shipped' || order.release_at! <= deps.now()) throw new AppError('too_late');
    await tx.query("UPDATE transfers SET state = 'problem', problem = $2 WHERE id = $1", [transferId, problem]);
    await alert(tx, deps, order.recipient_id!, 'The buyer reported a problem with an order. You can refund it or wait for a decision.', `/activity/${transferId}`);
    await audit(tx, deps, buyerId, 'delivery.problem', transferId);
  });
}

/** The shop can give the money back at any time before it is paid out. */
export async function refundDelivery(deps: Deps, shopId: string, transferId: string): Promise<void> {
  await withLockedTransfer(deps, transferId, async (tx, order) => {
    if (order.recipient_id !== shopId || order.kind !== 'delivery') throw new AppError('not_found');
    if (!['escrow', 'shipped', 'problem'].includes(order.state)) throw new AppError('too_late');
    await finish(tx, deps, order, 'rejected', shopId);
    await alert(tx, deps, order.sender_id, 'The shop refunded your order.', `/activity/${transferId}`);
  });
}

export async function decideDelivery(deps: Deps, admin: Actor, transferId: string, payShop: boolean): Promise<void> {
  if (admin.user.role !== 'admin') throw new AppError('forbidden');
  if (!admin.deviceTrusted) throw new AppError('trusted_device');
  await withLockedTransfer(deps, transferId, async (tx, order) => {
    if (order.state !== 'problem') throw new AppError('too_late');
    await finish(tx, deps, order, payShop ? 'completed' : 'rejected', admin.user.id);
    await alert(tx, deps, order.sender_id, payShop ? 'Your order problem was decided for the shop.' : 'You got your money back for the order.', `/activity/${transferId}`);
  });
}
