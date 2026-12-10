import { expect, test } from '@playwright/test';
import { ADMIN, signIn, staffUser } from './helpers';

// Developer → Infrastructure → Coolify monitoring. The local stack has no Coolify configured by default; with one
// (or tests/fixtures/coolify-stub.ts) the same page shows the connection line and tabs.
test.skip(({ isMobile }) => isMobile, 'the admin is a desktop tool; one pass is enough');

test('a super administrator opens Coolify monitoring from the menu', async ({ page }) => {
  const u = await staffUser('coolify', ['super_admin']);
  await page.goto(`${ADMIN}/login?next=%2F`);
  await signIn(page, u.email);
  await page.getByRole('link', { name: 'Coolify monitoring' }).click();
  await expect(page.getByRole('heading', { name: 'Coolify monitoring' })).toBeVisible();
  await expect(page.getByText('Coolify is not connected').or(page.getByTestId('coolify-connection'))).toBeVisible();
});
