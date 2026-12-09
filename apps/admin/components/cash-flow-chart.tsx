import type { Month } from '@/lib/finance';
import { monthName } from '@/lib/finance';

const W = 600, H = 220, PAD = 24;

/** Income and expense bars per month, with the running balance as a line. The P&L table beside it holds the same numbers. */
export function CashFlowChart({ months, label }: { months: Month[]; label: string }) {
  const top = Math.max(1, ...months.flatMap((m) => [m.income, m.expenses, Math.abs(m.balance)]));
  const hasNegative = months.some((m) => m.balance < 0);
  const zero = hasNegative ? PAD + (H - 2 * PAD) / 2 : H - PAD;
  const scale = (v: number) => (v / top) * (zero - PAD);
  const slot = (W - 2 * PAD) / months.length;
  const bar = slot * 0.32;
  const points = months.map((m, i) => `${PAD + slot * i + slot / 2},${zero - scale(m.balance)}`).join(' ');
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="h-auto w-full">
        <line x1={PAD} x2={W - PAD} y1={zero} y2={zero} stroke="currentColor" className="text-rule-strong" />
        {months.map((m, i) => {
          const x = PAD + slot * i + slot / 2;
          return (
            <g key={m.month}>
              <rect className="tone-green" fill="var(--tone-ink)" x={x - bar - 1} y={zero - scale(m.income)} width={bar} height={scale(m.income)} rx={2} />
              <rect className="tone-orange" fill="var(--tone-ink)" x={x + 1} y={zero - scale(m.expenses)} width={bar} height={scale(m.expenses)} rx={2} />
              <text x={x} y={H - 6} textAnchor="middle" className="fill-muted text-[11px]">{monthName(m.month).slice(0, 1)}</text>
            </g>
          );
        })}
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth={2} className="text-ink" />
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        <span className="flex items-center gap-1.5"><span className="tone-green size-2.5 rounded-sm bg-(--tone-ink)" />Income</span>
        <span className="flex items-center gap-1.5"><span className="tone-orange size-2.5 rounded-sm bg-(--tone-ink)" />Expenses</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-ink" />Running balance since January</span>
      </figcaption>
    </figure>
  );
}
