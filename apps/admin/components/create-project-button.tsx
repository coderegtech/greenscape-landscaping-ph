'use client';
import { Button } from '@greenscape/ui/components/button';
import { toast } from '@greenscape/ui/components/sonner';
import { useState } from 'react';
import { projectFromQuotation } from '@/app/(console)/projects/actions';

/** On an accepted quotation: create its project (client, site and customer copied) and open it. */
export function CreateProjectButton({ quotationId }: { quotationId: string }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const res = await projectFromQuotation(quotationId); // navigates away on success
    setBusy(false);
    if (res && !res.ok) toast.error(res.error);
  };
  return <Button size="sm" loading={busy} onClick={go}>Create project</Button>;
}
