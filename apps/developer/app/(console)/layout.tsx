import { SignOutButton } from '@greenscape/ui/auth-forms';
import { AdminShell } from '@greenscape/ui/layout/admin-shell';
import { Cable, Database, FileCode2, Gauge, ListFilter, SearchCheck, Settings2, ShieldCheck } from 'lucide-react';
import { getDeveloper } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const me = await getDeveloper();
  if (!me) {
    return (
      <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4 text-center">
        <h1 className="mx-auto text-3xl">No developer access</h1>
        <p className="text-base text-ink-2" data-testid="no-access">
          This console is for super administrators.
        </p>
        <div className="flex justify-center">
          <SignOutButton />
        </div>
      </main>
    );
  }
  return (
    <AdminShell
      app="Developer"
      groups={[
        { title: 'Overview', items: [{ label: 'System overview', href: '/', icon: <Gauge /> }] },
        { title: 'Operations', items: [{ label: 'Infrastructure', href: '/infrastructure', icon: <Database /> }, { label: 'Integrations', href: '/integrations', icon: <Cable /> }] },
        { title: 'Developer tools', items: [{ label: 'API activity log', href: '/requests', icon: <ListFilter /> }, { label: 'API documentation', href: '/documentation', icon: <FileCode2 /> }, { label: 'SEO audit', href: '/seo', icon: <SearchCheck /> }] },
        { title: 'Governance', items: [{ label: 'Security & audit', href: '/security', icon: <ShieldCheck /> }, { label: 'Configuration', href: '/configuration', icon: <Settings2 /> }] },
      ]}
      title="Developer"
      user={{ name: me.user.displayName || me.user.email, email: me.user.email, roles: me.roles }}
      account={<SignOutButton />}
    >
      {children}
    </AdminShell>
  );
}
