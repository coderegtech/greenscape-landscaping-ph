import { Button } from '@greenscape/ui/components/button';
import { Photo } from '@greenscape/ui/components/photo';
import { PageHero } from '@greenscape/ui/layout/page-hero';
import { Section as Band, SectionHeading } from '@greenscape/ui/layout/primitives';
import { Counter } from '@greenscape/ui/motion/counter';
import { Reveal, Stagger } from '@greenscape/ui/motion/reveal';
import Link from 'next/link';
import type { Section } from '@/lib/cms';
import { cms } from '@/lib/cms';
import { ArticleCard, ProjectFeature, ServiceCard, TestimonialCard } from './cards';
import { MasonryPhotos } from './gallery/masonry-photos';
import { ContactDetails } from './contact-details';
import { Accents } from './decorations/accents';
import { BotanicalHero } from './hero/botanical-hero';
import { RichText } from './rich-text';
import { focal } from '@/lib/focal';

const linkButton = (href: string, label: string, variant: 'primary' | 'secondary' = 'primary') => (
  <Button asChild variant={variant}>
    <Link href={href} className="no-underline">
      {label}
    </Link>
  </Button>
);

/** Renders one CMS section. Each section owns its heading id so the page outline stays h1 → h2 → h3. */
async function RenderSection({ s, i, pageTitle, slug, idPrefix = '' }: { s: Section; i: number; pageTitle: string; slug?: string; idPrefix?: string }) {
  const hid = `s${idPrefix}${i}-${s.type}`;
  switch (s.type) {
    case 'hero': {
      // One still slide: auto-rotating carousels hurt accessibility and LCP (Hallmark floor); extra slides feed the gallery.
      const slide = s.slides[0]!;
      if (slug === 'home') {
        // The home page's botanical hero: every slide photo (the old site's carousel) slides through the arch, the
        // portrait one first since it fits the arch best.
        const images = s.slides.map((x) => x.image);
        const photo = images.find((m) => (m.height ?? 0) > (m.width ?? 0)) ?? slide.image;
        // Featured project covers follow the slides, so the window still has photos if a slide file is missing.
        const covers = (await cms.projects({ featured: true, limit: 4 })).map((p) => p.cover);
        const photos = [...new Map([photo, ...images, ...covers].map((m) => [m.url, m])).values()];
        return <BotanicalHero title={slide.headline} lead={slide.subheadline} photos={photos} />;
      }
      return (
        <PageHero
          title={slide.headline}
          lead={slide.subheadline}
          image={{ src: slide.image.url, alt: slide.image.alt, blurDataUrl: slide.image.blurDataUrl, width: slide.image.width, height: slide.image.height, position: focal(slide.image) }}
          // About: the team photo is wide; show all of it above the fold instead of cropping it into the split frame.
          layout={slug === 'about' ? 'wide' : 'split'}
          decor={slug === 'about' ? <Accents set="editorial" /> : undefined}
          actions={
            i === 0 && pageTitle !== 'About Greenscape' ? (
              <>
                {linkButton('/quote', 'Request a quote')}
                {linkButton('/projects', 'See our projects', 'secondary')}
              </>
            ) : undefined
          }
          size={i === 0 && slide.subheadline ? 'full' : 'compact'}
        />
      );
    }
    case 'serviceGrid': {
      const all = await cms.services();
      const items = s.serviceSlugs.map((slug) => all.find((x) => x.slug === slug)).filter(Boolean) as typeof all;
      return (
        <Band decor={<Accents set="services" />} labelledBy={hid}>
          <SectionHeading id={hid} title={s.heading} action={linkButton('/services', 'All services', 'secondary')} />
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((x, k) => (
              <Reveal key={x.slug} index={k} className="h-full">
                <ServiceCard s={x} index={k} />
              </Reveal>
            ))}
          </div>
        </Band>
      );
    }
    case 'featuredProjects': {
      // Split feature cards, photo and story side by side, alternating sides down the page.
      const items = await cms.projects({ featured: true, limit: s.limit });
      if (!items.length) return null;
      return (
        <Band decor={<Accents set="projects" />} band="deep" labelledBy={hid}>
          <SectionHeading id={hid} title={s.heading} action={linkButton('/projects', 'All projects', 'secondary')} />
          <div className="flex flex-col gap-8 md:gap-10">
            {items.map((p, k) => (
              // Each card slides in from the side its photo sits on.
              <Reveal key={p.slug} kind={k % 2 === 1 ? 'left' : 'right'}>
                <ProjectFeature p={p} flip={k % 2 === 1} />
              </Reveal>
            ))}
          </div>
        </Band>
      );
    }
    case 'gallery': {
      const items = await cms.gallery(s.limit);
      if (!items.length) return null;
      return (
        <Band decor={<Accents set="gallery" />} labelledBy={hid}>
          <SectionHeading id={hid} title={s.heading} action={linkButton('/gallery', 'Full gallery', 'secondary')} />
          {/* Pinterest-style masonry at the photos' natural proportions; opens the lightbox. */}
          <MasonryPhotos label={s.heading} images={items.map((g) => ({ ...g.image, caption: g.caption }))} />
        </Band>
      );
    }
    case 'articles': {
      const items = await cms.articles({ topic: 'story', limit: s.limit });
      if (!items.length) return null;
      return (
        <Band decor={<Accents set="stories" />} rule labelledBy={hid}>
          <SectionHeading id={hid} title={s.heading} action={linkButton('/stories', 'All stories', 'secondary')} />
          <div className="grid grid-cols-1 gap-x-6 gap-y-12 md:grid-cols-3">
            {items.map((a, k) => (
              <Reveal key={a.slug} index={k}>
                <ArticleCard a={a} />
              </Reveal>
            ))}
          </div>
        </Band>
      );
    }
    case 'testimonials': {
      const items = await cms.testimonials(s.limit);
      if (!items.length) return null;
      return (
        <Band decor={<Accents set="testimonials" />} rule labelledBy={hid}>
          <SectionHeading id={hid} title={s.heading} action={linkButton('/testimonials', 'More feedback', 'secondary')} />
          <Stagger className={`grid grid-cols-1 gap-x-6 gap-y-10 md:grid-cols-2 ${items.length >= 3 ? 'lg:grid-cols-3' : ''}`}>
            {items.map((t, k) => (
              <TestimonialCard key={k} t={t} />
            ))}
          </Stagger>
        </Band>
      );
    }
    case 'stats':
      return (
        <Band labelledBy={hid}>
          <h2 id={hid} className="sr-only">In numbers</h2>
          <dl data-stagger="scale" className="grid grid-cols-2 border-t border-rule md:grid-cols-4">
            {s.items.map((it, k) => (
              <div key={it.label} className={`flex flex-col gap-1 py-6 ${k > 0 ? 'md:border-l md:border-rule md:pl-6' : ''}`}>
                <dt className="label order-2">{it.label}</dt>
                <dd className="order-1 text-display-s text-ink">
                  <Counter value={it.value} suffix={it.suffix ?? ''} />
                </dd>
              </div>
            ))}
          </dl>
        </Band>
      );
    case 'richText':
      return (
        <Band labelledBy={undefined}>
          <RichText doc={s.body} />
        </Band>
      );
    case 'mediaText':
      return (
        <Band decor={<Accents set="editorial" />} rule labelledBy={hid}>
          <div className={`grid grid-cols-1 items-start gap-10 lg:grid-cols-2 ${s.imageSide === 'left' ? 'lg:[&>*:first-child]:order-2' : ''}`}>
            {/* The words slide in from their own side; the photo opens through its mask and drifts a little (parallax). */}
            <Reveal kind={s.imageSide === 'left' ? 'left' : 'right'} className="flex min-w-0 flex-col gap-6">
              <h2 id={hid} className="text-3xl md:text-4xl">{s.heading}</h2>
              <RichText doc={s.body} headingOffset={1} />
            </Reveal>
            {s.image && (
              <Reveal kind="mask">
                <Photo src={s.image.url} alt={s.image.alt} blurDataUrl={s.image.blurDataUrl} ratio="4 / 3" sizes="(min-width: 64rem) 50vw, 100vw" className="gs-parallax" style={{ objectPosition: focal(s.image) }} />
              </Reveal>
            )}
          </div>
        </Band>
      );
    case 'photos':
      return (
        <Band labelledBy={s.heading ? hid : undefined}>
          {s.heading && <SectionHeading id={hid} title={s.heading} />}
          {s.images.length === 1 ? (
            // One image (a map or diagram, e.g. "Our Footprint"): full width, uncropped, opens full size to read labels.
            <Reveal kind="mask">
              <a href={s.images[0]!.url} target="_blank" rel="noopener" className="block rounded-[var(--radius-card)] focus-visible:outline-2 focus-visible:outline-offset-4">
                <Photo
                  src={s.images[0]!.url}
                  alt={s.images[0]!.alt}
                  blurDataUrl={s.images[0]!.blurDataUrl}
                  ratio={s.images[0]!.width && s.images[0]!.height ? `${s.images[0]!.width} / ${s.images[0]!.height}` : '4 / 3'}
                  sizes="(min-width: 80rem) 76rem, 100vw"
                  className="object-contain"
                  frameClassName="bg-paper"
                />
                <span className="sr-only"> (opens the full-size image)</span>
              </a>
            </Reveal>
          ) : (
            <MasonryPhotos label={s.heading ?? 'Photographs'} images={s.images} max={3} />
          )}
        </Band>
      );
    case 'cta':
    case 'quoteForm':
      return <QuoteBand id={hid} headline={s.type === 'cta' ? s.headline : undefined} body={s.type === 'cta' ? s.body : undefined} cta={s.type === 'cta' ? s.cta : undefined} />;
    case 'contact':
      return (
        <Band labelledBy={hid}>
          <h2 id={hid} className="sr-only">Contact details</h2>
          <Reveal kind="fade">
            <ContactDetails />
          </Reveal>
        </Band>
      );
    default:
      return null;
  }
}

/** The cream band: the page's one invitation to request a quote. */
export function QuoteBand({ id, headline, body, cta }: { id: string; headline?: string; body?: string; cta?: { label: string; href: string } }) {
  return (
    <Band decor={<Accents set="cta" />} band="cream" labelledBy={id}>
      <Reveal className="flex flex-col items-start gap-6 md:flex-row md:items-end md:justify-between">
        <div className="flex max-w-[44rem] flex-col gap-3">
          <h2 id={id} className="text-4xl md:text-display-s">{headline ?? 'Tell us about your garden.'}</h2>
          <p className="text-lg">{body ?? 'A site visit inside Puerto Princesa City is free. We reply to every request within one working day.'}</p>
        </div>
        {linkButton(cta?.href ?? '/quote', cta?.label ?? 'Request a quote')}
      </Reveal>
    </Band>
  );
}

export async function Sections({ sections, pageTitle, slug, idPrefix }: { sections: Section[]; pageTitle: string; slug?: string; idPrefix?: string }) {
  return (
    <>
      {sections.map((s, i) => (
        <RenderSection key={i} s={s} i={i} pageTitle={pageTitle} slug={slug} idPrefix={idPrefix} />
      ))}
    </>
  );
}
