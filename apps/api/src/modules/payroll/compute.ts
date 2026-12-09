// Payroll arithmetic, all in integer centavos. Pure: the routes load inputs and store the result.
import type { DeductionConfig } from '@greenscape/validation';

export const MINUTES_PER_DAY = 480; // the daily rate buys 8 hours

/** The semi-monthly period containing a date: the 1st–15th or the 16th–last day. */
export function periodOf(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  const mm = String(m).padStart(2, '0');
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= 15
    ? { start: `${y}-${mm}-01`, end: `${y}-${mm}-15`, number: `PR-${y}-${mm}-A` }
    : { start: `${y}-${mm}-16`, end: `${y}-${mm}-${last}`, number: `PR-${y}-${mm}-B` };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Employee shares for one semi-monthly period. Contributions are monthly: half is taken each period. */
export function deductions(gross: number, c: DeductionConfig) {
  if (gross <= 0) return { sss: 0, philhealth: 0, pagibig: 0, tax: 0 };
  // shortcut: the monthly base is this period's gross × 2; true-up against the actual month when that matters.
  const monthly = gross * 2;
  const msc = clamp(Math.round(monthly / c.sss.mscStep) * c.sss.mscStep, c.sss.mscMin, c.sss.mscMax);
  const sss = Math.round((msc * c.sss.rate) / 2);
  const philhealth = Math.round((clamp(monthly, c.philhealth.floor, c.philhealth.ceiling) * c.philhealth.rate * c.philhealth.employeeShare) / 2);
  const pagibig = Math.round((Math.min(monthly, c.pagibig.cap) * (monthly <= c.pagibig.lowThreshold ? c.pagibig.lowRate : c.pagibig.rate)) / 2);
  const taxable = Math.max(0, gross - sss - philhealth - pagibig);
  const bracket = [...c.tax.brackets].reverse().find((b) => taxable > b.over) ?? c.tax.brackets[0]!;
  const tax = Math.round(bracket.base + Math.max(0, taxable - bracket.over) * bracket.rate);
  return { sss, philhealth, pagibig, tax };
}

export interface PayInput { dailyRate: number; workedMinutes: number; paidLeaveDays: number }
/** Basic pay for minutes worked plus paid leave, then deductions. Overtime and holiday premiums are not paid here (v1). */
export function payslip(i: PayInput, c: DeductionConfig) {
  const basic = Math.round((i.workedMinutes * i.dailyRate) / MINUTES_PER_DAY);
  const leavePay = Math.round(i.paidLeaveDays * i.dailyRate);
  const gross = basic + leavePay;
  const d = deductions(gross, c);
  return { basic, leavePay, gross, ...d, net: gross - d.sss - d.philhealth - d.pagibig - d.tax };
}
