import { ROLES, expandGrants, type RoleKey } from '@greenscape/database/rbac';
import { describe, expect, it } from 'vitest';
import { ADMIN_IA } from '../../apps/admin/lib/nav';
import { REPORTS, reportsFor } from '../../apps/admin/lib/reports';

const as = (role: RoleKey) => ({ permissions: [...expandGrants(ROLES[role])] });

describe('reports hub', () => {
  it('lists only the reports a role may open', () => {
    expect(reportsFor(as('hr_manager')).map((r) => r.title)).toEqual(['Payroll', 'Attendance', 'Performance', 'Workload', 'Client projects']);
    expect(reportsFor(as('ecommerce_manager')).map((r) => r.title)).toEqual(['Sales', 'Client projects', 'Website analytics']);
    expect(reportsFor(as('admin'))).toHaveLength(REPORTS.length);
  });
  it('every role that can open the hub has at least one report there', () => {
    for (const role of Object.keys(ROLES) as RoleKey[]) {
      if (as(role).permissions.includes('reports.read')) expect(reportsFor(as(role)).length, role).toBeGreaterThan(0);
    }
  });
  it('links only to pages that exist in the menu', () => {
    const hrefs = new Set(ADMIN_IA.flatMap((g) => g.items).filter((i) => i.ready).map((i) => i.href));
    for (const r of REPORTS) expect(hrefs.has(r.href), r.href).toBe(true);
  });
});
