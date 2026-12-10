import { SitePage } from '@/components/site-page';
import { loadSitePage, sitePageMetadata } from '@/lib/page';

export const revalidate = 300;
export const generateMetadata = () => sitePageMetadata('contact', '/contact');

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ subject?: string }> }) {
  const { subject } = await searchParams;
  return <SitePage page={await loadSitePage('contact')} subject={typeof subject === 'string' ? subject : undefined} />;
}
