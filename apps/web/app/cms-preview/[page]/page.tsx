// The editor's preview, reached only through the rewrite in proxy.ts: the real page with the saved draft.
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { PreviewFrame } from '@/components/preview-frame';
import { SitePage } from '@/components/site-page';
import { previewSitePage } from '@/lib/cms';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Draft preview', robots: { index: false, follow: false } };

export default async function Preview({ params, searchParams }: { params: Promise<{ page: string }>; searchParams: Promise<{ cmsFocus?: string }> }) {
  const { page: key } = await params;
  const { cmsFocus } = await searchParams;
  const token = (await headers()).get('x-cms-preview');
  const page = token ? await previewSitePage(key, token) : null;
  if (!page)
    return (
      <main id="main" className="container-page py-24">
        <h1 className="text-3xl">This preview link is invalid or has expired</h1>
        <p className="text-ink-2">Reload the editor to get a new one.</p>
      </main>
    );
  return (
    <>
      <PreviewFrame focus={page.content.order.includes(cmsFocus ?? '') ? cmsFocus : undefined} />
      <SitePage page={page} />
    </>
  );
}
