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
async function pay(page: Page, path: string, amount: string, button: string) {
  await page.goto(path);
  await page.getByLabel('Amount in taka').fill(amount);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Check before you pay' })).toBeVisible();
  await page.getByLabel('Your PIN').fill(PIN);
  if (path.startsWith('/delivery')) await page.getByLabel('What did you order?').fill('Blue saree');
  await page.getByRole('button', { name: button }).click();
}
async function register(page: Page, name: string, phone: string) {
  await page.goto('/register');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByLabel('Choose a PIN').fill(PIN);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/home/);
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
  await expect(nadia.getByText('Several people reported this account as a scam.')).toBeVisible();
  await shot(nadia, 'approval');

  await nadia.getByLabel('Your PIN').fill('90817');
  await nadia.getByRole('button', { name: 'Approve' }).click();
  await expect(nadia.getByText('That PIN is wrong.')).toBeVisible();
  await nadia.getByRole('button', { name: 'Reject' }).click();
  await expect(nadia.getByRole('heading', { name: 'Rahima Khatun needs your approval' })).toBeHidden();

  await rahima.reload();
  await expect(rahima.getByText('Returned')).toBeVisible();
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
  await expect(nadia.getByTestId('risk')).toContainText('You have not sent money to this person before today.');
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
  await expect(nadia.getByText('Returned: Tk 250 of Tk 250')).toBeVisible();
});

test('shop QR, bill and cash-out work, and one double click pays once', async ({ browser }) => {
  const shop = await signIn(browser, /Green Leaf/);
  await shop.getByRole('link', { name: 'My QR' }).click();
  await expect(shop.getByRole('img', { name: /QR code for Green Leaf/ })).toBeVisible();
  await shot(shop, 'qr');

  const nadia = await signIn(browser, /Nadia/);
  const read = async () => Number((await nadia.getByTestId('balance').innerText()).replace(/[^\d.]/g, ''));
  const before = await read();
  await nadia.goto('/pay?phone=01700000004&amount=100');
  await expect(nadia.getByText('Green Leaf Grocery')).toBeVisible();
  await shot(nadia, 'pay-check');
  await nadia.getByLabel('Your PIN').fill(PIN);
  await nadia.getByRole('button', { name: 'Pay shop' }).dblclick();
  await expect(nadia).toHaveURL(/\/activity\//);
  const first = nadia.url();
  // Paying again with the Back button is a new payment, not a silent repeat of the old one.
  await nadia.goBack();
  await nadia.getByLabel('Your PIN').fill(PIN);
  await nadia.getByRole('button', { name: 'Pay shop' }).click();
  await expect(nadia).toHaveURL((url) => /\/activity\//.test(url.href) && url.href !== first);
  await nadia.goto('/bill');
  await nadia.getByText('water').click();
  await nadia.getByLabel('Customer number on the bill').fill('WASA-1');
  await nadia.getByLabel('Amount in taka').fill('50');
  await nadia.getByLabel('Your PIN').fill(PIN);
  await nadia.getByRole('button', { name: 'Pay bill' }).click();
  await expect(nadia).toHaveURL(/\/activity\//);
  await pay(nadia, '/cash-out?phone=01700000003', '200', 'Cash-out');
  await expect(nadia).toHaveURL(/\/activity\//);
  await nadia.goto('/home');
  expect(await read()).toBe(before - 200 - 50 - 202);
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
  await pay(page, '/pay?phone=01700000004', '10', 'Pay shop');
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

test('Delivery Pay keeps the money until the buyer has the parcel', async ({ browser }) => {
  const [nadia, shop] = [await signIn(browser, /Nadia/), await signIn(browser, /Green Leaf/)];
  const before = await shop.getByTestId('balance').innerText();
  await nadia.goto('/delivery');
  await shot(nadia, 'delivery');
  await pay(nadia, '/delivery?phone=01700000004', '750', 'Pay safely');
  await expect(nadia.getByTestId('state')).toHaveText('Waiting for the shop to ship');
  await shop.goto(new URL(nadia.url()).pathname);
  await shop.getByLabel('Courier and tracking number').fill('Demo Courier 99');
  await shop.getByRole('button', { name: 'Mark as shipped' }).click();
  await expect(shop.getByTestId('state')).toHaveText('Shipped');
  await shop.goto('/home');
  await expect(shop.getByTestId('balance')).toHaveText(before);
  await nadia.reload();
  await expect(nadia.getByText('Demo Courier 99')).toBeVisible();
  await shot(nadia, 'delivery-shipped');
  await nadia.getByLabel('Your PIN').fill(PIN);
  await nadia.getByRole('button', { name: 'I have it, pay the shop' }).click();
  await expect(nadia.getByTestId('state')).toHaveText('Completed');
  await shop.reload();
  await expect(shop.getByTestId('balance')).not.toHaveText(before);
});

test('a stolen PIN is useless on another phone once a passkey is set', async ({ browser }) => {
  const [home, away] = [await browser.newContext(), await browser.newContext()];
  const [owner, other] = [await home.newPage(), await away.newPage()];
  await register(owner, 'Farhan Kabir', '01811111112');
  const phone = await home.newCDPSession(owner);
  await phone.send('WebAuthn.enable');
  const { authenticatorId } = await phone.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await owner.goto('/safety');
  await owner.getByRole('button', { name: 'Add a passkey' }).click();
  const section = owner.locator('section').filter({ has: owner.getByRole('heading', { name: 'Passkey' }) });
  await section.getByLabel('Your PIN').fill(PIN);
  await section.getByRole('button', { name: 'Continue' }).click();
  await expect(section.getByText(/added \d/)).toBeVisible();
  await shot(owner, 'passkey');

  // Same phone number and PIN on a device with an authenticator that does not hold the passkey.
  const signInThere = async () => {
    await other.goto('/login?next=/savings');
    await other.getByLabel('Mobile number').fill('01811111112');
    await other.getByLabel('Your PIN').fill(PIN);
    await other.getByRole('button', { name: 'Sign in' }).click();
  };
  const thief = await away.newCDPSession(other);
  await thief.send('WebAuthn.enable');
  const added = await thief.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await signInThere();
  await expect(other.getByText('The passkey prompt was closed. Try again.')).toBeVisible({ timeout: 90_000 });
  await other.goto('/home');
  await expect(other).toHaveURL(/\/login/);

  // The owner's passkey synced to that phone opens the account and trusts the device at once.
  const { credentials } = await phone.send('WebAuthn.getCredentials', { authenticatorId });
  await thief.send('WebAuthn.addCredential', { authenticatorId: added.authenticatorId, credential: credentials[0]! });
  await signInThere();
  await expect(other).toHaveURL(/\/savings/);
  await expect(other.getByText('This device is new.')).toHaveCount(0);
});

test('signing in returns to the scanned shop, and never to another site', async ({ page }) => {
  await page.goto('/pay?phone=01700000004');
  await expect(page).toHaveURL(/\/login\?next=/);
  for (const next of ['//evil.example', '/\\evil.example', 'https://evil.example']) {
    await page.goto(`/login?next=${encodeURIComponent(next)}`);
    await page.getByLabel('Mobile number').fill('01700000006');
    await page.getByLabel('Your PIN').fill(PIN);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL('/home');
    await page.context().clearCookies();
  }
});

test('injected scripts do not run, and security headers are set', async ({ page }) => {
  const response = await page.goto('/login');
  const headers = response!.headers();
  expect(headers['content-security-policy']).toMatch(/script-src 'self' 'nonce-[0-9a-f]{32}' 'strict-dynamic';/);
  expect(headers['strict-transport-security']).toContain('max-age=31536000');
  expect(headers['x-content-type-options']).toBe('nosniff');
  await page.evaluate(() => {
    const image = document.createElement('div');
    image.innerHTML = '<img src="x" onerror="window.hacked = true">';
    document.body.append(image);
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false);
});

test('savings, alerts, devices and the statement work', async ({ browser }) => {
  const nadia = await signIn(browser, /Nadia/);
  await nadia.goto('/savings');
  await expect(nadia.getByTestId('saved')).toHaveText('Tk 5,000');
  await shot(nadia, 'savings');
  await nadia.getByLabel('Amount to take out').fill('1000');
  await nadia.getByLabel('Your PIN').fill(PIN);
  await nadia.getByRole('button', { name: 'Take out in 24 hours' }).click();
  await expect(nadia.getByTestId('state')).toHaveText('On hold');
  await nadia.getByRole('button', { name: 'Cancel and take it back' }).click();
  await expect(nadia.getByTestId('state')).toHaveText('Cancelled');
  await nadia.goto('/savings');
  await expect(nadia.getByTestId('saved')).toHaveText('Tk 5,000');
  await nadia.goto('/alerts');
  await expect(nadia.getByText('leaves your savings in 24 hours')).toBeVisible();
  await nadia.goto('/safety');
  await expect(nadia.getByText('Demo device').or(nadia.getByText('(this one)')).first()).toBeVisible();
  const statement = await nadia.request.get('/activity/statement');
  expect(statement.headers()['content-type']).toContain('text/csv');
  expect(await statement.text()).toContain('DESCO-20418');
});
