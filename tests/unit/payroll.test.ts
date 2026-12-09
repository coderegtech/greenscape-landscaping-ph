import { DEDUCTION_CONFIGS, type DeductionConfig } from '@greenscape/validation';
import { describe, expect, it } from 'vitest';
import { payslip, periodOf } from '../../apps/api/src/modules/payroll/compute.ts';

// The starting rules the payroll migration inserts.
const RULES: DeductionConfig = {
  sss: DEDUCTION_CONFIGS.sss.parse({ rate: 0.05, mscMin: 500000, mscMax: 3500000, mscStep: 50000 }),
  philhealth: DEDUCTION_CONFIGS.philhealth.parse({ rate: 0.05, employeeShare: 0.5, floor: 1000000, ceiling: 10000000 }),
  pagibig: DEDUCTION_CONFIGS.pagibig.parse({ rate: 0.02, lowRate: 0.01, lowThreshold: 150000, cap: 1000000 }),
  tax: DEDUCTION_CONFIGS.tax.parse({ brackets: [{ over: 0, base: 0, rate: 0 }, { over: 1041700, base: 0, rate: 0.15 }, { over: 1666700, base: 93750, rate: 0.2 }, { over: 3333300, base: 427070, rate: 0.25 }, { over: 8333300, base: 1677070, rate: 0.3 }, { over: 33333300, base: 9177070, rate: 0.35 }] }),
};

describe('payroll periods', () => {
  it('splits each month at the 15th', () => {
    expect(periodOf('2026-12-20')).toEqual({ start: '2026-12-16', end: '2026-12-31', number: 'PR-2026-12-B' });
    expect(periodOf('2027-02-03')).toEqual({ start: '2027-02-01', end: '2027-02-15', number: 'PR-2027-02-A' });
    expect(periodOf('2028-02-20').end).toBe('2028-02-29');
  });
});

describe('payslip (centavos)', () => {
  it('₱800/day, 11 days worked, half a day of leave: contributions, no tax', () => {
    // gross ₱9,200 → monthly ₱18,400 → SSS MSC ₱18,500.
    expect(payslip({ dailyRate: 80000, workedMinutes: 11 * 480, paidLeaveDays: 0.5 }, RULES)).toEqual({
      basic: 880000, leavePay: 40000, gross: 920000, sss: 46250, philhealth: 23000, pagibig: 10000, tax: 0, net: 840750,
    });
  });

  it('₱3,000/day for 13 days: SSS and Pag-IBIG at their caps, 25% tax bracket', () => {
    // taxable ₱37,050 → ₱4,270.70 + 25% × (₱37,050 − ₱33,333) = ₱5,199.95.
    expect(payslip({ dailyRate: 300000, workedMinutes: 13 * 480, paidLeaveDays: 0 }, RULES)).toEqual({
      basic: 3900000, leavePay: 0, gross: 3900000, sss: 87500, philhealth: 97500, pagibig: 10000, tax: 519995, net: 3185005,
    });
  });

  it('a very small period uses the minimum SSS credit, the PhilHealth floor and the low Pag-IBIG rate', () => {
    expect(payslip({ dailyRate: 70000, workedMinutes: 480, paidLeaveDays: 0 }, RULES)).toMatchObject({ gross: 70000, sss: 12500, philhealth: 12500, pagibig: 700, tax: 0 });
  });

  it('nothing worked, nothing deducted', () => {
    expect(payslip({ dailyRate: 80000, workedMinutes: 0, paidLeaveDays: 0 }, RULES)).toMatchObject({ gross: 0, net: 0, sss: 0 });
  });

  it('refuses tax brackets that do not go up', () => {
    expect(DEDUCTION_CONFIGS.tax.safeParse({ brackets: [{ over: 5, base: 0, rate: 0 }, { over: 1, base: 0, rate: 0.1 }] }).success).toBe(false);
  });
});
