import { api } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Card, Facts, Header, Pill } from '@/components/ui';
import { getDeveloper } from '@/lib/session';

export const metadata: Metadata = { title: 'Infrastructure' };
export const dynamic = 'force-dynamic';

const Rows = z.array(z.tuple([z.string(), z.string()]));
const Data = z.object({ services: z.array(z.object({ name: z.string(), ok: z.boolean(), latencyMs: z.number(), facts: Rows })), instance: Rows });

export default async function InfrastructurePage() {
  if (!(await getDeveloper())) redirect('/'); // the layout shows the no-access screen
  const d = await api('/v1/developer/infrastructure', Data);
  return (
    <div className="flex flex-col gap-4">
      <Header title="Infrastructure" lead="What each service reports about itself, and the API instance answering now." />
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {d.services.map((s) => (
          <Card key={s.name} title={s.name} id={s.name.replaceAll(' ', '-')} action={<Pill ok={s.ok}>{s.ok ? 'Healthy' : 'Unavailable'}</Pill>}>
            <Facts rows={[['Response time', `${s.latencyMs} ms`], ...s.facts]} />
          </Card>
        ))}
        <Card title="API instance" id="instance"><Facts rows={d.instance} /></Card>
      </div>
    </div>
  );
}
