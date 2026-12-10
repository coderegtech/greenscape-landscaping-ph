import { SignOutButton } from '@greenscape/ui/auth-forms';
import { AdminShell } from '@greenscape/ui/layout/admin-shell';
import { Activity } from 'lucide-react';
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
      groups={[{ title: 'Monitoring', items: [{ label: 'System status', href: '/', icon: <Activity /> }] }]}
      title="Greenscape Developer"
      user={{ name: me.user.displayName || me.user.email, email: me.user.email, roles: me.roles }}
      account={<SignOutButton />}
    >
      {children}
    </AdminShell>
  );
}
