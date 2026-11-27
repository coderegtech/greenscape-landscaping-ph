'use client';
import { useEffect } from 'react';

const NEW = '[data-reveal]:not([data-revealed]):not([data-pending]), [data-stagger] > :not([data-revealed]):not([data-pending])';
const EASE = 'cubic-bezier(0.33, 1, 0.68, 1)'; // ease-out: moves at once, settles softly
const DURATION = 1000;
const STAGGER = 90; // ms between siblings in a row

/** Where each kind starts (theme.css documents the directions); it always ends at the element's own style. */
function from(kind: string, y: string, x: string): Keyframe {
  switch (kind) {
    case 'down': return { opacity: 0, transform: `translateY(calc(${y} * -1))` };
    case 'left': return { opacity: 0, transform: `translateX(${x})` };
    case 'right': return { opacity: 0, transform: `translateX(calc(${x} * -1))` };
    case 'scale': return { opacity: 0, transform: 'scale(0.92)' };
    case 'fade': return { opacity: 0 };
    case 'mask': return { opacity: 0, clipPath: 'inset(0 0 30% 0)' };
    default: return { opacity: 0, transform: `translateY(${y})` };
  }
}

/** Plays one reveal: slides and fades in once, staggered by its --i. Web Animations, so the element's own CSS transitions (hover lifts) stay untouched. */
function play(el: HTMLElement) {
  el.removeAttribute('data-pending');
  el.setAttribute('data-revealed', '');
  const root = getComputedStyle(document.documentElement);
  const kind = el.dataset.reveal ?? el.parentElement?.dataset.stagger ?? 'rise';
  const delay = Math.min(Number(getComputedStyle(el).getPropertyValue('--i')) || 0, 6) * STAGGER;
  const timing: KeyframeAnimationOptions = { duration: DURATION, delay, easing: EASE, fill: 'backwards' };
  el.animate([from(kind, root.getPropertyValue('--reveal-y').trim() || '48px', root.getPropertyValue('--reveal-x').trim() || '64px'), {}], timing);
  // mask: the photo inside also settles from a slight zoom while the frame opens
  if (kind === 'mask' && el.firstElementChild) el.firstElementChild.animate([{ transform: 'scale(1.12)' }, {}], { ...timing, duration: DURATION + 300 });
}

/**
 * Mounted once per app. Scroll reveals ([data-reveal], [data-stagger] children; reveal.tsx): content already on screen
 * is left alone (it paints immediately, never delaying LCP); content below the fold is marked `data-pending` (hidden by
 * theme.css) and plays a one-time slide-and-fade when it scrolls into view. Played reveals get `data-revealed` and are
 * never hidden again. JavaScript off or reduced motion: nothing is hidden at all.
 */
export function RevealLatch() {
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Fire once the element is a little way up the screen, so the motion happens where the eye is.
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          io.unobserve(e.target);
          play(e.target as HTMLElement);
        }
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    let frame = 0;
    const scan = () => {
      frame = 0;
      document.querySelectorAll<HTMLElement>(NEW).forEach((el) => {
        const r = el.getBoundingClientRect();
        // Not rendered yet (streamed in a hidden container) or hidden at this breakpoint: decide on a later scan.
        if (!r.width && !r.height) return;
        // On screen right now: leave it visible, never flash it out.
        if (r.top < innerHeight) return el.setAttribute('data-revealed', '');
        el.setAttribute('data-pending', '');
        io.observe(el);
      });
    };
    // New reveals arrive with route changes, filters and "show more": pick them up once per frame.
    const mo = new MutationObserver(() => {
      frame ||= requestAnimationFrame(scan);
    });
    scan();
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      io.disconnect();
      cancelAnimationFrame(frame);
      // Never leave content hidden behind an unmounted observer.
      document.querySelectorAll('[data-pending]').forEach((el) => el.removeAttribute('data-pending'));
    };
  }, []);
  return null;
}
