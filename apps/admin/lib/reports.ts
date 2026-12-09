import type { MeResponse } from '@greenscape/validation';

// Every report in the admin, grouped for the hub. Each needs its own permission; the hub shows only those the person
// may open. Links go to the existing pages (downloads live there), so nothing is computed twice.
export const REPORTS = [
  { group: 'Money', title: 'Profit and loss', href: '/finance', permission: 'finance.read', icon: 'finance', about: 'Monthly income, expenses and net profit, cash-flow chart and totals by category.' },
  { group: 'Money', title: 'Sales', href: '/reports/sales', permission: 'reports.sales', icon: 'sales', about: 'Orders, refunds, best-selling products and delivery areas for any dates. CSV or Excel.' },
  { group: 'Money', title: 'Payroll', href: '/payroll', permission: 'payroll.read', icon: 'payroll', about: 'Semi-monthly payroll runs with each payslip; PDFs once approved.' },
  { group: 'People', title: 'Attendance', href: '/reports/attendance', permission: 'reports.attendance', icon: 'report', about: 'Hours, lateness, absences and leave per employee for any dates. CSV or Excel.' },
  { group: 'People', title: 'Performance', href: '/performance', permission: 'performance.read', icon: 'performance', about: 'Quarterly attendance, punctuality, hours and projects per employee, with reviews.' },
  { group: 'People', title: 'Workload', href: '/workload', permission: 'employees.read', icon: 'workload', about: 'Scheduled hours and projects per person for a week; who is over or under capacity.' },
  { group: 'Operations', title: 'Client projects', href: '/projects', permission: 'projects.read', icon: 'jobs', about: 'Every job with its status, dates, crew, and budget against actual cost.' },
  { group: 'Operations', title: 'Website analytics', href: '/analytics', permission: 'analytics.read', icon: 'analytics', about: 'Visitors, page views, sources and devices on the public website.' },
] as const;

export function reportsFor(me: Pick<MeResponse, 'permissions'>) {
  return REPORTS.filter((r) => me.permissions.includes(r.permission));
}
