import { expect, test, type Browser, type Page } from '@playwright/test';

const PIN = '48291';
const SHOTS = process.env.SCREENSHOTS === '1';
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `docs/images/${name}.png`, scale: 'css' }); };

async function signIn(browser: Browser, name: RegExp): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('close', () => expect(errors).toEqual([]));
  await page.goto('/');
  await page.getByRole('button', { name }).click();
  await expect(page).toHaveURL(/\/home/);
  return page;
}

async function send(page: Page, phone: string, amount: string) {
  await page.goto('/send');
  await page.getByLabel('Send to').fill(phone);
  await page.getByLabel('Amount in taka').fill(amount);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Check before you send' })).toBeVisible();
}
async function confirm(page: Page) {
  await page.getByLabel('Your PIN').fill(PIN);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page).toHaveURL(/\/activity\/[0-9a-f-]{36}/);
}

test('a guardian sees the warning signs and stops a scam', async ({ browser }) => {
  if (SHOTS) {
    const visitor = await (await browser.newContext({ viewport: { width: 1200, height: 900 }, isMobile: false })).newPage();
    await visitor.goto('/');
    await shot(visitor, 'landing');
  }
  const rahima = await signIn(browser, /Rahima/);
  const nadia = await signIn(browser, /Nadia/);
  await expect(nadia.getByRole('heading', { name: 'Rahima Khatun needs your approval' })).toBeVisible();
  await expect(nadia.getByText('Several people have reported this account.')).toBeVisible();
  await shot(nadia, 'approval');

  await nadia.getByLabel('Your PIN').fill('90817');
  await nadia.getByRole('button', { name: 'Reject' }).click();
  await expect(nadia.getByText('That PIN is wrong.')).toBeVisible();
  await nadia.getByLabel('Your PIN').fill(PIN);
  await nadia.getByRole('button', { name: 'Reject' }).click();
  await expect(nadia.getByRole('heading', { name: 'Rahima Khatun needs your approval' })).toBeHidden();

  await rahima.reload();
  await expect(rahima.getByText('Rejected')).toBeVisible();
  await expect(rahima.getByTestId('balance')).toHaveText('Tk 44,360');
});

test('a risky transfer waits, can be cancelled, and otherwise arrives', async ({ browser }) => {
  const nadia = await signIn(browser, /Nadia/);
  await shot(nadia, 'home');
  if (SHOTS) {
    await nadia.emulateMedia({ colorScheme: 'dark' });
    await shot(nadia, 'home-dark');
    await nadia.emulateMedia({ colorScheme: 'light' });
  }
  const before = await nadia.getByTestId('balance').innerText();
  await send(nadia, '01700000007', '6000');
  await expect(nadia.getByTestId('risk')).toContainText('You have never sent money to this person.');
  await expect(nadia.getByText('Sad** Noo*')).toBeVisible();
  await shot(nadia, 'risk-check');
  await confirm(nadia);
  await expect(nadia.getByTestId('state')).toHaveText('On hold');
  await expect(nadia.getByText('Sadia Noor')).toHaveCount(0);
  await shot(nadia, 'on-hold');
  await nadia.getByRole('button', { name: 'Cancel and take it back' }).click();
  await expect(nadia.getByTestId('state')).toHaveText('Cancelled');
  await nadia.goto('/home');
  await expect(nadia.getByTestId('balance')).toHaveText(before);

  await send(nadia, '01700000007', '6000');
  await confirm(nadia);
  await expect(nadia.getByTestId('state')).toHaveText('Completed', { timeout: 90_000 });
});

test('a familiar small transfer is instant and can be reported and refunded', async ({ browser }) => {
  const nadia = await signIn(browser, /Nadia/);
  await send(nadia, '01700000006', '250');
  await expect(nadia.getByTestId('risk')).toContainText('This will arrive at once');
  await confirm(nadia);
  await expect(nadia.getByTestId('state')).toHaveText('Completed');
  await nadia.getByText('Report a problem').click();
  await nadia.getByRole('button', { name: 'Send report' }).click();
  await expect(nadia.getByText('Waiting for the recipient to answer.')).toBeVisible();
  await shot(nadia, 'report');

  const admin = await signIn(browser, /Admin/);
  await expect(admin.getByRole('heading', { name: 'Ledger is balanced' })).toBeVisible();
  await shot(admin, 'admin');
  const card = admin.getByRole('article').filter({ hasText: 'Tanvir Ahmed' });
  await card.getByRole('button', { name: 'Refund sender' }).click();
  await expect(card).toBeHidden();
  await nadia.reload();
  await expect(nadia.getByText('Closed. The frozen money went back to the sender.')).toBeVisible();
});

test('shop QR, bill and cash-out work, and one double click pays once', async ({ browser }) => {
  const shop = await signIn(browser, /Green Leaf/);
  await shop.getByRole('link', { name: 'My QR' }).click();
  await expect(shop.getByRole('img', { name: /QR code for Green Leaf/ })).toBeVisible();
  await shot(shop, 'qr');

  const nadia = await signIn(browser, /Nadia/);
  const read = async () => Number((await nadia.getByTestId('balance').innerText()).replace(/[^\d.]/g, ''));
  const before = await read();
  await nadia.goto('/pay?phone=01700000004');
  await nadia.getByLabel('Amount in taka').fill('100');
  await nadia.getByLabel('Your PIN').fill(PIN);
  await nadia.getByRole('button', { name: 'Pay shop' }).dblclick();
  await expect(nadia).toHaveURL(/\/activity\//);
  await nadia.goto('/bill');
  await nadia.getByText('water').click();
  await nadia.getByLabel('Customer number on the bill').fill('WASA-1');
  await nadia.getByLabel('Amount in taka').fill('50');
  await nadia.getByLabel('Your PIN').fill(PIN);
  await nadia.getByRole('button', { name: 'Pay bill' }).click();
  await expect(nadia).toHaveURL(/\/activity\//);
  await nadia.goto('/cash-out?phone=01700000003');
  await nadia.getByLabel('Amount in taka').fill('200');
  await nadia.getByLabel('Your PIN').fill(PIN);
  await nadia.getByRole('button', { name: 'Cash-out' }).click();
  await expect(nadia).toHaveURL(/\/activity\//);
  await nadia.goto('/home');
  expect(await read()).toBe(before - 100 - 50 - 202);
});

test('a new customer registers, and Panic Lock stops money', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Mitu Akter');
  await page.getByLabel('Mobile number').fill('01811111111');
  await page.getByLabel('Choose a PIN').fill('12345');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Choose a harder PIN.')).toBeVisible();
  await expect(page.getByLabel('Full name')).toHaveValue('Mitu Akter');
  await page.getByLabel('Choose a PIN').fill(PIN);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/home/);
  await page.getByRole('link', { name: 'Safety' }).click();
  await shot(page, 'safety');
  await page.getByRole('button', { name: 'Lock my account now' }).click();
  await expect(page.getByText('Your account is locked. No money can leave.')).toBeVisible();
  await page.goto('/pay?phone=01700000004');
  await page.getByLabel('Amount in taka').fill('10');
  await page.getByLabel('Your PIN').fill(PIN);
  await page.getByRole('button', { name: 'Pay shop' }).click();
  await expect(page.getByText('Unlock it before you move money.')).toBeVisible();
});

test('pages and data are closed to people who should not see them', async ({ browser, page, request }) => {
  await page.goto('/home');
  await expect(page).toHaveURL(/\/login/);
  expect((await request.post('/api/settle')).status()).toBe(401);
  const nadia = await signIn(browser, /Nadia/);
  await nadia.getByRole('listitem').filter({ hasText: 'Payment' }).first().getByRole('link').click();
  await expect(nadia).toHaveURL(/\/activity\/[0-9a-f-]{36}/);
  const agent = await signIn(browser, /Karim/);
  expect((await agent.goto(new URL(nadia.url()).pathname))?.status()).toBe(404);
  await agent.goto('/send');
  await expect(agent).toHaveURL(/\/home/);
});
