// Monthly profit and loss from three sources: sales (orders, net of refunds), payroll (gross pay of approved runs)
// and manual entries. Everything in centavos; `month` is YYYY-MM in Manila time.
export interface Dated { month: string; centavos: number }
export interface Entry extends Dated { kind: 'INCOME' | 'EXPENSE'; category: string }
export interface Month {
  month: string;
  sales: number; otherIncome: number; income: number;
  payroll: number; otherExpenses: number; expenses: number;
  net: number; balance: number; // balance: running net since January
  byCategory: Record<string, number>;
}

export function monthly(year: number, sales: Dated[], payroll: Dated[], entries: Entry[]): Month[] {
  let balance = 0;
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    const sum = (xs: Dated[]) => xs.reduce((n, x) => (x.month === month ? n + x.centavos : n), 0);
    const mine = entries.filter((e) => e.month === month);
    const byCategory: Record<string, number> = {};
    for (const e of mine) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.centavos;
    const s = sum(sales), p = sum(payroll);
    const otherIncome = sum(mine.filter((e) => e.kind === 'INCOME'));
    const otherExpenses = sum(mine.filter((e) => e.kind === 'EXPENSE'));
    const income = s + otherIncome, expenses = p + otherExpenses, net = income - expenses;
    balance += net;
    return { month, sales: s, otherIncome, income, payroll: p, otherExpenses, expenses, net, balance, byCategory };
  });
}
