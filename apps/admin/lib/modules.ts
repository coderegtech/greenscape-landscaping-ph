import type { MeResponse } from '@greenscape/validation';
import { ADMIN_IA, type NavBadges } from './nav';

// Module tiles on the dashboard, in display order. Icon, permission, badge and `ready` come from the ADMIN_IA entry with the
// same href, so a tile shows only when its page has shipped and the person may open it.
const TILES = [
  { label: 'Employees', href: '/employees' },
  { label: 'Finance', href: '/finance' },
  { label: 'Sales', href: '/reports/sales' },
  { label: 'Projects', href: '/projects' },
  { label: 'Workload', href: '/workload' },
  { label: 'Attendance', href: '/attendance' },
  { label: 'Inventory', href: '/inventory' },
  { label: 'Payroll', href: '/payroll' },
  { label: 'Calendar', href: '/calendar' },
  { label: 'Approvals', href: '/approvals' },
  { label: 'Performance', href: '/performance' },
  { label: 'Reports', href: '/reports' },
];

const items = ADMIN_IA.flatMap((g) => g.items);

export function tilesFor(me: MeResponse, badges: NavBadges = {}) {
  return TILES.flatMap((t) => {
    const i = items.find((x) => x.href === t.href);
    if (!i?.ready || !me.permissions.includes(i.permission)) return [];
    return [{ ...t, icon: i.icon, badge: i.badge ? badges[i.badge] : undefined }];
  });
}
