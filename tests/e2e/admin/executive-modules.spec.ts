import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '@greenscape/database';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, hydrated, signIn } from '../helpers';
import { userWithRoles, type RoleKey } from '../fixtures/test-users';

// The executive modules in the admin: dashboard tiles and menu, Approvals, Payroll, Client projects, Finance, Calendar
// and Workload. Runs on desktop and phone; every page visited must fit the screen without sideways scrolling.
const tag = `exec-${randomUUID().slice(0, 6)}`;
const D = (s: string) => new Date(`${s}T00:00:00Z`);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==', 'base64');
const db = createPrismaClient(process.env.DATABASE_URL!);

/** Signs in as a fresh user with these roles (cookies cleared first) and opens `path`. */
async function as(page: Page, label: string, roles: RoleKey[], path: string) {
  const u = await userWithRoles(`${label}-${tag}`, roles);
  await page.context().clearCookies();
  await page.goto(`${ADMIN}/login?next=${encodeURIComponent(path)}`);
  await signIn(page, u.email);
  await page.waitForURL((url) => url.pathname === path.split('?')[0]);
  await hydrated(page); // typing before React takes over is lost when it does
  return u;
}
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${page.url()} scrolls sideways`).toBeLessThanOrEqual(1);
}

test.afterAll(async () => {
  const emps = await db.employee.findMany({ where: { lastName: tag }, select: { id: true } });
  const ids = emps.map((e) => e.id);
  await db.payrollRun.deleteMany({ where: { payslips: { some: { employeeId: { in: ids } } } } });
  await db.attendanceRecord.deleteMany({ where: { employeeId: { in: ids } } });
  await db.payRate.deleteMany({ where: { employeeId: { in: ids } } });
  await db.employee.deleteMany({ where: { id: { in: ids } } });
  await db.project.deleteMany({ where: { name: { contains: tag } } });
  await db.financeEntry.deleteMany({ where: { description: { contains: tag } } });
  await db.$disconnect();
});

test('the dashboard shows the modules each role may open; the old executive page is gone', async ({ page, isMobile }) => {
  await as(page, 'tiles-hr', ['hr_manager'], '/');
  const tiles = page.getByTestId('module-tiles').getByRole('link');
  await expect(tiles).toHaveText(['Employees', 'Projects', 'Workload', 'Attendance', 'Payroll', 'Calendar', 'Approvals', 'Performance', 'Reports'].map((l) => new RegExp(`^${l}`)));
  await fits(page);
  if (!isMobile) await expect(page.getByText('Executive', { exact: true })).toBeVisible(); // menu group (in a drawer on phones)
  expect((await page.goto(`${ADMIN}/executive`))?.status()).toBe(404);
  await page.goto(`${ADMIN}/finance`); // HR has no finance permission
  await expect(page).toHaveURL(`${ADMIN}/`);

  await as(page, 'tiles-admin', ['admin'], '/');
  await expect(page.getByTestId('module-finance')).toBeVisible();
  await expect(page.getByTestId('tile-projects')).toBeVisible();
});

test('payroll: HR prepares and submits, an administrator approves in Approvals, payslips download, HR locks', async ({ page }, info) => {
  // Each browser project uses its own far-future period, because a period has one run.
  const month = info.project.name === 'mobile' ? '2096-02' : '2096-01';
  const emp = await db.employee.create({ data: { employeeNo: `E2E-${randomUUID().slice(0, 6).toUpperCase()}`, firstName: 'Payroll', lastName: tag } });
  await db.payRate.create({ data: { employeeId: emp.id, effectiveFrom: D('2090-01-01'), dailyRateCentavos: 60_000 } });
  await db.attendanceRecord.createMany({ data: ['05', '06', '07'].map((d) => ({ employeeId: emp.id, workDate: D(`${month}-${d}`), status: 'PRESENT' as const, workedMinutes: 480 })) });
  page.on('dialog', (d) => void d.accept());

  await as(page, 'pay-hr', ['hr_manager'], '/payroll');
  await fits(page);
  // The dev server can reload the page under load and reset the field, so confirm the date just before starting.
  const day = page.getByLabel('Any day in the pay period');
  await expect(async () => {
    await day.fill(`${month}-10`);
    await expect(day).toHaveValue(`${month}-10`, { timeout: 1_000 });
    await page.getByRole('button', { name: 'Start payroll' }).click();
    await page.waitForURL(/\/payroll\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  }).toPass({ timeout: 60_000 });
  const runUrl = page.url();
  const slip = page.getByTestId('payslips').getByRole('listitem').filter({ hasText: `Payroll ${tag}` });
  await expect(slip).toContainText('₱1,800.00'); // 3 days × ₱600
  await fits(page);
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Waiting for approval').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0); // HR cannot approve

  await as(page, 'pay-admin', ['admin'], '/approvals');
  const item = page.getByTestId('approvals').getByRole('listitem').filter({ hasText: `Payroll PR-${month}-A` });
  await item.getByRole('button', { name: 'Approve' }).click();
  await expect(item).toHaveCount(0);
  await fits(page);

  await page.goto(runUrl);
  await expect(page.getByText('Approved').first()).toBeVisible();
  const pdf = await page.request.get(await slip.getByRole('link', { name: 'Payslip PDF' }).getAttribute('href').then((h) => `${ADMIN}${h}`));
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');

  await as(page, 'pay-hr2', ['hr_manager'], runUrl.slice(ADMIN.length));
  await page.getByRole('button', { name: 'Lock payroll' }).click();
  await expect(page.getByText('Locked').first()).toBeVisible();
});

test('client projects: create, then record cost over budget', async ({ page }) => {
  await as(page, 'proj', ['admin'], '/projects/new');
  await fits(page);
  const name = `Garden ${tag}`;
  await page.getByLabel('Project name').fill(name);
  await page.getByLabel('Client', { exact: true }).fill('E2E Client');
  await page.getByLabel('Site address').fill('Rizal Ave, Puerto Princesa');
  await page.getByLabel('Budget (₱)').fill('50,000');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByLabel('Actual cost so far (₱)').fill('62500.50');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved').first()).toBeVisible();
  const row = await db.project.findFirstOrThrow({ where: { name } });
  expect([row.budgetCentavos, row.actualCentavos]).toEqual([5_000_000, 6_250_050]);
  await page.goto(`${ADMIN}/projects`);
  await expect(page.getByTestId('projects')).toContainText(name);
  await fits(page);
});

test('finance: add an expense with a receipt, see it in the month, delete it', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  await as(page, 'fin', ['admin'], '/finance/entries/new');
  const description = `Topsoil ${tag}`;
  await page.getByLabel('Category').selectOption('Plants and supplies');
  await page.getByLabel('Amount (₱)').fill('1,250.50');
  await page.getByLabel('Description').fill(description);
  await page.locator('input[type=file]').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG });
  await fits(page);
  await page.getByRole('button', { name: 'Add entry' }).click();
  await page.waitForURL(/\/finance\/entries\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('img', { name: `Receipt for ${description}` })).toBeVisible();
  await expect(page.getByText('₱1,250.50').first()).toBeVisible();

  await page.getByRole('link', { name: '← Income and expenses' }).click();
  await expect(page.getByTestId('finance-entries')).toContainText(description);
  await fits(page);
  await page.goto(`${ADMIN}/finance`);
  await expect(page.getByTestId('pnl')).toBeVisible();
  await expect(page.getByRole('img', { name: /Monthly income and expenses/ })).toBeVisible();
  await fits(page);

  await page.goto(`${ADMIN}/finance/entries`);
  await page.getByRole('link', { name: description }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.waitForURL(/\/finance\/entries$/);
  await expect(page.getByText(description)).toHaveCount(0);
});

test('calendar and workload open in both views and fit the screen', async ({ page }) => {
  await as(page, 'cal', ['hr_manager'], '/calendar');
  await expect(page.getByTestId('calendar-month')).toBeVisible();
  await fits(page);
  await page.goto(`${ADMIN}/calendar?view=week`);
  await expect(page.getByTestId('calendar-week')).toBeVisible();
  await fits(page);
  await page.goto(`${ADMIN}/workload`);
  await expect(page.getByRole('heading', { name: 'Workload' })).toBeVisible();
  await fits(page);
});

test('performance: KPIs per quarter, and HR writes then updates a review', async ({ page }, info) => {
  const now = new Date(Date.now() + 8 * 3_600_000); // Manila
  const qStart = `${now.getUTCFullYear()}-${String(Math.floor(now.getUTCMonth() / 3) * 3 + 1).padStart(2, '0')}-01`;
  const first = `Perf${info.project.name}`;
  const emp = await db.employee.create({ data: { employeeNo: `E2E-${randomUUID().slice(0, 6).toUpperCase()}`, firstName: first, lastName: tag, position: 'Landscaper' } });
  await db.attendanceRecord.createMany({ data: [
    { employeeId: emp.id, workDate: D(qStart), status: 'PRESENT' as const, workedMinutes: 480 },
    { employeeId: emp.id, workDate: new Date(D(qStart).getTime() + 86_400_000), status: 'ABSENT' as const },
  ] });

  await as(page, 'perf-hr', ['hr_manager'], '/performance');
  const card = page.getByTestId('performance').getByRole('listitem').filter({ hasText: `${first} ${tag}` });
  await expect(card).toContainText('50%'); // 1 of 2 days attended
  await expect(card).toContainText('Not reviewed');
  await fits(page);
  await card.getByRole('link').click();
  await page.waitForURL(/\/performance\/[0-9a-f-]{36}\?quarter=/);
  await expect(page.getByTestId('kpis')).toContainText('8');

  await page.getByRole('button', { name: 'Save review' }).click();
  await expect(page.getByText('Pick a rating from 1 to 5')).toBeVisible();
  await page.getByLabel(/^4 · /).check();
  await page.getByLabel('Notes').fill('Hard-working; one unexplained absence to follow up.');
  await page.getByRole('button', { name: 'Save review' }).click();
  await expect(page.getByTestId('current-review').getByRole('img', { name: /^4 of 5/ })).toBeVisible();
  await page.getByLabel(/^5 · /).check();
  await page.getByRole('button', { name: 'Update review' }).click();
  await expect(page.getByTestId('current-review').getByRole('img', { name: /^5 of 5/ })).toBeVisible();
  await fits(page);
  expect((await db.performanceReview.findFirstOrThrow({ where: { employeeId: emp.id } })).rating).toBe(5);
});

test('reports hub: each role sees only its reports, and every card opens', async ({ page }) => {
  await as(page, 'rep-shop', ['ecommerce_manager'], '/reports');
  await expect(page.getByRole('main').getByRole('link')).toHaveText(['Sales', 'Client projects', 'Website analytics']);
  await fits(page);

  await as(page, 'rep-hr', ['hr_manager'], '/reports');
  const links = page.getByRole('main').getByRole('link');
  await expect(links).toHaveText(['Payroll', 'Attendance', 'Performance', 'Workload', 'Client projects']);
  await fits(page);
  for (const href of await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')!))) {
    const res = await page.goto(`${ADMIN}${href}`);
    expect(res?.status(), href).toBe(200);
    await expect(page, href).toHaveURL(`${ADMIN}${href}`); // not bounced back to the dashboard
  }

  // Roles without reports.read are sent back to the dashboard: covered for every role by permissions.spec.ts.
});
