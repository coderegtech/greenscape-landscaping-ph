/**
 * Arched casement window over the hero photo: a fixed frame and sunburst fanlight above two leaves hinged on the outer
 * edges, which swing open towards the viewer (.hw-leaf in app/globals.css). Positions are in the 500×700 frame viewBox.
 */
export function HeroWindow({ shut }: { shut: boolean }) {
  return (
    <div aria-hidden data-shut={shut || undefined} className="pointer-events-none absolute inset-0 [perspective:1200px]">
      <svg viewBox="0 0 500 700" fill="none" stroke="var(--gs-ink)" className="absolute inset-0 size-full">
        <path d="M10 690V250a240 240 0 0 1 480 0v440Z" strokeWidth="20" />
        <path d="M10 250h480" strokeWidth="22" />
        <path d="M250 250V10M250 250 80 80M250 250 420 80" strokeWidth="9" />
      </svg>
      <Leaf side="l" />
      <Leaf side="r" />
    </div>
  );
}

function Leaf({ side }: { side: 'l' | 'r' }) {
  return (
    <div className={`hw-leaf hw-leaf-${side} absolute top-[37.43%] h-[59.71%] w-[46%] ${side === 'l' ? 'left-[4%]' : 'left-1/2'}`}>
      <svg viewBox="0 0 230 418" fill="none" stroke="var(--gs-ink)" className="size-full">
        {/* glass, sash, glazing bars, handle by the meeting edge */}
        <path d="M8 8h214v402H8Z" strokeWidth="16" fill="rgb(255 255 255 / 0.1)" />
        <path d="M115 8v402M8 142h214M8 276h214" strokeWidth="7" />
        <path d={side === 'l' ? 'M203 190v44' : 'M27 190v44'} strokeWidth="7" strokeLinecap="round" />
      </svg>
    </div>
  );
}
