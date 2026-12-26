import { randomUUID } from 'node:crypto';
import { getActor, login, register, type Actor } from '../src/core/auth.ts';
import { createDeps, type User } from '../src/core/db.ts';
import { createDelivery, markShipped } from '../src/core/delivery.ts';
import { openDispute } from '../src/core/disputes.ts';
import { acceptGuardian, inviteGuardian } from '../src/core/guardians.ts';
import { checkLedger } from '../src/core/ledger.ts';
import { moveToBox } from '../src/core/savings.ts';
import { cashIn, cashOut, issueToAgent, payBill, payMerchant, sendMoney, settleDue } from '../src/core/transfers.ts';
import { DEMO, DEMO_DEVICE, DEMO_PIN } from '../src/server/demo.ts';

/** Fills an empty database with fictional people and two weeks of activity, using the real core functions. */
const { DATABASE_URL, PIN_PEPPER, DEMO_MODE } = process.env;
if (!DATABASE_URL || !PIN_PEPPER) throw new Error('DATABASE_URL and PIN_PEPPER must be set');
if (DEMO_MODE !== '1') throw new Error('Seeding creates accounts with a public PIN. Set DEMO_MODE=1 if you want that.');

const deps = createDeps(DATABASE_URL, PIN_PEPPER);
if ((await deps.db.query('SELECT 1 FROM users LIMIT 1')).rowCount) throw new Error('The database already has users.');

const real = Date.now();
const at = (daysAgo: number, hours = 0) => { deps.now = () => new Date(real - daysAgo * 86_400_000 + hours * 3_600_000); };
const common = () => ({ pin: DEMO_PIN, idempotencyKey: randomUUID() });
const person = async (phone: string, name: string, role: User['role'] = 'user'): Promise<Actor> => {
  await register(deps, { phone, name, role, pin: DEMO_PIN }, DEMO_DEVICE, 'Demo device');
  return (await getActor(deps, await login(deps, phone, DEMO_PIN, DEMO_DEVICE, 'Demo device')))!;
};
const send = (from: Actor, to: Actor, taka: number, note = '') =>
  sendMoney(deps, from, { phone: to.user.phone, amount: taka * 100, note, ...common() });

at(60);
const admin = await person(DEMO.admin, 'Demo Admin', 'admin');
const agent = await person(DEMO.agent, 'Karim Telecom', 'agent');
const shop = await person(DEMO.merchant, 'Green Leaf Grocery', 'merchant');
const nadia = await person(DEMO.user, 'Nadia Islam');
const rahima = await person(DEMO.parent, 'Rahima Khatun');
const tanvir = await person('01700000006', 'Tanvir Ahmed');
const victims = [await person('01700000007', 'Sadia Noor'), await person('01700000008', 'Imran Hossain')];

at(14);
for (let i = 0; i < 6; i += 1) await issueToAgent(deps, admin, { phone: DEMO.agent, amount: 5_000_000, ...common() });
for (const [who, taka] of [[nadia, 32_000], [rahima, 45_000], [tanvir, 9_000], [victims[0]!, 3_000], [victims[1]!, 3_000]] as const) {
  await cashIn(deps, agent, { phone: who.user.phone, amount: taka * 100, ...common() });
}
await inviteGuardian(deps, rahima, { phone: DEMO.user, threshold: 200_000, pin: DEMO_PIN });
await acceptGuardian(deps, nadia.user.id, rahima.user.id);

at(9);
await send(nadia, tanvir, 450, 'Lunch');
await payBill(deps, nadia, { biller: 'electricity', reference: 'DESCO-20418', amount: 148_000, ...common() });
at(6);
await send(nadia, tanvir, 1_200, 'Trip share');
await payMerchant(deps, nadia, { phone: DEMO.merchant, amount: 86_550, note: 'Groceries', ...common() });
at(4);
await send(tanvir, nadia, 300, 'Books');
await moveToBox(deps, nadia, { amount: 500_000, idempotencyKey: randomUUID() });
await cashOut(deps, nadia, { phone: DEMO.agent, amount: 200_000, ...common() });
await payMerchant(deps, rahima, { phone: DEMO.merchant, amount: 64_000, note: 'Medicine', ...common() });

at(2);
const scammer = await person(DEMO.scammer, 'Lucky Prize Office');
at(0, -5);
for (const victim of victims) {
  const paid = await send(victim, scammer, 400, 'Prize fee');
  await openDispute(deps, victim.user.id, { transferId: paid.id, reason: 'scam', details: 'He said I won a prize and asked for a fee.' });
}
at(0, -1);
await send(rahima, scammer, 5_000, 'Prize fee');
await send(tanvir, nadia, 600, 'Rent share');
const order = await createDelivery(deps, nadia, { phone: DEMO.merchant, amount: 185_000, note: 'Gift basket', ...common() });
await markShipped(deps, shop.user.id, order.id, 'Demo Courier 40721');

await settleDue(deps);
const health = await checkLedger(deps);
if (Object.values(health).some((value) => value !== 0)) throw new Error(`Seed broke the ledger: ${JSON.stringify(health)}`);
await deps.db.end();
console.log('Demo data is ready. Every demo account uses PIN', DEMO_PIN);
