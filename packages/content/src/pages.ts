// Section pages (Home, About, Contact): a fixed list of sections with typed fields. This one definition drives
// server validation, the admin form and the defaults (the copy the site showed when the editor was added).
import { z } from 'zod';

type Base = { key: string; label: string; hint?: string; required?: boolean };
export type Field =
  | (Base & { type: 'text' | 'textarea' | 'url' | 'email' | 'phone'; max?: number })
  | (Base & { type: 'boolean' | 'icon' | 'cta' })
  | (Base & { type: 'number'; min: number; max: number })
  | (Base & { type: 'select'; options: string[] })
  | (Base & { type: 'media'; accept: ('image' | 'video')[]; ratio?: string })
  | (Base & { type: 'list'; itemLabel: string; minItems?: number; maxItems: number; fields: Field[] });

type Values = Record<string, unknown>;
export type SectionDef = { key: string; label: string; description?: string; hideable?: boolean; fields: Field[]; defaults: Values };
export type PageDef = {
  key: string;
  label: string;
  path: string;
  /** The page's own name, used for headings and structured data (not editable). */
  title: string;
  reorderable: boolean;
  seo: { title: string; description: string };
  sections: SectionDef[];
};
export type PageContent = { sections: Record<string, Values>; order: string[]; hidden: string[]; seo: Values };
export type PageMedia = { assetId?: string; url?: string; alt?: string; caption?: string; focalX?: number; focalY?: number; width?: number; height?: number; blurDataUrl?: string };

const defined = (v: object): Record<string, unknown> => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null));

// ── validation ──
/** Site path, #anchor, https, mailto or tel. Never javascript:, data: or //host; no whitespace browsers would strip. */
export const isSafeLink = (s: string) => /^(\/(?![/\\])|#|https:\/\/|mailto:|tel:)/i.test(s) && !/[\s\p{Cc}\\]/u.test(s);
const Link = z.string().max(500).refine((s) => s === '' || isSafeLink(s), 'Use a site path such as /about, an #anchor, or a full https, mailto or tel link');
const isHttpsUrl = (u: string) => /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(u);

const Media = z
  .strictObject({
    assetId: z.string().uuid().optional(),
    // Photos that predate the media library are stored by address.
    url: z.string().url().refine(isHttpsUrl, 'https only').optional(),
    alt: z.string().max(300).optional(),
    caption: z.string().max(200).optional(),
    focalX: z.number().min(0).max(1).optional(),
    focalY: z.number().min(0).max(1).optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    blurDataUrl: z.string().startsWith('data:image/').max(2000).optional(),
  })
  .refine((m) => !!(m.assetId || m.url), 'Choose a photo')
  // The server resolves an asset's address when it answers, so it is not stored.
  // Mongo would store an absent size as null, which would then fail validation.
  .transform(({ url, width, height, blurDataUrl, ...m }): PageMedia => defined(m.assetId ? m : { ...m, url, width, height, blurDataUrl }) as PageMedia);

function fieldSchema(f: Field): z.ZodType {
  switch (f.type) {
    case 'text':
    case 'textarea': {
      const s = z.string().max(f.max ?? (f.type === 'text' ? 200 : 2000), `Keep this under ${f.max ?? (f.type === 'text' ? 200 : 2000)} characters`);
      return f.required ? s.refine((v) => v.trim().length > 0, 'This cannot be empty') : s;
    }
    case 'url':
      return Link;
    case 'email':
      return z.union([z.literal(''), z.string().email().max(200)]);
    case 'phone':
      return z.string().regex(/^$|^\+?[\d\s()-]{5,30}$/, 'Digits, spaces, brackets and dashes only');
    case 'boolean':
      return z.boolean();
    case 'icon':
      return z.string().regex(/^[a-z0-9-]{0,40}$/);
    case 'cta':
      return z.strictObject({ label: z.string().trim().min(1, 'Add the button text').max(60), href: Link.refine((s) => s !== '', 'Add where the button goes') });
    case 'number':
      return z.number().int().min(f.min).max(f.max);
    case 'select':
      return z.enum(f.options as [string, ...string[]]);
    case 'media':
      return Media;
    case 'list':
      return z.array(z.strictObject(shape(f.fields))).min(f.minItems ?? 0, `Add at least ${f.minItems}`).max(f.maxItems, `At most ${f.maxItems}`);
  }
}

function shape(fields: Field[]): Record<string, z.ZodType> {
  return Object.fromEntries(fields.map((f) => [f.key, f.required ? fieldSchema(f) : fieldSchema(f).optional()]));
}

export const SEO_FIELDS: Field[] = [
  { type: 'text', key: 'title', label: 'Search title', max: 70, hint: 'Shown in search results and browser tabs.' },
  { type: 'textarea', key: 'description', label: 'Search description', max: 170, hint: 'One or two sentences.' },
  { type: 'media', key: 'ogImage', label: 'Sharing image', accept: ['image'], hint: 'Shown when the page is shared on social media.' },
  { type: 'boolean', key: 'noindex', label: 'Hide from search engines' },
];

/** Strict: unknown sections and fields are rejected. */
export function pageSchema(page: PageDef) {
  const keys = page.sections.map((s) => s.key) as [string, ...string[]];
  const hideable = page.sections.filter((s) => s.hideable).map((s) => s.key);
  return z.strictObject({
    sections: z.strictObject(Object.fromEntries(page.sections.map((s) => [s.key, z.strictObject(shape(s.fields)).optional()]))),
    order: z.array(z.enum(keys)).max(keys.length).default([]),
    hidden: z.array(z.string().refine((k) => hideable.includes(k), 'That section cannot be hidden')).max(keys.length).default([]),
    seo: z.strictObject(shape(SEO_FIELDS)).default({}),
  });
}

// ── defaults ──
const pick = (fields: Field[], v: unknown): Values =>
  Object.fromEntries(fields.flatMap((f) => {
    const x = (v as Values | undefined)?.[f.key];
    return x === undefined || x === null ? [] : [[f.key, x]];
  }));

/** Stored values win, missing fields fall back to defaults, anything the definition does not know is dropped. */
export function withDefaults(page: PageDef, stored?: Partial<PageContent> | null): PageContent {
  const keys = page.sections.map((s) => s.key);
  const wanted = page.reorderable ? [...new Set(stored?.order ?? [])].filter((k) => keys.includes(k)) : [];
  // A section added to the definition later keeps its place among the ones already ordered.
  const order = wanted.length ? [...wanted] : [...keys];
  keys.forEach((k, i) => { if (!order.includes(k)) order.splice(i, 0, k); });
  return {
    sections: Object.fromEntries(page.sections.map((s) => [s.key, { ...s.defaults, ...pick(s.fields, stored?.sections?.[s.key]) }])),
    order,
    hidden: [...new Set(stored?.hidden ?? [])].filter((k) => page.sections.some((s) => s.key === k && s.hideable)),
    seo: { ...page.seo, ...pick(SEO_FIELDS, stored?.seo) },
  };
}

// ── records saved by the earlier page editor (a free list of typed sections) ──
type Legacy = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- Mongo documents that were validated by the old PageBody
const plain = (n: Legacy | undefined): string => {
  if (!n) return '';
  if (n.type === 'text') return n.text ?? '';
  const parts: string[] = (n.content ?? []).map(plain);
  if (n.type === 'bulletList' || n.type === 'orderedList') return parts.map((p) => `• ${p}`).join('\n');
  return parts.join(n.type === 'doc' ? '\n\n' : n.type === 'listItem' ? ' ' : '');
};
const media = (m: Legacy | undefined) => m && defined({ url: m.url, alt: m.alt, width: m.width, height: m.height, blurDataUrl: m.blurDataUrl });

/** Maps old section types onto today's keys; sections the old page did not have start hidden. */
function fromList(page: PageDef, body: Legacy): Partial<PageContent> {
  const list: Legacy[] = body.sections;
  const sections: Record<string, Values> = {};
  const order: string[] = [];
  const set = (key: string, values: Values) => {
    sections[key] = defined(values);
    if (!order.includes(key)) order.push(key);
  };
  for (const s of list) {
    if (s.type === 'hero') {
      const [first] = s.slides;
      if (page.key === 'home') set('hero', { headline: first.headline, subheadline: first.subheadline ?? '', photos: s.slides.slice(0, 8).map((x: Legacy) => ({ image: media(x.image) })) });
      else set('hero', { headline: first.headline, subheadline: first.subheadline ?? '', image: media(first.image) });
    } else if (page.key === 'home') {
      if (s.type === 'serviceGrid') set('services', { heading: s.heading, services: s.serviceSlugs.slice(0, 4).map((slug: string) => ({ slug })) });
      if (s.type === 'featuredProjects') set('projects', { heading: s.heading, limit: s.limit });
      if (s.type === 'gallery') set('gallery', { heading: s.heading, limit: s.limit });
      if (s.type === 'articles') set('stories', { heading: s.heading, limit: s.limit });
      if (s.type === 'testimonials') set('testimonials', { heading: s.heading, limit: s.limit });
      if (s.type === 'quoteForm') set('quote', {});
      if (s.type === 'cta') set('quote', { headline: s.headline, body: s.body, cta: s.cta && { label: s.cta.label, href: s.cta.href } });
    } else if (page.key === 'about') {
      if (s.type === 'photos') set('footprint', { heading: s.heading ?? '', photos: s.images.map((m: Legacy) => ({ image: media(m) })) });
      if (s.type === 'mediaText') {
        const item = defined({ heading: s.heading, body: plain(s.body), image: media(s.image), imageSide: s.imageSide ?? 'right' });
        if (!sections.whoWeAre) set('whoWeAre', item);
        else {
          if (!sections.programs) set('programs', { items: [] });
          (sections.programs!.items as Values[]).push(item);
        }
      }
    }
  }
  const header = page.sections.find((s) => s.key === 'header');
  if (header) set('header', { title: body.title, lead: body.lead ?? '' });
  // Contact's fixed layout never came from the old section list.
  const hidden = page.key === 'contact' ? [] : page.sections.filter((s) => s.hideable && !order.includes(s.key)).map((s) => s.key);
  return { sections, order, hidden };
}

/** What a stored draft or published copy means today, whichever editor wrote it. */
export function pageContent(page: PageDef, body: Legacy | null | undefined, legacySeo?: Values | null): PageContent {
  if (body && Array.isArray(body.sections)) {
    const seo = legacySeo as Legacy | null | undefined;
    return withDefaults(page, { ...fromList(page, body), seo: defined({ title: seo?.title, description: seo?.description, noindex: seo?.noindex, ogImage: media(seo?.ogImage) }) });
  }
  return withDefaults(page, body as Partial<PageContent> | null | undefined);
}

// ── definitions ──
const OLD = 'https://firebasestorage.googleapis.com/v0/b/greenscape-palawan.firebasestorage.app/o/';
const photo = (path: string, alt: string) => ({ url: `${OLD}${path}`, alt });

const text = (key: string, label: string, max = 120, required = true): Field => ({ type: 'text', key, label, max, required });
const area = (key: string, label: string, max: number, required = false): Field => ({ type: 'textarea', key, label, max, required });
const image = (key: string, label: string, ratio?: string): Field => ({ type: 'media', key, label, accept: ['image'], ratio, required: true });
const count = (max: number): Field => ({ type: 'number', key: 'limit', label: 'How many to show', min: 1, max, required: true });
const photos = (minItems: number, maxItems: number): Field => ({ type: 'list', key: 'photos', label: 'Photos', itemLabel: 'photo', minItems, maxItems, required: true, fields: [image('image', 'Photo')] });
const story: Field[] = [
  text('heading', 'Heading'),
  area('body', 'Text', 2000),
  image('image', 'Photo', '4 / 3'),
  { type: 'select', key: 'imageSide', label: 'Photo side', options: ['left', 'right'], required: true },
];
const feed = (key: string, label: string, heading: string, limit: number, max: number, description: string): SectionDef => ({
  key, label, description, hideable: true, fields: [text('heading', 'Heading'), count(max)], defaults: { heading, limit },
});

const SERVICES = ['garden-design', 'landscaping', 'garden-maintenance', 'garden-essentials'];

export const PAGES: PageDef[] = [
  {
    key: 'home',
    label: 'Home',
    path: '/',
    title: 'Greenscape Landscaping Services',
    reorderable: true,
    seo: { title: 'Greenscape Landscaping Services | Palawan', description: 'Garden design, landscaping, garden maintenance and plants in Puerto Princesa, Palawan.' },
    sections: [
      {
        key: 'hero',
        label: 'Hero',
        fields: [text('headline', 'Main headline'), area('subheadline', 'Description', 240), photos(1, 8)],
        defaults: {
          headline: 'Green today, greener tomorrow.',
          subheadline: 'Garden design, landscaping and care across Palawan, from our nurseries in Aborlan and Taytay.',
          photos: [
            photo('hero-images%2Fhero_1764522797991_0_Hero%20-%20Maremegmeng.webp?alt=media&token=1128243b-c3c8-49a9-b775-b6a3eb6efc69', 'Resort landscape at Maremegmeg Beach, El Nido'),
            photo('hero-images%2Fhero_1764522797992_1_hero_1763132715280_0_IMG_5694.webp?alt=media&token=b906427a-a1bb-45fe-9b17-c8fb8cbfca7c', 'Greenscape landscape project in Palawan'),
            photo('hero-images%2Fhero_1764522797992_2_hero_1763133618634_0_unnamed%20(3).webp?alt=media&token=38c11520-3ef3-4fc0-a710-f5f06949f8a3', 'Greenscape landscape project in Palawan'),
            photo('hero-images%2Fhero_1764522797992_3_hero_1763133618636_2_unnamed%20(1).webp?alt=media&token=94dbc47d-bd6f-4c95-a32f-bbd8f42cf11f', 'Greenscape landscape project in Palawan'),
            photo('hero-images%2Fhero_1764524403423_0_ezgif-50ffef9f5367ce88.webp?alt=media&token=a8457a34-35af-4762-877f-f69f4b54fe83', 'Greenscape landscape project in Palawan'),
          ].map((m) => ({ image: m })),
        },
      },
      {
        key: 'services',
        label: 'Services',
        description: 'The service cards come from Services.',
        hideable: true,
        fields: [text('heading', 'Heading'), { type: 'list', key: 'services', label: 'Services shown', itemLabel: 'service', maxItems: 4, required: true, fields: [{ type: 'select', key: 'slug', label: 'Service', options: SERVICES, required: true }] }],
        defaults: { heading: 'Four ways we look after a garden', services: SERVICES.map((slug) => ({ slug })) },
      },
      feed('projects', 'Featured projects', 'Gardens we have built', 4, 12, 'Projects marked as featured.'),
      feed('gallery', 'Gallery preview', 'From our sites', 8, 24, 'The first photos in Gallery.'),
      feed('stories', 'Stories', 'Stories from the team', 3, 12, 'The newest stories.'),
      feed('testimonials', 'Testimonials', 'What clients say', 3, 12, 'Approved client feedback.'),
      {
        key: 'quote',
        label: 'Quote invitation',
        hideable: true,
        fields: [text('headline', 'Headline'), area('body', 'Text', 400), { type: 'cta', key: 'cta', label: 'Button', required: true }],
        defaults: { headline: 'Tell us about your garden.', body: 'A site visit inside Puerto Princesa City is free. We reply to every request within one working day.', cta: { label: 'Request a quote', href: '/quote' } },
      },
    ],
  },
  {
    key: 'about',
    label: 'About',
    path: '/about',
    title: 'About Greenscape',
    reorderable: true,
    seo: { title: 'About Greenscape', description: 'Greenscape is a premier landscaping enterprise delivering sustainable, high-quality design, execution, and maintenance services, backed by extensive plant resources and a' },
    sections: [
      {
        key: 'hero',
        label: 'Hero',
        fields: [text('headline', 'Main headline'), area('subheadline', 'Description', 240), image('image', 'Photo')],
        defaults: { headline: 'About Greenscape', subheadline: '', image: photo('page-covers%2Fabout-greenscape-1766038905832.jpeg?alt=media&token=0e73108e-5374-4bae-b422-5f0632e38baa', 'Greenscape team on site') },
      },
      {
        key: 'whoWeAre',
        label: 'Who we are',
        hideable: true,
        fields: story,
        defaults: {
          heading: 'Who we are',
          body: 'Greenscape is an enterprise that is an expert in providing Quality service in the field of landscaping: with a wide variety Of plant resources and supply and a group of highly- skilled and knowledgeable gardeners. Our main objective is delivering High-caliber sustainable outputs spanning from design and execution to maintenance and care.\n\nThrough the collaboration of our farms: a 3.2 Hectare nursery plant production in Aborlan and a 7.3 Hectare ornamental plant production in Taytay, and with our main hub in Puerto Princesa that serve as our epicenter, we are able to cater to multiple resorts and business across the province, from north, all the way down to the south, and even to the nearby island and islets around mainland.\n\nWe aim to cultivate and nurture our inovative sparks to widen our scope and range while remaining genuine to the core that stands as our cornerstone.',
          image: photo('about-greenscape-sections%2Fwho-we-are-1763712118486.jpg?alt=media&token=22bf7276-3ad9-4cad-99ec-4da5a7335f52', 'Who we are?'),
          imageSide: 'right',
        },
      },
      {
        key: 'footprint',
        label: 'Our footprint',
        hideable: true,
        fields: [text('heading', 'Heading', 120, false), photos(1, 12)],
        defaults: { heading: 'Our Footprint', photos: [{ image: photo('about-greenscape-sections%2Fphoto-1763881922198-1763882611243.png?alt=media&token=a0182f7e-3c5f-4470-a756-b2a27ae3ca81', 'Our Footprint') }] },
      },
      {
        key: 'programs',
        label: 'Programs',
        hideable: true,
        fields: [{ type: 'list', key: 'items', label: 'Programs', itemLabel: 'program', maxItems: 8, required: true, fields: story }],
        defaults: {
          items: [
            { heading: 'Scholarship Program', body: 'Education is the cornerstone of progress, and we are proud to offer scholarships to deserving students pursuing any course of duty. We recognize that many talented individuals lack the financial means to support their education aspirations, which is why we extend a helping hand to those in need. Our scholarship program aims to remove barriers to education, enabling students to unlock their full potential and pursue their dreams.', image: photo('about-greenscape-sections%2Fsection-1763717645371-1763717709253.jpg?alt=media&token=e7562f69-63ff-497d-b0a7-4adb2d677e28', 'Scholarship Program'), imageSide: 'right' },
            { heading: 'Internship Opportunities', body: 'As a part of our commitment to nurturing future talent, we offer internship opportunities in landscaping and garden maintenance to students enrolled in the K-12 program of the department of education. Through hands-on experience and mentorship, interns gain valuable skills that will serve as their edge throughout their respective careers of choice in the future.', image: photo('about-greenscape-sections%2Fsection-1763716049614-1763716211160.jpg?alt=media&token=b20b24ae-b557-473d-bd46-adce00809cb7', 'Internship Opportunities'), imageSide: 'left' },
            { heading: 'Trainings Initiatives', body: "We believe in the power of empowerment through education and skills development. That's why we offer landscaping and garden maintenance training programs specifically tailored for women in the community, the public sector, and select government offices. By providing access to training opportunities, we empower the community and economic independence.", image: photo('about-greenscape-sections%2Fsection-1763717824441-1763717942186.jpg?alt=media&token=456ea52c-e6ed-4ed3-90d5-dd80fbaf3549', 'Trainings Initiatives'), imageSide: 'right' },
            { heading: 'Support for Livelihood', body: "We understand the importance of supporting local entrepreneurs and fostering sustainable livelihoods within our communities. That's why we partner with small-scale and backyard gardeners, offering support and resources to help their businesses thrive. We purchase plants and other garden products from these entrepreneurs, providing them with a steady source of income and helping them to expand their operations. Through this partnership, we promote economic resilience and encourage sustainable practices in gardening and agriculture.", image: photo('about-greenscape-sections%2Fsection-1763717944911-1764839515891.webp?alt=media&token=f9f28a0d-b839-4bf1-b69b-4631d1a069e2', 'Support for Livelihood'), imageSide: 'left' },
          ],
        },
      },
    ],
  },
  {
    key: 'contact',
    label: 'Contact',
    path: '/contact',
    title: 'Contact Greenscape',
    reorderable: false,
    seo: { title: 'Contact Greenscape', description: 'Visit the San Jose office, call, or send a message.' },
    sections: [
      { key: 'header', label: 'Page header', fields: [text('title', 'Title'), area('lead', 'Introduction', 240)], defaults: { title: 'Contact Greenscape', lead: 'Visit the San Jose office, call, or send a message.' } },
      { key: 'details', label: 'Contact details', description: 'Address, phone and email come from Site settings.', hideable: true, fields: [text('heading', 'Heading', 60)], defaults: { heading: 'Find us' } },
      { key: 'form', label: 'Message form', hideable: true, fields: [text('heading', 'Heading', 60)], defaults: { heading: 'Send a message' } },
    ],
  },
];

export const sitePage = (key: string) => PAGES.find((p) => p.key === key);
