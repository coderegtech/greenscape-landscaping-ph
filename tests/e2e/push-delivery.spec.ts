// A real push through the browser vendor's push service: subscribe from the UI, send, read what the service worker
// showed. Opt-in (needs internet and a branded browser): E2E_REAL_PUSH=1 [E2E_PUSH_CHANNEL=chrome|msedge]
import { chromium, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { call, cleanupEmployees, employeeUser } from './fixtures/test-users';
import { EMPLOYEE, signIn } from './helpers';

const tag = `real${randomUUID().slice(0, 6)}`;
test.skip(!process.env.E2E_REAL_PUSH, 'set E2E_REAL_PUSH=1 to send through a real push service');
test.afterAll(() => cleanupEmployees(tag));

test('a push sent by the API reaches a real browser, also with no tab of the app open', async () => {
  const user = await employeeUser(`${tag}-emp`);
  const dir = await mkdtemp(join(tmpdir(), 'gs-push-'));
  // A persistent profile: private contexts cannot subscribe. Playwright's default flags switch the push connection off.
  const context = await chromium.launchPersistentContext(dir, {
    channel: process.env.E2E_PUSH_CHANNEL || 'msedge',
    headless: !process.env.E2E_PUSH_HEADED,
    ignoreDefaultArgs: ['--disable-background-networking', '--disable-component-update', '--disable-sync'],
  });
  try {
    await context.grantPermissions(['notifications'], { origin: new URL(EMPLOYEE).origin });
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(`${EMPLOYEE}/login?next=/notifications`);
    await signIn(page, user.email);
    await page.waitForURL(`${EMPLOYEE}/notifications`);
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Turn on alerts' }).last().click();
    await expect(page.getByText('Alerts are on for this device.').last()).toBeVisible({ timeout: 60_000 });

    const devices = (await (await call('/v1/notifications/push/subscriptions', user.token)).json()).subscriptions;
    expect(devices).toHaveLength(1);
    console.log('push service:', new URL(devices[0].endpoint).host);

    const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => n.title));
    await page.getByRole('button', { name: 'Send a test alert' }).click();
    await expect.poll(shown, { timeout: 60_000 }).toEqual(['Test alert']);

    await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close()));
    await page.goto('about:blank'); // the portal is closed: only its service worker can show the next one
    expect((await call('/v1/notifications/push/test?app=employee', user.token, { method: 'POST' })).status).toBe(201);
    await page.waitForTimeout(15_000);
    await page.goto(`${EMPLOYEE}/notifications`);
    await expect.poll(shown).toEqual(['Test alert']);

    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Turn off on this device' }).last().click();
    await expect.poll(async () => (await (await call('/v1/notifications/push/subscriptions', user.token)).json()).subscriptions.length).toBe(0);
  } finally {
    await context.close();
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});
