import { ROLES, expandGrants } from '@greenscape/database/rbac';
import type { MeResponse } from '@greenscape/validation';
import { describe, expect, it } from 'vitest';
import { tilesFor } from '../../apps/admin/lib/modules';

const as = (role: keyof typeof ROLES) => ({ permissions: expandGrants(ROLES[role]) }) as unknown as MeResponse;

describe('dashboard module tiles', () => {
  it('shows only shipped modules the role may open', () => {
    expect(tilesFor(as('hr_manager')).map((t) => t.label)).toEqual(['Employees', 'Projects', 'Workload', 'Attendance', 'Payroll', 'Calendar', 'Approvals', 'Performance', 'Reports']);
    expect(tilesFor(as('inventory_staff')).map((t) => t.label)).toEqual(['Inventory']);
    expect(tilesFor(as('content_manager'))).toEqual([]);
  });

  it('carries the badge of the matching menu entry', () => {
    const tiles = tilesFor(as('admin'), { stock: 3, corrections: 2 });
    expect(tiles.find((t) => t.label === 'Inventory')?.badge).toBe(3);
    expect(tiles.find((t) => t.label === 'Attendance')?.badge).toBe(2);
    expect(tiles.find((t) => t.label === 'Employees')?.badge).toBeUndefined();
  });
});
