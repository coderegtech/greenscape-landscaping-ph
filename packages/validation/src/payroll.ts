import { z } from 'zod';
import { Ymd } from './hr.ts';
import { Pesos } from './projects.ts';

// Deduction rule configs. Amounts are centavos (monthly unless the name says otherwise); rates are fractions (0.05 = 5%).
const Cents = z.number().int().min(0);
const Rate = z.number().min(0).max(1);
export const DEDUCTION_CONFIGS = {
  sss: z.object({ rate: Rate, mscMin: Cents, mscMax: Cents, mscStep: Cents.min(1) }).refine((c) => c.mscMax >= c.mscMin, 'mscMax is below mscMin'),
  philhealth: z.object({ rate: Rate, employeeShare: Rate, floor: Cents, ceiling: Cents }).refine((c) => c.ceiling >= c.floor, 'ceiling is below floor'),
  pagibig: z.object({ rate: Rate, lowRate: Rate, lowThreshold: Cents, cap: Cents }),
  /** Semi-monthly withholding: tax = base + (taxable − over) × rate for the highest bracket with over < taxable. */
  tax: z.object({ brackets: z.array(z.object({ over: Cents, base: Cents, rate: Rate })).min(1).refine((b) => b.every((x, i) => i === 0 || x.over > b[i - 1]!.over), 'Brackets must go up') }),
} as const;
export type DeductionKind = keyof typeof DEDUCTION_CONFIGS;
export const DEDUCTION_KINDS = Object.keys(DEDUCTION_CONFIGS) as DeductionKind[];
export const DEDUCTION_LABELS: Record<DeductionKind, string> = { sss: 'SSS', philhealth: 'PhilHealth', pagibig: 'Pag-IBIG', tax: 'Withholding tax' };
export interface DeductionConfig { sss: z.infer<typeof DEDUCTION_CONFIGS.sss>; philhealth: z.infer<typeof DEDUCTION_CONFIGS.philhealth>; pagibig: z.infer<typeof DEDUCTION_CONFIGS.pagibig>; tax: z.infer<typeof DEDUCTION_CONFIGS.tax> }

export const DeductionRuleInput = z.object({ effectiveFrom: Ymd, config: z.unknown() });
export const PayRateInput = z.object({ dailyRate: Pesos, effectiveFrom: Ymd });
export const PayrollRunCreate = z.object({ date: Ymd });
export const PAYROLL_STATUSES = { DRAFT: 'Draft', SUBMITTED: 'Waiting for approval', APPROVED: 'Approved', LOCKED: 'Locked' } as const;
