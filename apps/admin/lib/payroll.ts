import { z } from '@greenscape/validation';

export const RUN_TONE = { DRAFT: 'gray', SUBMITTED: 'orange', APPROVED: 'green', LOCKED: 'blue' } as const;
export const RunRow = z.object({ id: z.string(), number: z.string(), periodStart: z.string(), periodEnd: z.string(), status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'LOCKED']), employees: z.number(), grossCentavos: z.number(), netCentavos: z.number() });
export const c2p = (c: number) => c / 100; // centavos → pesos for peso()
export const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
