import Link from 'next/link';
import type { tilesFor } from '@/lib/modules';
import { iconFor } from '@/lib/nav-icons';

/** The business modules as small icon-and-label links, with what is waiting behind each. */
export function ModuleGrid({ tiles }: { tiles: ReturnType<typeof tilesFor> }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2" data-testid="module-tiles">
      {tiles.map((t) => {
        const Icon = iconFor(t.icon);
        return (
          <li key={t.href}>
            <Link
              href={t.href}
              className="press flex min-h-11 items-center gap-2 rounded-xl border border-rule bg-paper-3 px-3 py-2 text-sm font-medium text-ink no-underline hover:bg-paper-2"
              data-testid={`module-${t.label.toLowerCase()}`}
            >
              <Icon aria-hidden className="tone-green size-4 shrink-0 text-(--tone-ink)" strokeWidth={2} />
              <span className="min-w-0 flex-1 truncate">{t.label}</span>
              {!!t.badge && (
                <span className="tabular shrink-0 rounded-pill bg-signal px-1.5 text-xs leading-5 font-bold text-signal-ink">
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
