import { api } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Card, Facts, Header, Pill } from '@/components/ui';
import { getDeveloper } from '@/lib/session';

export const metadata: Metadata = { title: 'Integrations' };
export const dynamic = 'force-dynamic';

const Data = z.object({ integrations: z.array(z.object({ name: z.string(), configured: z.boolean(), facts: z.array(z.tuple([z.string(), z.string()])) })) });

export default async function IntegrationsPage() {
  if (!(await getDeveloper())) redirect('/'); // the layout shows the no-access screen
  const d = await api('/v1/developer/integrations', Data);
  return (
    <div className="flex flex-col gap-4">
      <Header title="Integrations" lead="Outside services this API uses. Counts cover the last 30 days." />
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {d.integrations.map((i) => (
          <Card key={i.name} title={i.name} id={i.name.replaceAll(/\W+/g, '-')} action={<Pill ok={i.configured}>{i.configured ? 'Configured' : 'Not configured'}</Pill>}>
            <Facts rows={i.facts} />
          </Card>
        ))}
      </div>
    </div>
  );
}
