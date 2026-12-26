import { afterAll, describe, expect, test } from 'vitest';
import { changePin, decideDevice, getActor, listDevices, login, register, verifyPin, type Actor } from '../../src/core/auth.ts';
import { rateLimit } from '../../src/core/db.ts';
import { confirmDelivery, createDelivery, decideDelivery, markShipped, refundDelivery, reportProblem } from '../../src/core/delivery.ts';
import { answerDispute, openDispute, resolveDispute } from '../../src/core/disputes.ts';
import { acceptGuardian, inviteGuardian, removeGuardian } from '../../src/core/guardians.ts';
import { checkLedger } from '../../src/core/ledger.ts';
import { panicLock, requestUnlock, unlockAsGuardian } from '../../src/core/panic.ts';
import { finishAddPasskey, startAddPasskey, startPasskeyLogin } from '../../src/core/passkeys.ts';
import { getGuardianLinks, getTransfer, listAlerts, listApprovals } from '../../src/core/queries.ts';
import { moveToBox, takeFromBox } from '../../src/core/savings.ts';
import { cancelSend, cashOut, decideAsGuardian, payMerchant, previewSend, settleDue } from '../../src/core/transfers.ts';
import { createWorld, DAY, expectCode, HOUR, key, newPhone, PIN, TK } from './world.ts';

/** One test per attack. The ids match docs/SECURITY_QA.md. */
const world = createWorld();
const { deps } = world;
afterAll(async () => {
  expect(await checkLedger(deps)).toEqual({ total: 0, driftedAccounts: 0, unbalancedEntries: 0, heldMismatch: 0 });
  await deps.db.end();
});

const fresh = (who: Actor): Actor => ({ ...who, deviceId: key(), deviceTrusted: false });
const reload = async (who: Actor): Promise<Actor> => ({ ...who, user: (await deps.db.query('SELECT * FROM users WHERE id = $1', [who.user.id])).rows[0] });
const pay = (taka: number) => ({ amount: taka * TK, pin: PIN, idempotencyKey: key() });
const scam = (who: Actor, transferId: string) => openDispute(deps, who.user.id, { transferId, reason: 'scam', details: '' });
async function protect(ward: Actor, guardian: Actor, taka: number) {
  await inviteGuardian(deps, ward, { phone: guardian.user.phone, threshold: taka * TK, pin: PIN });
  await acceptGuardian(deps, guardian.user.id, ward.user.id);
}

describe('a thief who knows the PIN', () => {
  test('A1 cannot skip the unlock wait by inviting a friend', async () => {
    const [owner, friend] = [await world.established(1_000), await world.established()];
    const invite = (who: Actor) => inviteGuardian(deps, who, { phone: friend.user.phone, threshold: TK, pin: PIN });
    await expectCode(invite(fresh(owner)), 'trusted_device');
    await panicLock(deps, owner.user.id);
    await expectCode(invite(owner), 'locked_guardian');
  });

  test('A1 a pending invitation cannot be accepted during a lock, and a last-minute guardian cannot unlock', async () => {
    const [owner, friend] = [await world.established(), await world.established()];
    await inviteGuardian(deps, owner, { phone: friend.user.phone, threshold: TK, pin: PIN });
    await panicLock(deps, owner.user.id);
    await expectCode(acceptGuardian(deps, friend.user.id, owner.user.id), 'locked_guardian');

    const other = await world.established();
    await protect(other, friend, 1);
    world.advance(HOUR);
    await panicLock(deps, other.user.id);
    await requestUnlock(deps, other.user.id, PIN);
    await expectCode(unlockAsGuardian(deps, friend, other.user.id, PIN), 'guardian_too_new');
  });

  test('A2 cannot change the PIN or remove devices from a new device, and the owner can throw them out', async () => {
    const [phone, home] = [newPhone(), key()];
    await register(deps, { phone, name: 'Nadia Islam', pin: PIN }, home);
    const owner = (await getActor(deps, await login(deps, phone, PIN, home)))!;
    const stolen = await login(deps, phone, PIN, key(), 'Chrome on Windows');
    const thief = (await getActor(deps, stolen))!;
    await expectCode(changePin(deps, thief, PIN, '73915'), 'trusted_device');
    await expectCode(decideDevice(deps, thief, owner.deviceId, 'remove'), 'trusted_device');
    expect((await listAlerts(deps, owner.user.id))[0]?.message).toContain('Chrome on Windows');
    await decideDevice(deps, owner, thief.deviceId, 'remove');
    expect(await getActor(deps, stolen)).toBeNull();
    await login(deps, phone, PIN, key());
    await changePin(deps, owner, PIN, '73915');
    expect(await listDevices(deps, owner.user.id)).toHaveLength(1);
  });

  test('A2 a transfer from a new device waits a day, and the owner can cancel it', async () => {
    const [owner, mule] = [await world.established(50_000), await world.established()];
    const theft = await world.send(fresh(owner), mule, 40_000);
    expect(theft.hold_minutes).toBe(24 * 60);
    world.advance(23 * HOUR);
    await cancelSend(deps, owner.user.id, theft.id);
    expect(await world.balance(owner)).toBe(50_000);
  });

  test('A3 cannot sign in on a new device when the account has a passkey', async () => {
    const [phone, home] = [newPhone(), key()];
    const user = await register(deps, { phone, name: 'Nadia Islam', pin: PIN }, home);
    await deps.db.query("INSERT INTO passkeys VALUES ('demo-key', $1, '\\x00', 0, 'Phone', now())", [user.id]);
    await login(deps, phone, PIN, home);
    await expectCode(login(deps, phone, PIN, key()), 'passkey_needed');
    const site = { origin: 'https://pay.example', host: 'pay.example' };
    for (const response of ['{}', 'not json', '{"id":"demo-key","rawId":"demo-key","type":"public-key","response":{}}']) {
      await startPasskeyLogin(deps, phone, site);
      await expectCode(login(deps, phone, PIN, key(), 'x', { site, response }), 'passkey_failed');
      await expectCode(login(deps, phone, PIN, key(), 'x', { site, response }), 'passkey_failed'); // the challenge is used up
    }
    await startAddPasskey(deps, user, site);
    await expectCode(finishAddPasskey(deps, user.id, site, '{}', 'x'), 'passkey_failed');
  });

  test('A4 cannot empty the savings: it needs a trusted device and a day, and Panic Lock puts it back', async () => {
    const owner = await world.established(9_000);
    await moveToBox(deps, owner, pay(8_000));
    await expectCode(takeFromBox(deps, fresh(owner), pay(8_000)), 'trusted_device');
    const out = await takeFromBox(deps, owner, pay(8_000));
    expect(out.state).toBe('held');
    expect(await world.balance(owner)).toBe(1_000);
    await panicLock(deps, owner.user.id);
    expect(await world.balance(owner, 'box')).toBe(8_000);
    await expectCode(takeFromBox(deps, owner, pay(1)), 'panic_locked');
  });

  test('A5 guessing PINs from outside does not lock the owner out, and reveals nothing', async () => {
    const [phone, home] = [newPhone(), key()];
    const user = await register(deps, { phone, name: 'Nadia Islam', pin: PIN }, home);
    for (let i = 0; i < 7; i += 1) await expectCode(login(deps, phone, '90817', key()), 'bad_login');
    await expectCode(login(deps, phone, PIN, key()), 'bad_login'); // locked, but it looks the same
    await login(deps, phone, PIN, home);
    await verifyPin(deps, user.id, PIN);
    world.advance(16 * 60_000);
    await login(deps, phone, PIN, key());
  });
});

describe('a scammer', () => {
  test('B1 cannot use a small test payment to switch off the hold', async () => {
    const [victim, scammer] = [await world.established(60_000), await world.established()];
    await world.send(victim, scammer, 1);
    expect((await world.send(victim, scammer, 30_000)).state).toBe('held');
    world.advance(2 * DAY);
    await settleDue(deps);
    const other = await world.established();
    await world.send(victim, other, 1);
    world.advance(2 * DAY);
    const jump = await world.send(victim, other, 20_000);
    expect(jump.risk_reasons.map((r) => r.code)).toContain('above_familiar');
    expect(jump.state).toBe('held');
  });

  test('B2 cannot split a theft over many accounts', async () => {
    const victim = await world.established(50_000);
    const states: string[] = [];
    for (let i = 0; i < 4; i += 1) states.push((await world.send(victim, await world.established(), 4_999)).state);
    expect(states).toEqual(['completed', 'held', 'held', 'held']);
    const brandNew = await world.person();
    expect((await world.send(await world.established(50_000), brandNew, 600)).state).toBe('held');
  });

  test('B3 cannot hide money from a report in a waiting transfer or in savings', async () => {
    const [victim, scammer, mule] = [await world.established(5_000), await world.established(), await world.established()];
    const paid = await world.send(victim, scammer, 4_000);
    await world.send(fresh(scammer), mule, 2_500);
    await moveToBox(deps, scammer, pay(1_500));
    expect(await world.balance(scammer)).toBe(0);
    expect((await scam(victim, paid.id)).frozen_minor).toBe(4_000 * TK);
  });

  test('B4 cannot close a report by giving back nothing, and later income fills the freeze', async () => {
    const [victim, scammer, mule] = [await world.established(5_000), await world.established(), await world.established()];
    const paid = await world.send(victim, scammer, 4_000);
    await world.send(scammer, mule, 4_000);
    const dispute = await scam(victim, paid.id);
    expect(dispute.frozen_minor).toBe(0);
    const giveBack = () => answerDispute(deps, scammer, dispute.id, { giveBack: true, pin: PIN });
    await expectCode(giveBack(), 'not_full_refund');
    await world.fund(scammer, 3_000);
    expect(await world.balance(scammer)).toBe(0);
    await expectCode(giveBack(), 'not_full_refund');
    await world.fund(scammer, 1_500);
    await giveBack();
    expect(await world.balance(victim)).toBe(5_000);
    expect(await world.balance(scammer)).toBe(500);
  });

  test('B5 a transfer still on hold goes back when others report the receiver', async () => {
    const scammer = await world.established();
    const victims = [await world.established(20_000), await world.established(1_000), await world.established(1_000)];
    const waiting = await world.send(victims[0]!, scammer, 9_000);
    for (const victim of victims.slice(1)) await scam(victim, (await world.send(victim, scammer, 100)).id);
    world.advance(HOUR);
    await settleDue(deps);
    expect(await world.state(waiting.id)).toBe('cancelled');
    expect(await world.balance(victims[0]!)).toBe(20_000);
  });

  test('B6 a victim can report every payment to one person', async () => {
    const [victim, scammer] = [await world.established(5_000), await world.established()];
    const paid = [];
    for (let i = 0; i < 4; i += 1) paid.push(await world.send(victim, scammer, 100));
    for (const transfer of paid) await scam(victim, transfer.id);
    expect(await world.balance(scammer, 'held')).toBe(400);
  });
});

describe('abuse against honest people', () => {
  test('C1 tiny, new-account, wrong-number and settled reports do not brand anybody', async () => {
    const honest = await world.established(1_000);
    const reporter = async (taka: number, reason: 'scam' | 'wrong_number', old = true) => {
      const who = old ? await world.established(1_000) : await world.person();
      if (!old) await world.fund(who, 1_000);
      const paid = await world.send(who, honest, taka);
      return openDispute(deps, who.user.id, { transferId: paid.id, reason, details: '' });
    };
    await reporter(1, 'scam');
    await reporter(100, 'scam', false);
    await reporter(100, 'wrong_number');
    const settled = await reporter(100, 'scam');
    await answerDispute(deps, honest, settled.id, { giveBack: true, pin: PIN });
    await reporter(100, 'scam');
    const preview = await previewSend(deps, await world.established(1_000), honest.user.phone, 10 * TK);
    expect(preview.reasons.map((r) => r.code)).not.toContain('recipient_reported');
  });

  test('C2 cancelled transfers carry no message, and only five a day are possible', async () => {
    const [bully, target] = [await world.established(30_000), await world.established()];
    for (let i = 0; i < 5; i += 1) {
      const { id } = await world.send(bully, target, 10_000);
      await deps.db.query("UPDATE transfers SET note = 'call 017' WHERE id = $1", [id]);
      expect((await getTransfer(deps, target.user.id, id))?.note).toBe('');
      await cancelSend(deps, bully.user.id, id);
      expect((await getTransfer(deps, target.user.id, id))?.note).toBe('');
    }
    await expectCode(world.send(bully, target, 10_000), 'cancel_limit');
  });

  test('C3 an invitation does not reveal a name, and the balance hint stays private', async () => {
    const [ward, child, shop] = [await world.established(3_000), await world.established(), await world.established()];
    await inviteGuardian(deps, ward, { phone: child.user.phone, threshold: 100 * TK, pin: PIN });
    expect((await getGuardianLinks(deps, ward.user.id)).mine?.name).toBe('Tes* Per***');
    await acceptGuardian(deps, child.user.id, ward.user.id);
    expect((await getGuardianLinks(deps, ward.user.id)).mine?.name).toBe('Test Person');
    const sent = await world.send(ward, shop, 2_900);
    expect(sent.risk_reasons.map((r) => r.code)).toContain('drains_wallet');
    expect((await listApprovals(deps, child.user.id))[0]!.risk_reasons.map((r) => r.code)).not.toContain('drains_wallet');
  });

  test('C4 names cannot pretend to be a payment service', async () => {
    for (const name of ['bKash Support', 'ThamoPay Help', 'Nagad', 'A\u0000b', '<b>x</b>']) {
      await expectCode(register(deps, { phone: newPhone(), name, pin: PIN }, key()), 'bad_name');
    }
  });

  test('C5 lookups are limited', async () => {
    await rateLimit(deps, 'test', 1, HOUR);
    await expectCode(rateLimit(deps, 'test', 1, HOUR), 'too_many');
    world.advance(HOUR);
    await rateLimit(deps, 'test', 1, HOUR);
  });
});

describe('locks and limits', () => {
  test('D1 a locked or new-device guardian cannot approve, but can always reject', async () => {
    const [ward, child, other] = [await world.established(20_000), await world.established(), await world.established()];
    await protect(ward, child, 100);
    const sent = await world.send(ward, other, 2_000);
    await expectCode(decideAsGuardian(deps, fresh(child), sent.id, true, PIN), 'trusted_device');
    await panicLock(deps, child.user.id);
    const locked = await reload(child);
    await expectCode(decideAsGuardian(deps, locked, sent.id, true, PIN), 'panic_locked');
    await decideAsGuardian(deps, locked, sent.id, false, '');
    expect(await world.state(sent.id)).toBe('rejected');
    await expectCode(removeGuardian(deps, fresh(ward), ward.user.id), 'trusted_device');
  });

  test('D2 late approvals cannot double the daily limit', async () => {
    const [ward, child, other] = [await world.established(200_000), await world.established(), await world.established()];
    await protect(ward, child, 100);
    const early = [await world.send(ward, other, 50_000), await world.send(ward, other, 50_000)];
    world.advance(23 * HOUR);
    for (const { id } of early) await decideAsGuardian(deps, child, id, true, PIN);
    world.advance(3 * HOUR);
    await settleDue(deps);
    await expectCode(world.send(ward, other, 50_000), 'over_limit');
  });

  test('D3 the database refuses direct balance changes and additions to closed entries', async () => {
    const who = await world.established(100);
    await expect(deps.db.query('UPDATE accounts SET balance_minor = 1 WHERE user_id = $1', [who.user.id])).rejects.toThrow('only through postings');
    await expect(deps.db.query(`INSERT INTO postings (entry_id, account_id, amount_minor)
      SELECT entry_id, account_id, amount_minor FROM postings LIMIT 1`)).rejects.toThrow('is closed');
  });

  test('D4 deciding and sending at the same moment does not deadlock', async () => {
    const [ward, child, other] = [await world.established(20_000), await world.established(20_000), await world.established()];
    await protect(ward, child, 1);
    for (let i = 0; i < 8; i += 1) {
      const waiting = await world.send(ward, other, 5);
      const results = await Promise.allSettled([
        decideAsGuardian(deps, child, waiting.id, true, PIN), world.send(child, ward, 5), panicLock(deps, other.user.id), world.send(child, ward, 6),
      ]);
      expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
    }
  });

  test('D5 many PIN checks on one account do not stop the database for others', async () => {
    const who = await world.person();
    const flood = Promise.allSettled(Array.from({ length: 200 }, () => verifyPin(deps, who.user.id, '90817')));
    const start = performance.now();
    await deps.db.query('SELECT 1');
    expect(performance.now() - start).toBeLessThan(2_000);
    const codes = (await flood).filter((r) => r.status === 'rejected' && r.reason.code === 'bad_pin');
    expect(codes).toHaveLength(4);
  });

  test('D6 shops can cash out what they earned', async () => {
    const [buyer, shop, agent] = [await world.established(1_000), await world.person('merchant'), await world.person('agent')];
    await payMerchant(deps, buyer, { ...pay(500), phone: shop.user.phone });
    await cashOut(deps, shop, { ...pay(400), phone: agent.user.phone });
    expect(await world.balance(shop)).toBe(96);
  });
});

describe('Delivery Pay', () => {
  const order = async (taka = 500) => {
    const [buyer, shop] = [await world.established(1_000), await world.person('merchant')];
    const made = await createDelivery(deps, buyer, { ...pay(taka), phone: shop.user.phone, note: 'Saree' });
    return { buyer, shop, id: made.id };
  };

  test('E1 the shop is paid only after the buyer confirms', async () => {
    const { buyer, shop, id } = await order();
    expect([await world.balance(buyer), await world.balance(shop)]).toEqual([500, 0]);
    await expectCode(confirmDelivery(deps, buyer, id, PIN), 'too_late'); // "confirm first, then I ship" does not work
    await markShipped(deps, shop.user.id, id, 'Courier 1');
    await expectCode(cancelSend(deps, buyer.user.id, id), 'too_late');
    await panicLock(deps, buyer.user.id); // must not cancel a parcel that is on its way
    expect(await world.state(id)).toBe('shipped');
    await confirmDelivery(deps, buyer, id, PIN);
    expect(await world.balance(shop)).toBe(500);
  });

  test('E2 a shop that never ships gets nothing, a silent buyer does not block an honest shop', async () => {
    const [lazy, honest] = [await order(), await order()];
    await markShipped(deps, honest.shop.user.id, honest.id, 'Courier 2');
    world.advance(3 * DAY);
    await settleDue(deps);
    expect(await world.state(lazy.id)).toBe('expired');
    expect(await world.balance(lazy.buyer)).toBe(1_000);
    expect(await world.state(honest.id)).toBe('shipped');
    world.advance(4 * DAY);
    await settleDue(deps);
    expect(await world.balance(honest.shop)).toBe(500);
  });

  test('E3 a reported problem stops the payout until an admin decides', async () => {
    const { buyer, shop, id } = await order();
    const admin = await world.person('admin');
    await markShipped(deps, shop.user.id, id, 'Courier 3');
    await reportProblem(deps, buyer.user.id, id, 'The box was empty.');
    world.advance(30 * DAY);
    await settleDue(deps);
    expect(await world.state(id)).toBe('problem');
    await expectCode(decideDelivery(deps, buyer, id, false), 'forbidden');
    await decideDelivery(deps, admin, id, false);
    expect(await world.balance(buyer)).toBe(1_000);
  });

  test('E4 strangers and the wrong side cannot act, and a shop can refund', async () => {
    const { buyer, shop, id } = await order();
    const stranger = await world.person('merchant');
    await expectCode(markShipped(deps, stranger.user.id, id, ''), 'not_found');
    await expectCode(markShipped(deps, buyer.user.id, id, ''), 'not_found');
    await expectCode(refundDelivery(deps, buyer.user.id, id), 'not_found');
    await refundDelivery(deps, shop.user.id, id);
    await expectCode(refundDelivery(deps, shop.user.id, id), 'too_late');
    expect(await world.balance(buyer)).toBe(1_000);
  });

  test('E5 confirming, refunding and settling at once pays exactly once', async () => {
    const { buyer, shop, id } = await order();
    await markShipped(deps, shop.user.id, id, '');
    const results = await Promise.allSettled([confirmDelivery(deps, buyer, id, PIN), refundDelivery(deps, shop.user.id, id), reportProblem(deps, buyer.user.id, id, 'broken')]);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    if ((await world.state(id)) === 'problem') await refundDelivery(deps, shop.user.id, id);
    expect((await world.balance(buyer)) + (await world.balance(shop))).toBe(1_000);
  });
});

test('F1 an admin action from a new device is refused', async () => {
  const [from, to, admin] = [await world.established(1_000), await world.established(), await world.person('admin')];
  const dispute = await scam(from, (await world.send(from, to, 100)).id);
  await expectCode(resolveDispute(deps, fresh(admin), dispute.id, true), 'trusted_device');
});
