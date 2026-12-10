import { api } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Card, Header, Pill } from '@/components/ui';
import { getDeveloper } from '@/lib/session';

export const metadata: Metadata = { title: 'SEO audit' };
export const dynamic = 'force-dynamic';

const Data = z.object({ pages: z.array(z.object({ path: z.string(), title: z.string(), description: z.string(), issues: z.array(z.string()) })) });

export default async function SeoPage() {
  if (!(await getDeveloper())) redirect('/'); // the layout shows the no-access screen
  const { pages } = await api('/v1/developer/seo', Data);
  const flagged = pages.filter((p) => p.issues.length).length;
  return (
    <div className="flex flex-col gap-4">
      <Header title="SEO audit" lead="Search metadata of published website content, read from the CMS (shop products are not included). Editors change it in the admin console." />
      <Card title={`${flagged} of ${pages.length} pages need attention`} id="pages">
        <ul className="divide-y divide-rule" data-testid="seo-pages">
          {[...pages].sort((a, b) => b.issues.length - a.issues.length).map((p) => (
            <li key={p.path} className="flex flex-col gap-1 px-4 py-2.5 text-sm">
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <code className="font-mono text-xs break-all">{p.path}</code>
                <strong className="mr-auto">{p.title}</strong>
                {p.issues.length ? p.issues.map((i) => <Pill key={i} ok={false}>{i}</Pill>) : <Pill ok>No issues</Pill>}
              </span>
              <span className="text-muted">{p.description || 'Search engines get the site-wide description.'}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
