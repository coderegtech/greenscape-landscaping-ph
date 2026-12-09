import { EmptyState, PageHeader } from '@greenscape/ui/layout/dashboard';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { iconFor } from '@/lib/nav-icons';
import { reportsFor } from '@/lib/reports';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Reports' };
export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const me = await getStaff();
  if (!me || !can(me, 'reports.read')) redirect('/');
  const reports = reportsFor(me);
  const groups = [...new Set(reports.map((r) => r.group))];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Reports" description="Every report you can open, in one place. Downloads are on each report's page." />
      {groups.map((g) => (
        <section key={g} aria-labelledby={`g-${g}`} className="flex flex-col gap-3">
          <h3 id={`g-${g}`} className="font-semibold">{g}</h3>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid={`reports-${g.toLowerCase()}`}>
            {reports.filter((r) => r.group === g).map((r) => {
              const Icon = iconFor(r.icon);
              return (
                <li key={r.href} className="relative flex gap-3 rounded-2xl border border-rule bg-paper-3 p-4 hover:bg-paper-2">
                  <Icon aria-hidden className="tone-green mt-0.5 size-6 shrink-0 text-(--tone-ink)" strokeWidth={1.75} />
                  <span className="flex min-w-0 flex-col gap-1">
                    <Link href={r.href} className="font-semibold text-ink no-underline after:absolute after:inset-0">{r.title}</Link>
                    <span className="text-sm text-ink-2">{r.about}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {reports.length === 0 && <EmptyState variant="orders" title="No reports for your role">Ask an administrator if you need one.</EmptyState>}
    </div>
  );
}
