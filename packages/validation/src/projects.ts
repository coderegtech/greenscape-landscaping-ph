import { z } from 'zod';
import { Ymd } from './hr.ts';

export const PROJECT_STATUSES = { PLANNED: 'Planned', ACTIVE: 'Active', ON_HOLD: 'On hold', DONE: 'Done' } as const;
export type ProjectStatus = keyof typeof PROJECT_STATUSES;

/** "1,250.50" or 1250.5 pesos → 125050 centavos, exactly (no float rounding). Money is stored as integer centavos. */
export const Pesos = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).replace(/[₱,\s]/g, ''))
  .refine((s) => /^\d{1,9}(\.\d{1,2})?$/.test(s), 'Enter an amount in pesos, like 1250.50')
  .transform((s) => { const [whole, frac = ''] = s.split('.'); return Number(whole) * 100 + Number(frac.padEnd(2, '0')); })
  .refine((c) => c <= 2_000_000_000, 'Too large');

const optDate = Ymd.nullish().or(z.literal('').transform(() => null));
const optText = (max: number) => z.string().trim().max(max).nullish().or(z.literal('').transform(() => null));

export const ProjectInput = z
  .object({
    name: z.string().trim().min(2).max(120),
    clientName: z.string().trim().min(2).max(120),
    siteAddress: z.string().trim().min(3).max(300),
    status: z.enum(Object.keys(PROJECT_STATUSES) as [ProjectStatus, ...ProjectStatus[]]).default('PLANNED'),
    startDate: optDate,
    endDate: optDate,
    budget: Pesos.default(0),
    actual: Pesos.default(0),
    notes: optText(4000),
    crew: z.array(z.string().uuid()).max(50).default([]),
  })
  .refine((p) => !p.startDate || !p.endDate || p.endDate >= p.startDate, { message: 'The end date is before the start date', path: ['endDate'] });
export type ProjectInput = z.infer<typeof ProjectInput>;

/** Create from an accepted quotation: client, site and customer come from the quotation; anything given here overrides. */
export const ProjectFromQuotation = z.object({ quotationId: z.string().uuid() });

export const ProjectListQuery = z.object({
  status: z.enum(Object.keys(PROJECT_STATUSES) as [ProjectStatus, ...ProjectStatus[]]).optional(),
  q: z.string().trim().max(100).optional(),
});
