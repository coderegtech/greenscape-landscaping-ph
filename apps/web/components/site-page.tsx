// Home, About and Contact: the saved fields turned into the site's existing section components, one wrapper per key.
import type { ReactNode } from 'react';
import { ContactDetails } from '@/components/contact-details';
import { ContactForm } from '@/components/contact-form';
import { Sections } from '@/components/sections';
import type { CmsSitePage, MediaRef, RichTextNode, Section } from '@/lib/cms';
import { PageHeader } from '@/lib/page';

type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- validated by the API against the page definition

/** Plain text from the editor: blank lines separate paragraphs, line breaks are kept. */
const paragraphs = (text: string) => ({
  type: 'doc' as const,
  content: text.split(/\n\s*\n/).filter((p) => p.trim()).map((p): RichTextNode => ({
    type: 'paragraph',
    content: p.trim().split('\n').flatMap((line, i): RichTextNode[] => [...(i ? [{ type: 'hardBreak' }] : []), { type: 'text', text: line }]),
  })),
});

const shown = (m: MediaRef | undefined): m is MediaRef => !!m?.url;
const story = (s: Fields): Section => ({ type: 'mediaText', heading: s.heading, body: paragraphs(s.body ?? ''), image: shown(s.image) ? s.image : undefined, imageSide: s.imageSide ?? 'right' });

function toSections(page: string, key: string, v: Fields): Section[] {
  if (key === 'hero') {
    const images: MediaRef[] = (page === 'home' ? (v.photos ?? []).map((p: Fields) => p.image) : [v.image]).filter(shown);
    return images.length ? [{ type: 'hero', slides: images.map((image) => ({ headline: v.headline, subheadline: v.subheadline || undefined, image })) }] : [];
  }
  switch (key) {
    case 'services':
      return [{ type: 'serviceGrid', heading: v.heading, serviceSlugs: v.services.map((s: Fields) => s.slug) }];
    case 'projects':
      return [{ type: 'featuredProjects', heading: v.heading, limit: v.limit }];
    case 'gallery':
      return [{ type: 'gallery', heading: v.heading, limit: v.limit }];
    case 'stories':
      return [{ type: 'articles', heading: v.heading, limit: v.limit }];
    case 'testimonials':
      return [{ type: 'testimonials', heading: v.heading, limit: v.limit }];
    case 'quote':
      return [{ type: 'cta', headline: v.headline, body: v.body || undefined, cta: v.cta }];
    case 'whoWeAre':
      return [story(v)];
    case 'footprint': {
      const images = (v.photos ?? []).map((p: Fields) => p.image).filter(shown);
      return images.length ? [{ type: 'photos', heading: v.heading || undefined, images }] : [];
    }
    case 'programs':
      return (v.items ?? []).map(story);
    default:
      return [];
  }
}

const Wrap = ({ k, children }: { k: string; children: ReactNode }) => <div data-cms-section={k}>{children}</div>;

function ContactView({ page, subject }: { page: CmsSitePage; subject?: string }) {
  const { sections, hidden } = page.content;
  const v = sections as Record<string, Fields>;
  const on = (k: string) => !hidden.includes(k);
  return (
    <>
      <Wrap k="header">
        <PageHeader title={v.header!.title} lead={v.header!.lead || undefined} decor="contact" />
      </Wrap>
      <div className="container-page grid grid-cols-1 gap-16 pb-24 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {on('details') && (
          <section data-cms-section="details" aria-labelledby="find-us" data-reveal="right" className="flex flex-col gap-6 border-t-[1.5px] border-signal pt-6">
            <h2 id="find-us" className="text-2xl">{v.details!.heading}</h2>
            <ContactDetails />
          </section>
        )}
        {/* fade only: the form never moves under the visitor's pointer */}
        {on('form') && (
          <section data-cms-section="form" aria-labelledby="write" data-reveal="fade" className="flex flex-col gap-6 border-t border-rule pt-6">
            <h2 id="write" className="text-2xl">{v.form!.heading}</h2>
            <ContactForm subject={subject} />
          </section>
        )}
      </div>
    </>
  );
}

export function SitePage({ page, subject, after }: { page: CmsSitePage; subject?: string; after?: ReactNode }) {
  const { sections, order, hidden } = page.content;
  return (
    <main id="main">
      {page.slug === 'contact' ? (
        <ContactView page={page} subject={subject} />
      ) : (
        order.filter((k) => !hidden.includes(k)).map((k) => (
          <Wrap key={k} k={k}>
            <Sections sections={toSections(page.slug, k, sections[k] as Fields)} pageTitle={page.title} slug={page.slug} idPrefix={k} />
          </Wrap>
        ))
      )}
      {after}
    </main>
  );
}
