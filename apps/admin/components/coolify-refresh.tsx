'use client';
import { Button } from '@greenscape/ui/components/button';
import { toast } from '@greenscape/ui/components/sonner';
import { RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { refreshCoolify } from '@/app/(console)/infrastructure/coolify/actions';

/** Re-reads the page every `seconds` while it is visible, and offers a manual refresh. */
export function CoolifyRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  const [auto, setAuto] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!auto) return;
    const timer = setInterval(() => { if (!document.hidden) router.refresh(); }, seconds * 1000);
    return () => clearInterval(timer);
  }, [auto, seconds, router]);

  const now = async () => {
    setBusy(true);
    const res = await refreshCoolify();
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    if (!res.data.ok) toast.error(res.data.error ?? 'Could not refresh');
    router.refresh();
  };

  return (
    <>
      <label className="flex items-center gap-2 text-sm text-ink-2">
        <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
        Auto-refresh every {seconds} s
      </label>
      <Button size="sm" variant="secondary" loading={busy} onClick={now}><RefreshCw aria-hidden /> Refresh</Button>
    </>
  );
}
