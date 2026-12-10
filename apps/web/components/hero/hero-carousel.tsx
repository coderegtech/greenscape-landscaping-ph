'use client';
import { Pause, Play } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { MediaRef } from '@/lib/cms';
import { HeroWindow } from './hero-window';
import { focal } from '@/lib/focal';

const OPEN_MS = 4500;
const SHUT_MS = 1500; // long enough for the leaves to close before the photo changes
const REDUCE = '(prefers-reduced-motion: reduce)';
const onReduceChange = (cb: () => void) => {
  const m = matchMedia(REDUCE);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};

/**
 * The hero window: it closes, the next hero slide photo (the old site's carousel images, from the CMS) fades in, and it
 * opens again.
 * Accessible carousel pattern: a pause/play button (WCAG 2.2.2) shown only on keyboard focus, no pagination dots, hidden slides are aria-hidden. It pauses while hovered or focused and never auto-plays under reduced motion. The first photo is the
 * server-rendered LCP image; the rest load lazily.
 */
export function HeroCarousel({ photos }: { photos: MediaRef[] }) {
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState(false);
  const [broken, setBroken] = useState<string[]>([]); // photos whose file is missing are skipped
  const live = photos.filter((p) => !broken.includes(p.url));
  const active = at % (live.length || 1);
  const [choice,setChoice] = useState<boolean | null>(null); // the visitor's pause/play, once they press it
  const [held, setHeld] = useState(false); // hover or keyboard focus inside
  const reduce = useSyncExternalStore(onReduceChange, () => matchMedia(REDUCE).matches, () => false);
  const playing = choice ?? !reduce;
  useEffect(() => {
    if (!playing || held) return;
    const t = setTimeout(() => {
      if (shut) setAt((i) => i + 1);
      setShut(!shut);
    }, shut ? SHUT_MS : OPEN_MS);
    return () => clearTimeout(t);
  }, [shut, playing, held]);

  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label="Garden photographs"
      className="absolute inset-0"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHeld(false)}
    >
      {/* photos fill the opening below the transom (the fanlight stays see-through); the open leaves reach past it */}
      <div className="absolute inset-x-0 top-[37.43%] bottom-0 overflow-clip rounded-b-md bg-paper-3">
        {live.map((p, i) => (
          <div key={p.url} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${live.length}`} aria-hidden={i !== active} className="bh-slide absolute inset-0" data-active={i === active || undefined}>
            <Image src={p.url} alt={p.alt} fill priority={i === 0} sizes="(min-width: 64rem) 34rem, 90vw" placeholder={p.blurDataUrl ? 'blur' : 'empty'} blurDataURL={p.blurDataUrl} className="object-cover" style={{ objectPosition: focal(p) }} onError={() => setBroken((b) => [...b, p.url])} />
          </div>
        ))}
      </div>
      <HeroWindow shut={shut && playing && !held} />
      {/* hidden until keyboard focus: moving content still needs a way to pause (WCAG 2.2.2) */}
      <button type="button" onClick={() => setChoice(!playing)} aria-label={playing ? 'Pause slideshow' : 'Play slideshow'} className="absolute right-4 bottom-4 z-10 grid size-9 pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100 place-items-center rounded-full bg-paper/85 text-ink shadow-soft">
        {playing ? <Pause aria-hidden className="size-3.5" /> : <Play aria-hidden className="size-3.5" />}
      </button>
    </div>
  );
}
