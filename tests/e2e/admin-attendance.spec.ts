// A console user clocks in and out in the admin, and the day shows on the attendance board.
import { createPrismaClient } from '@greenscape/database';
import { expect, test } from '@playwright/test';
import { ADMIN, signIn, staffUser } from './helpers';

test.skip(({ isMobile }) => isMobile, 'the admin is a desktop tool; one pass is enough');

test('administrator clocks in and out from the console', async ({ page }) => {
  test.setTimeout(150_000); // sign-in with MFA enrolment
  const u = await staffUser('myatt', ['admin']);
  const db = createPrismaClient(process.env.DATABASE_URL!);
  const lastName = `Console ${Date.now()}`;
  try {
    await page.goto(`${ADMIN}/login`);
    await signIn(page, u.email);
    await expect(page.getByTestId('staff-identity')).toBeVisible();
    await page.goto(`${ADMIN}/my-attendance`);
    await expect(page.getByTestId('not-employee')).toBeVisible();

    const user = await db.user.findUniqueOrThrow({ where: { authUserId: u.authUserId } });
    const employee = await db.employee.create({ data: { employeeNo: `E2E-${Date.now()}`, firstName: 'Admin', lastName, userId: user.id } });
    await page.reload();
    await page.getByRole('button', { name: 'Clock in' }).click();
    await expect(page.getByTestId('clock-status')).toContainText('Clocked in since');

    // The API refuses a second punch within a minute: move the first one back.
    await db.timePunch.updateMany({ where: { record: { employeeId: employee.id } }, data: { at: new Date(Date.now() - 2 * 3_600_000) } });
    await page.reload();
    await page.getByRole('button', { name: 'Clock out' }).click();
    await expect(page.getByTestId('clock-status')).toContainText('You are not clocked in.');

    await page.goto(`${ADMIN}/attendance`);
    await expect(page.getByRole('row', { name: new RegExp(lastName) })).toBeVisible();
  } finally {
    const mine = { employee: { lastName } };
    await db.attendanceRecord.deleteMany({ where: mine });
    await db.employee.deleteMany({ where: { lastName } });
    await db.$disconnect();
  }
});
