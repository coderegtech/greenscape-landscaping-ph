import { api } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Card, Facts, Header } from '@/components/ui';
import { getDeveloper } from '@/lib/session';

export const metadata: Metadata = { title: 'Configuration' };
export const dynamic = 'force-dynamic';

const Data = z.object({ groups: z.array(z.object({ title: z.string(), facts: z.array(z.tuple([z.string(), z.string()])) })) });

export default async function ConfigurationPage() {
  if (!(await getDeveloper())) redirect('/'); // the layout shows the no-access screen
  const d = await api('/v1/developer/configuration', Data);
  return (
    <div className="flex flex-col gap-4">
      <Header title="Configuration" lead="What the API is running with. Read-only: change the environment and redeploy. Secret values are never shown." />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {d.groups.map((g) => (
          <Card key={g.title} title={g.title} id={g.title.replaceAll(' ', '-')}><Facts rows={g.facts} /></Card>
        ))}
      </div>
    </div>
  );
}
