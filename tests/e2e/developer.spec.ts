import { expect, test } from '@playwright/test';
import { DEVELOPER, signIn, staffUser } from './helpers';

// The developer console: its own sign-in, for the developer and super admin roles.
test.skip(({ isMobile }) => isMobile, 'a desktop tool; one pass is enough');

test('a developer sets up the authenticator and sees the system overview', async ({ page }) => {
  const u = await staffUser('developer', ['developer']);
  await page.goto(`${DEVELOPER}/`);
  await expect(page).toHaveURL(`${DEVELOPER}/login?next=%2F`);
  await signIn(page, u.email);
  await expect(page.getByRole('heading', { name: 'System overview', exact: true })).toBeVisible();
  await expect(page.getByTestId('system-checks')).toContainText('PostgreSQL');

  // Every sidebar page, in the same sign-in (the authenticator is set up once per account), with something real on it.
  const nav = page.getByTestId('sidebar');
  for (const [link, content] of [
    ['Infrastructure', 'Database size'],
    ['Integrations', 'Web Push'],
    ['API activity log', '/v1/developer/infrastructure'],
    ['API documentation', '/v1/developer/system'],
    ['SEO audit', 'pages need attention'],
    ['Security & audit', 'Audit log'],
    ['Configuration', 'NODE_ENV'],
  ] as const) {
    await nav.getByRole('link', { name: link, exact: true }).click();
    await expect(page.getByRole('heading', { name: link, exact: true, level: 2 })).toBeVisible();
    await expect(page.locator('#main')).toContainText(content);
  }
  const download = await page.request.get(`${DEVELOPER}/openapi.json`);
  expect((await download.json()).paths).toHaveProperty('/v1/developer/system');
});

test('an administrator is refused', async ({ page }) => {
  const u = await staffUser('devrefused', ['admin']);
  await page.goto(`${DEVELOPER}/login`);
  await signIn(page, u.email);
  await expect(page.getByTestId('no-access')).toBeVisible();
  await expect(page.getByTestId('system-checks')).toHaveCount(0);
});
