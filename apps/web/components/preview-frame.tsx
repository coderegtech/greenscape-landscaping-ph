'use client';
import { useEffect } from 'react';

/** Draft banner, scroll to the section being edited, and keep the frame on this page (a link would lose the token). */
export function PreviewFrame({ focus }: { focus?: string }) {
  useEffect(() => {
    const stop = (e: Event) => {
      if (e.type === 'submit' || (e.target as Element).closest('a[href]')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener('click', stop, true);
    document.addEventListener('submit', stop, true);
    return () => {
      document.removeEventListener('click', stop, true);
      document.removeEventListener('submit', stop, true);
    };
  }, []);

  useEffect(() => {
    const el = focus ? document.querySelector<HTMLElement>(`[data-cms-section="${CSS.escape(focus)}"]`) : null;
    if (!el) return;
    el.style.outline = '3px dashed var(--gs-signal)';
    el.style.outlineOffset = '-3px';
    el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    return () => { el.style.outline = ''; };
  }, [focus]);

  return (
    <p role="status" className="sticky top-0 z-50 bg-ink px-4 py-2 text-center text-sm text-paper">
      Draft preview. Visitors do not see these changes until they are published.
    </p>
  );
}
