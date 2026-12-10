import { expect, test } from '@playwright/test';
import { DEVELOPER, signIn, staffUser } from './helpers';

// The developer console: its own sign-in, super admin only.
test.skip(({ isMobile }) => isMobile, 'a desktop tool; one pass is enough');

test('super admin sets up the authenticator and sees the system overview', async ({ page }) => {
  const u = await staffUser('developer', ['super_admin']);
  await page.goto(`${DEVELOPER}/`);
  await expect(page).toHaveURL(`${DEVELOPER}/login?next=%2F`);
  await signIn(page, u.email);
  await expect(page.getByRole('heading', { name: 'System overview', exact: true })).toBeVisible();
  await expect(page.getByTestId('system-checks')).toContainText('PostgreSQL');
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('an administrator is refused', async ({ page }) => {
  const u = await staffUser('devrefused', ['admin']);
  await page.goto(`${DEVELOPER}/login`);
  await signIn(page, u.email);
  await expect(page.getByTestId('no-access')).toBeVisible();
  await expect(page.getByTestId('system-checks')).toHaveCount(0);
});
