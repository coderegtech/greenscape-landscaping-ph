import { z } from '@greenscape/validation';

// Mirrors `view` in apps/api/src/modules/projects/routes.ts. Money is integer centavos.
export const Project = z.object({
  id: z.string(), number: z.string(), name: z.string(), clientName: z.string(), customerId: z.string().nullable(), siteAddress: z.string(),
  status: z.enum(['PLANNED', 'ACTIVE', 'ON_HOLD', 'DONE']), startDate: z.string().nullable(), endDate: z.string().nullable(),
  budgetCentavos: z.number(), actualCentavos: z.number(), notes: z.string().nullable(),
  quotation: z.object({ id: z.string(), number: z.string() }).nullable(),
  crew: z.array(z.object({ id: z.string(), name: z.string(), position: z.string().nullable() })),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof Project>;
export const PROJECT_TONE = { PLANNED: 'gray', ACTIVE: 'green', ON_HOLD: 'orange', DONE: 'blue' } as const;
/** 12345 centavos → "123.45" for a form field. */
export const pesosText = (c: number) => (c / 100).toFixed(2);
export const day = (ymd: string | null) => (ymd ? new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
