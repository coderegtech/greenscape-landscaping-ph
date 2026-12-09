import Link from 'next/link';
import type { tilesFor } from '@/lib/modules';
import { iconFor } from '@/lib/nav-icons';

/** The business modules as icon tiles with what is waiting behind each: 3 across on phones, up to 6 on wide screens. */
export function ModuleGrid({ tiles }: { tiles: ReturnType<typeof tilesFor> }) {
  return (
    <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 xl:grid-cols-6" data-testid="module-tiles">
      {tiles.map((t) => {
        const Icon = iconFor(t.icon);
        return (
          <li key={t.href}>
            <Link
              href={t.href}
              className="press relative flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-2xl border border-rule bg-paper-3 p-2 text-center text-sm font-medium text-ink no-underline hover:bg-paper-2 sm:text-base"
              data-testid={`module-${t.label.toLowerCase()}`}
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
  );
}
