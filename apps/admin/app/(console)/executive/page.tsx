import { PageHeader } from '@greenscape/ui/layout/dashboard';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { tilesFor } from '@/lib/executive';
import { iconFor } from '@/lib/nav-icons';
import { badgesFrom, getOverview } from '@/lib/overview';
import { getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Executive dashboard' };
export const dynamic = 'force-dynamic';

// The bell and profile menu sit in the shell's top bar on every page, this one included.
export default async function ExecutiveDashboard() {
  const me = await getStaff();
  if (!me) redirect('/');
  const tiles = tilesFor(me, badgesFrom(await getOverview()));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Executive dashboard" />
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 sm:gap-4 xl:grid-cols-6" data-testid="executive-tiles">
        {tiles.map((t) => {
          const Icon = iconFor(t.icon);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                className="press relative flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-2xl border border-rule bg-paper-3 p-2 text-center text-sm font-medium text-ink no-underline hover:bg-paper-2 sm:text-base"
                data-testid={`exec-${t.label.toLowerCase()}`}
              >
                <Icon aria-hidden className="tone-green size-7 text-(--tone-ink)" strokeWidth={1.75} />
                <span className="max-w-full truncate">{t.label}</span>
                {!!t.badge && (
                  <span className="tabular absolute top-2 right-2 rounded-pill bg-signal px-1.5 text-xs leading-5 font-bold text-signal-ink">
                    {t.badge > 99 ? '99+' : t.badge}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
