import { api } from '@greenscape/auth/api';
import { AssistantSettings, z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AssistantSettingsForm } from '@/components/assistant-settings-form';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'AI assistant' };
export const dynamic = 'force-dynamic';

const Response = z.object({ settings: AssistantSettings, connected: z.boolean() });

export default async function AssistantPage() {
  const me = await getStaff();
  if (!me || !can(me, 'assistant.manage')) redirect('/');
  const { settings, connected } = await api('/v1/admin/assistant/settings', Response);
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h2 className="text-3xl">AI assistant</h2>
        <p className="text-ink-2">
          The chat on the website answers signed-in customers from the published site, the shop and the <Link href="/assistant/knowledge">knowledge you approve</Link>.
        </p>
      </div>
      {!connected && <p role="status" className="text-sm text-ink-2">No AI service is connected yet, so customers get no real answers. Ask your technical support to set one up.</p>}
      <AssistantSettingsForm settings={settings} />
    </div>
  );
}
