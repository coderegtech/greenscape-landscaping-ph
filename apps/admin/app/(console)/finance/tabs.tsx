import Link from 'next/link';
import { tabClass } from '@/lib/format';

export function FinanceTabs({ on }: { on: 'summary' | 'entries' }) {
  return (
    <nav aria-label="Finance" className="flex flex-wrap gap-1 border-b border-rule">
      <Link href="/finance" className={tabClass} aria-current={on === 'summary' ? 'page' : undefined}>Profit and loss</Link>
      <Link href="/finance/entries" className={tabClass} aria-current={on === 'entries' ? 'page' : undefined}>Income and expenses</Link>
    </nav>
  );
}
