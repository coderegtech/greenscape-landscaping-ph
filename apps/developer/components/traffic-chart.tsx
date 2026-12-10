const W = 640, H = 220, L = 40, R = 12, T = 12, B = 28;

/** Requests per 5-minute bucket: one series, so the card title names it. Hover a point for its value. */
export function TrafficChart({ series }: { series: { label: string; n: number }[] }) {
  const top = Math.max(4, ...series.map((p) => p.n));
  const x = (i: number) => L + (series.length > 1 ? (i / (series.length - 1)) * (W - L - R) : (W - L - R) / 2);
  const y = (n: number) => H - B - (n / top) * (H - T - B);
  const total = series.reduce((a, p) => a + p.n, 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Requests per 5 minutes: ${total} in total, at most ${Math.max(0, ...series.map((p) => p.n))} in one interval`} className="h-auto w-full px-2 pt-2">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={L} x2={W - R} y1={y(top * f)} y2={y(top * f)} className="stroke-rule" strokeDasharray={f ? '3 4' : undefined} />
          <text x={L - 8} y={y(top * f) + 4} textAnchor="end" className="fill-muted text-[11px]">{Math.round(top * f)}</text>
        </g>
      ))}
      <polyline points={series.map((p, i) => `${x(i)},${y(p.n)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />
      {series.map((p, i) => (
        <g key={i} className="group">
          <rect x={x(i) - (W - L - R) / series.length / 2} y={T} width={(W - L - R) / series.length} height={H - T - B} fill="transparent" />
          <circle cx={x(i)} cy={y(p.n)} r={4} fill="var(--accent)" className={series.length > 12 ? 'opacity-0 group-hover:opacity-100' : undefined} />
          <title>{`${p.label}: ${p.n} requests`}</title>
        </g>
      ))}
      {[0, series.length - 1].map((i) => series[i] && <text key={i} x={x(i)} y={H - 8} textAnchor={i ? 'end' : 'start'} className="fill-muted text-[11px]">{series[i].label}</text>)}
    </svg>
  );
}
