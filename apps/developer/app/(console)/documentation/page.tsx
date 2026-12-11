import { api } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Button } from '@greenscape/ui/components/button';
import { Card, FIELD, Header } from '@/components/ui';
import { getDeveloper } from '@/lib/session';

export const metadata: Metadata = { title: 'API documentation' };
export const dynamic = 'force-dynamic';

const Doc = z.object({
  info: z.object({ title: z.string(), version: z.string() }),
  paths: z.record(z.string(), z.record(z.string(), z.object({ summary: z.string(), tags: z.array(z.string()).optional(), security: z.array(z.unknown()).optional() }))),
});

export default async function DocumentationPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  if (!(await getDeveloper())) redirect('/'); // the layout shows the no-access screen
  const q = ((await searchParams).q ?? '').trim().toLowerCase();
  const doc = await api('/v1/developer/openapi', Doc);
  const all = Object.entries(doc.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, op]) => ({ path, method: method.toUpperCase(), ...op, tag: op.tags?.[0] ?? 'other' })));
  const found = all.filter((r) => `${r.method} ${r.path} ${r.summary}`.toLowerCase().includes(q));
  const tags = [...new Set(found.map((r) => r.tag))].sort();
  return (
    <div className="flex flex-col gap-4">
      <Header title="API documentation" lead={`${doc.info.title} ${doc.info.version} · ${all.length} operations`}>
        <Button asChild variant="secondary"><a href="/openapi.json" download>Download openapi.json</a></Button>
      </Header>
      <form action="/documentation" className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="q">Search endpoints</label>
        <input id="q" name="q" defaultValue={q} placeholder="Filter by route, method or words" className={`${FIELD} w-full max-w-md`} />
        <Button type="submit" variant="secondary">Search</Button>
      </form>
      {tags.map((tag) => (
        <Card key={tag} title={tag} id={`tag-${tag}`}>
          <ul className="divide-y divide-rule">
            {found.filter((r) => r.tag === tag).map((r) => (
              <li key={r.method + r.path} className="flex flex-col gap-1 px-4 py-2.5 text-sm">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <strong className="w-14 text-(--accent)">{r.method}</strong>
                  <code className="font-mono text-xs break-all">{r.path}</code>
                  <span className="ml-auto text-xs text-muted">{r.security ? 'Sign-in required' : 'Public'}</span>
                </span>
                <span className="text-muted">{r.summary}</span>
              </li>
            ))}
          </ul>
        </Card>
      ))}
      {!found.length && <p className="text-sm text-muted">No endpoint matches.</p>}
    </div>
  );
}
