import { SitePage } from '@/components/site-page';
import { loadSitePage, sitePageMetadata } from '@/lib/page';

export const revalidate = 300;
export const generateMetadata = () => sitePageMetadata('about', '/about');

export default async function Page() {
  return <SitePage page={await loadSitePage('about')} />;
}
