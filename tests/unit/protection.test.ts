import { afterAll, describe, expect, test } from 'vitest';
import type { Actor } from '../../src/core/auth.ts';
import { answerDispute, openDispute, resolveDispute } from '../../src/core/disputes.ts';
import { acceptGuardian, inviteGuardian, removeGuardian } from '../../src/core/guardians.ts';
import { finishUnlock, panicLock, requestUnlock, unlockAsGuardian } from '../../src/core/panic.ts';
import { getTransfer, listApprovals } from '../../src/core/queries.ts';
import { cancelSend, cashOut, decideAsGuardian, maskName, payBill, payMerchant, previewSend, sendMoney, settleDue } from '../../src/core/transfers.ts';
import { createWorld, DAY, expectCode, HOUR, key, PIN, TK } from './world.ts';

const world = createWorld();
const { deps } = world;
afterAll(() => deps.db.end());
const settle = () => settleDue(deps);

async function withGuardian(ward: Actor, guardian: Actor, taka: number) {
  await inviteGuardian(deps, ward, { phone: guardian.user.phone, threshold: taka * TK, pin: PIN });
  await acceptGuardian(deps, guardian.user.id, ward.user.id);
}

describe('Safe Send', () => {
  test('a normal small transfer is instant', async () => {
    const [from, to] = [await world.established(5_000), await world.established()];
    expect((await world.send(from, to, 400)).state).toBe('completed');
    expect(await world.balance(to)).toBe(400);
  });

  test('a large first transfer is held, visible as not yet paid, then completes', async () => {
    const [from, to] = [await world.established(20_000), await world.established()];
    const transfer = await world.send(from, to, 6_000);
    expect(transfer.state).toBe('held');
    expect(transfer.risk_reasons.map((r) => r.code)).toEqual(['new_recipient', 'large_amount']);
    expect(await world.balance(from)).toBe(14_000);
    expect(await world.balance(to)).toBe(0);
    world.advance(29 * 60_000);
    await settle();
    expect(await world.state(transfer.id)).toBe('held');
    world.advance(60_000);
    await settle();
    expect(await world.balance(to)).toBe(6_000);
  });

  test('the sender can undo a held transfer but not a finished one', async () => {
    const [from, to] = [await world.established(20_000), await world.established()];
    const transfer = await world.send(from, to, 6_000);
    await expectCode(cancelSend(deps, to.user.id, transfer.id), 'not_found');
    await cancelSend(deps, from.user.id, transfer.id);
    expect(await world.balance(from)).toBe(20_000);
    await expectCode(cancelSend(deps, from.user.id, transfer.id), 'too_late');
  });

  test('undo closes when the hold ends, even before the money is settled', async () => {
    const [from, to] = [await world.established(20_000), await world.established()];
    const transfer = await world.send(from, to, 6_000);
    world.advance(30 * 60_000);
    await expectCode(cancelSend(deps, from.user.id, transfer.id), 'too_late');
  });

  test('splitting one large amount into parts does not avoid the hold', async () => {
    const [from, to] = [await world.established(30_000), await world.established()];
    await world.send(from, to, 2_500);
    const typical = await world.send(from, to, 2_600);
    expect(typical.risk_reasons.map((r) => r.code)).toContain('large_amount');
  });

  test('a new device puts every send on hold', async () => {
    const [from, to] = [await world.established(5_000), await world.established()];
    expect((await world.send({ ...from, deviceTrusted: false }, to, 50)).state).toBe('held');
  });

  test('an account reported by two people is held for everyone else', async () => {
    const scammer = await world.established();
    for (let i = 0; i < 2; i += 1) {
      const victim = await world.established(1_000);
      const paid = await world.send(victim, scammer, 100);
      await openDispute(deps, victim.user.id, { transferId: paid.id, reason: 'scam', details: '' });
    }
    const next = await world.established(5_000);
    const preview = await previewSend(deps, next, scammer.user.phone, 100 * TK);
    expect(preview.reasons.map((r) => r.code)).toContain('recipient_reported');
    expect((await world.send(next, scammer, 100)).state).toBe('held');
  });

  test('the name check hides most of a stranger\'s name', () => {
    expect(maskName('Rahima Khatun')).toBe('Rah*** Kha***');
  });
});

describe('Trusted Person', () => {
  test('large sends wait for approval, small ones do not', async () => {
    const [ward, child, shop] = [await world.established(20_000), await world.established(), await world.established()];
    await withGuardian(ward, child, 1_000);
    expect((await world.send(ward, shop, 400)).state).toBe('completed');
    const big = await world.send(ward, shop, 900);
    expect(big.state).toBe('awaiting_guardian');
    await decideAsGuardian(deps, child, big.id, true, PIN);
    expect(await world.state(big.id)).toBe('completed');
  });

  test('approval does not skip the risk hold', async () => {
    const [ward, child, stranger] = [await world.established(20_000), await world.established(), await world.established()];
    await withGuardian(ward, child, 1_000);
    const big = await world.send(ward, stranger, 8_000);
    await decideAsGuardian(deps, child, big.id, true, PIN);
    expect(await world.state(big.id)).toBe('held');
  });

  test('rejecting or ignoring returns the money', async () => {
    const [ward, child, other] = [await world.established(20_000), await world.established(), await world.established()];
    await withGuardian(ward, child, 1_000);
    const first = await world.send(ward, other, 2_000);
    await decideAsGuardian(deps, child, first.id, false, PIN);
    const second = await world.send(ward, other, 2_000);
    world.advance(DAY);
    await settle();
    expect(await world.state(second.id)).toBe('expired');
    expect(await world.balance(ward)).toBe(20_000);
    await expectCode(decideAsGuardian(deps, child, second.id, true, PIN), 'too_late');
  });

  test('a guardian cannot approve money to themselves, and strangers cannot approve at all', async () => {
    const [ward, child, stranger] = [await world.established(20_000), await world.established(), await world.established()];
    await withGuardian(ward, child, 1_000);
    const own = await world.send(ward, child, 3_000);
    expect(own.state).toBe('held');
    expect(own.hold_minutes).toBe(120);
    const other = await world.send(ward, stranger, 2_000);
    await expectCode(decideAsGuardian(deps, stranger, other.id, true, PIN), 'not_found');
  });

  test('cash-out, bills and merchant payments cannot be used to go around the limit', async () => {
    const [ward, child] = [await world.established(20_000), await world.established()];
    const [agent, shop] = [await world.person('agent'), await world.person('merchant')];
    await withGuardian(ward, child, 1_000);
    const pay = { amount: 1_500 * TK, pin: PIN, idempotencyKey: key() };
    await expectCode(cashOut(deps, ward, { ...pay, phone: agent.user.phone }), 'guardian_limit');
    await expectCode(payMerchant(deps, ward, { ...pay, phone: shop.user.phone }), 'guardian_limit');
    await expectCode(payBill(deps, ward, { ...pay, biller: 'gas', reference: 'A' }), 'guardian_limit');
  });

  test('removing a trusted person takes 24 hours, so a scammer cannot rush it', async () => {
    const [ward, child, other] = [await world.established(20_000), await world.established(), await world.established()];
    await withGuardian(ward, child, 1_000);
    await removeGuardian(deps, ward, ward.user.id);
    world.advance(23 * HOUR);
    const early = await world.send(ward, other, 2_000);
    expect(early.state).toBe('awaiting_guardian');
    await cancelSend(deps, ward.user.id, early.id);
    world.advance(HOUR);
    expect((await world.send(ward, other, 2_000)).state).toBe('completed');
  });
});

describe('Panic Lock', () => {
  test('returns waiting money and blocks every way out', async () => {
    const [user, other] = [await world.established(20_000), await world.established()];
    const agent = await world.person('agent');
    const transfer = await world.send(user, other, 8_000);
    expect(await panicLock(deps, user.user.id)).toBe(1);
    expect(await world.state(transfer.id)).toBe('cancelled');
    expect(await world.balance(user)).toBe(20_000);
    await expectCode(world.send(user, other, 10), 'panic_locked');
    await expectCode(cashOut(deps, user, { phone: agent.user.phone, amount: TK, pin: PIN, idempotencyKey: key() }), 'panic_locked');
  });

  test('knowing the PIN is not enough to unlock at once', async () => {
    const user = await world.established(1_000);
    await panicLock(deps, user.user.id);
    expect(await finishUnlock(deps, user.user.id)).toBe(false);
    await requestUnlock(deps, user.user.id, PIN);
    world.advance(11 * HOUR);
    expect(await finishUnlock(deps, user.user.id)).toBe(false);
    world.advance(HOUR);
    expect(await finishUnlock(deps, user.user.id)).toBe(true);
  });

  test('locking again resets an unlock request, and a trusted person can unlock early', async () => {
    const [ward, child, stranger] = [await world.established(1_000), await world.established(), await world.established()];
    await withGuardian(ward, child, 500);
    world.advance(DAY);
    await panicLock(deps, ward.user.id);
    await requestUnlock(deps, ward.user.id, PIN);
    await panicLock(deps, ward.user.id);
    await expectCode(unlockAsGuardian(deps, child, ward.user.id, PIN), 'not_locked');
    await requestUnlock(deps, ward.user.id, PIN);
    await expectCode(unlockAsGuardian(deps, stranger, ward.user.id, PIN), 'not_found');
    await unlockAsGuardian(deps, child, ward.user.id, PIN);
    expect((await world.send(ward, child, 100)).state).toBe('completed');
  });
});

describe('Fair Dispute', () => {
  const report = (who: Actor, transferId: string) =>
    openDispute(deps, who.user.id, { transferId, reason: 'wrong_number', details: '' });

  test('freezes only the disputed amount and refunds when the recipient agrees', async () => {
    const [from, to] = [await world.established(5_000), await world.established(1_000)];
    const paid = await world.send(from, to, 400);
    const dispute = await report(from, paid.id);
    expect(await world.balance(to)).toBe(1_000);
    expect(await world.balance(to, 'held')).toBe(400);
    await answerDispute(deps, to, dispute.id, { giveBack: true, pin: PIN });
    expect(await world.balance(from)).toBe(5_000);
    expect(await world.balance(to, 'held')).toBe(0);
  });

  test('freezes what is left when the recipient already spent some', async () => {
    const [from, to, third] = [await world.established(5_000), await world.established(), await world.established()];
    const paid = await world.send(from, to, 400);
    await world.send(to, third, 300);
    expect((await report(from, paid.id)).frozen_minor).toBe(100 * TK);
  });

  test('a contested dispute is decided by an admin only', async () => {
    const [from, to, admin] = [await world.established(5_000), await world.established(), await world.person('admin')];
    const dispute = await report(from, (await world.send(from, to, 400)).id);
    await answerDispute(deps, to, dispute.id, { giveBack: false, reply: 'He bought my phone.' });
    await expectCode(resolveDispute(deps, from, dispute.id, true), 'forbidden');
    await resolveDispute(deps, admin, dispute.id, false);
    expect(await world.balance(to)).toBe(400);
    await expectCode(resolveDispute(deps, admin, dispute.id, true), 'too_late');
  });

  test('limits: 24 hours, once per transfer, own transfers only, two people at a time', async () => {
    const [from, to] = [await world.established(5_000), await world.established()];
    const old = await world.send(from, to, 100);
    await expectCode(report(to, old.id), 'not_found');
    world.advance(DAY + 1);
    await expectCode(report(from, old.id), 'not_disputable');
    const [second, third] = [await world.established(), await world.established()];
    const [a, again, b, c] = [await world.send(from, to, 10), await world.send(from, to, 10), await world.send(from, second, 10), await world.send(from, third, 10)];
    await report(from, a.id);
    await expectCode(report(from, a.id), 'already_disputed');
    await report(from, again.id); // several payments to one scammer count once
    await report(from, b.id);
    await expectCode(report(from, c.id), 'dispute_limit');
  });

  test('merchant payments cannot be pulled back this way', async () => {
    const [from, shop] = [await world.established(5_000), await world.person('merchant')];
    const paid = await payMerchant(deps, from, { phone: shop.user.phone, amount: 100 * TK, pin: PIN, idempotencyKey: key() });
    await expectCode(report(from, paid.id), 'not_disputable');
  });
});

describe('limits and roles', () => {
  test('new devices can spend only a little on things that cannot be undone', async () => {
    const [user, agent] = [await world.established(5_000), await world.person('agent')];
    const fresh = { ...user, deviceTrusted: false };
    const out = (taka: number) => cashOut(deps, fresh, { phone: agent.user.phone, amount: taka * TK, pin: PIN, idempotencyKey: key() });
    await expectCode(out(1_001), 'new_device_limit');
    await out(1_000);
    await expectCode(out(1), 'new_device_limit');
    expect(await world.balance(user)).toBe(3_990);
  });

  test('bad targets, amounts and limits are refused', async () => {
    const [user, agent] = [await world.established(5_000), await world.person('agent')];
    await expectCode(world.send(user, user, 10), 'self_transfer');
    await expectCode(world.send(user, agent, 10), 'wrong_role');
    await expectCode(world.send(user, await world.established(), 50_001), 'over_limit');
    await expect(world.send(user, await world.established(), -500)).rejects.toThrow();
    await expectCode(sendMoney(deps, user, { phone: '01999999999', amount: 100, pin: PIN, idempotencyKey: key() }), 'no_recipient');
    expect(await world.balance(user)).toBe(5_000);
  });
});

describe('what each side can see', () => {
  test('recipients see a hold but no risk details, approvals stay private, names stay masked until paid', async () => {
    const [from, to, child] = [await world.established(30_000), await world.established(), await world.established()];
    const held = await world.send(from, to, 6_000);
    const theirs = await getTransfer(deps, to.user.id, held.id);
    expect(theirs?.state).toBe('held');
    expect(theirs?.risk_reasons).toEqual([]);
    expect((await getTransfer(deps, from.user.id, held.id))?.recipient_name).toBe('Tes* Per***');
    expect(await getTransfer(deps, child.user.id, held.id)).toBeNull();
    await withGuardian(from, child, 1_000);
    const waiting = await world.send(from, to, 2_000);
    expect(await getTransfer(deps, to.user.id, waiting.id)).toBeNull();
    expect((await listApprovals(deps, child.user.id)).map((t) => t.id)).toEqual([waiting.id]);
  });
});
