import { afterAll, describe, expect, test } from 'vitest';
import { changePin, getActor, isWeakPin, login, register, verifyPin } from '../../src/core/auth.ts';
import { formatTaka, parseTaka } from '../../src/core/money.ts';
import { AppError } from '../../src/core/errors.ts';
import { createWorld, DAY, expectCode, key, newPhone, PIN } from './world.ts';

const world = createWorld();
const { deps } = world;
afterAll(() => deps.db.end());

describe('PIN', () => {
  test('is never stored in readable form', async () => {
    const who = await world.person();
    expect(who.user.pin_hash).not.toContain(PIN);
  });

  test('locks after five wrong tries, even when they arrive together', async () => {
    const who = await world.person();
    const tries = await Promise.allSettled(Array.from({ length: 12 }, () => verifyPin(deps, who.user.id, '90817')));
    const codes = tries.map((t) => (t.status === 'rejected' ? (t.reason as AppError).code : 'ok'));
    expect(codes.filter((code) => code === 'bad_pin')).toHaveLength(4);
    await expectCode(verifyPin(deps, who.user.id, PIN), 'pin_locked');
    world.advance(15 * 60_000);
    await verifyPin(deps, who.user.id, PIN);
  });

  test('a database copy without the pepper cannot check PINs', async () => {
    const who = await world.person();
    await expectCode(verifyPin({ ...deps, pepper: 'attacker-guess-attacker' }, who.user.id, PIN), 'bad_pin');
  });

  test.each(['11111', '00001', '12121', '12345', '98765', '1234', 'abcde'])('refuses weak PIN %s', (pin) => expect(isWeakPin(pin)).toBe(true));
});

describe('sessions and devices', () => {
  test('the first device is trusted, a later one only after 72 hours', async () => {
    const [phone, first, second] = [newPhone(), key(), key()];
    await register(deps, { phone, name: 'Nadia Islam', pin: PIN }, first);
    expect((await getActor(deps, await login(deps, phone, PIN, first)))?.deviceTrusted).toBe(true);
    expect((await getActor(deps, await login(deps, phone, PIN, second)))?.deviceTrusted).toBe(false);
    world.advance(3 * DAY);
    const later = await login(deps, phone, PIN, second);
    expect((await getActor(deps, later))?.deviceTrusted).toBe(true);
  });

  test('sessions expire, and a PIN change signs out other devices', async () => {
    const [phone, device] = [newPhone(), key()];
    await register(deps, { phone, name: 'Nadia Islam', pin: PIN }, device);
    const [mine, other] = [await login(deps, phone, PIN, device), await login(deps, phone, PIN, key())];
    await changePin(deps, (await getActor(deps, mine))!, PIN, '73915');
    expect(await getActor(deps, other)).toBeNull();
    expect(await getActor(deps, mine)).not.toBeNull();
    world.advance(DAY);
    expect(await getActor(deps, mine)).toBeNull();
  });

  test('wrong phone and wrong PIN look the same', async () => {
    const who = await world.person();
    await expectCode(login(deps, newPhone(), PIN, key()), 'bad_login');
    await expectCode(login(deps, who.user.phone, '90817', key()), 'bad_login');
    await expectCode(register(deps, { phone: who.user.phone, name: 'Copy Cat', pin: PIN }, key()), 'phone_taken');
  });
});

test('taka parsing never uses floating point', () => {
  expect(parseTaka('1,250.5')).toBe(125_050);
  expect(parseTaka('0.29')).toBe(29);
  for (const bad of ['0', '-5', '1.234', '1e5', '', 'abc']) expect(parseTaka(bad)).toBeNull();
  expect(formatTaka(12_345_650)).toBe('Tk 1,23,456.50');
});
