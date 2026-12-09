import { z } from '@greenscape/validation';

export const RUN_TONE = { DRAFT: 'gray', SUBMITTED: 'orange', APPROVED: 'green', LOCKED: 'blue' } as const;
export const RunRow = z.object({ id: z.string(), number: z.string(), periodStart: z.string(), periodEnd: z.string(), status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'LOCKED']), employees: z.number(), grossCentavos: z.number(), netCentavos: z.number() });
export const c2p = (c: number) => c / 100; // centavos → pesos for peso()
export const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Deduction rules store centavos and fractions (0.05 = 5%); staff type and read pesos and percents.
export type Unit = 'peso' | 'pct';
const MAX_PESOS = 10_000_000;
export const shown = (v: unknown, unit: Unit) => (typeof v !== 'number' ? '' : unit === 'peso' ? (v / 100).toFixed(2) : String(+(v * 100).toFixed(4)));
/** Typed text → stored number (centavos or fraction), or a message saying what is wrong. */
export function parseField(raw: string, unit: Unit): number | string {
  const s = raw.replace(/[₱%,\s]/g, '');
  if (!s) return 'Enter an amount.';
  if (s.startsWith('-')) return 'This cannot be negative.';
  if (!/^\d*\.?\d+$/.test(s)) return unit === 'peso' ? 'Enter pesos, like 1,500.00.' : 'Enter a percent, like 5 or 4.5.';
  const n = Number(s);
  if (unit === 'pct') return n > 100 ? 'A percent cannot be more than 100.' : +(n / 100).toFixed(6);
  if ((s.split('.')[1]?.length ?? 0) > 2) return 'Use at most 2 decimal places.';
  return n > MAX_PESOS ? `That is over ₱${MAX_PESOS.toLocaleString('en-PH')}. Check the amount.` : Math.round(n * 100);
}
