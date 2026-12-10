'use client';
// Section pages (Home, About, Contact): sections on the left, the real page with the saved draft in the middle, the
// selected section's fields on the right. The page definition comes from the API (@greenscape/content pages.ts).
import type { Field as PageField, PageContent, PageDef } from '@greenscape/content';
import { Badge } from '@greenscape/ui/components/badge';
import { Button } from '@greenscape/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@greenscape/ui/components/dialog';
import { toast } from '@greenscape/ui/components/sonner';
import { cn } from '@greenscape/ui/lib/utils';
import { ArrowDown, ArrowUp, ExternalLink, GripVertical } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { previewToken, publish, requestReview, revisions, rollback, rollbackPublished, saveDraft, sitePageDoc } from '@/app/(console)/cms/actions';
import { type Field, setIn } from '@/lib/content-types';
import { Fields, FormProvider } from './fields';

export interface SiteDoc { slug: string; status: string; revision: number; publishAt: string | null; publishedAt: string | null; draft: PageContent; published: PageContent; hasUnpublishedChanges: boolean }
type Rev = { revision: number; note?: string; createdAt: string; by: { displayName?: string | null; email?: string } | null };
type Failure = { status: number; error: string; details?: unknown };

const fmt = (iso: string) => new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
const WIDTHS = { Desktop: 1280, Tablet: 768, Mobile: 390 } as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const LEAVE = 'Leave without saving your changes?';

/** The page definition's field, as the console's form components describe it. */
function formField(f: PageField): Field {
  const base = { key: f.key, label: f.label, hint: f.hint, required: f.required };
  switch (f.type) {
    case 'textarea':
      return { ...base, kind: 'textarea', max: f.max };
    case 'url':
      return { ...base, kind: 'url' };
    case 'text':
    case 'email':
    case 'phone':
      return { ...base, kind: 'text', max: f.max };
    case 'icon':
      return { ...base, kind: 'text' };
    case 'boolean':
      return { ...base, kind: 'toggle' };
    case 'number':
      return { ...base, kind: 'number' };
    case 'select':
      return { ...base, kind: 'select', options: Object.fromEntries(f.options.map((o) => [o, o.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())])) };
    case 'media':
      return { ...base, kind: 'image', focal: true };
    case 'cta':
      return { ...base, kind: 'group', fields: [{ kind: 'text', key: 'label', label: 'Button text', max: 60 }, { kind: 'url', key: 'href', label: 'Goes to', hint: 'A site path such as /about, an #anchor, or a full https link.' }] };
    case 'list':
      return {
        ...base,
        kind: 'list',
        itemLabel: f.itemLabel,
        maxItems: f.maxItems,
        titleKey: f.fields.find((x) => x.key === 'heading')?.key,
        fields: f.fields.map(formField),
        newItem: () => Object.fromEntries(f.fields.flatMap((x) => (x.type === 'select' ? [[x.key, x.options[0]]] : x.type === 'text' || x.type === 'textarea' ? [[x.key, '']] : []))),
      };
  }
}

/** The real page at a real device width, scaled to fit. */
function Preview({ src, width }: { src: string; width: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const seen = new ResizeObserver(([e]) => setSize({ w: e!.contentRect.width, h: e!.contentRect.height }));
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);
  const scale = Math.min(1, size.w / width) || 1;
  return (
    <div ref={box} className="relative h-[70svh] overflow-hidden border border-rule bg-paper-2">
      {size.w > 0 && <iframe title="Page preview" src={src} className="absolute top-0 origin-top-left bg-white" style={{ width, height: size.h / scale, transform: `scale(${scale})`, left: Math.max(0, (size.w - width * scale) / 2) }} />}
    </div>
  );
}

export function PageEditor({ pages, seoFields, doc, section, webUrl, canWrite, canPublish }: { pages: PageDef[]; seoFields: PageField[]; doc: SiteDoc; section?: string; webUrl: string; canWrite: boolean; canPublish: boolean }) {
  const router = useRouter();
  const def = pages.find((p) => p.key === doc.slug)!;
  const [saved, setSaved] = useState(doc);
  const [body, setBody] = useState(doc.draft);
  const [errors, setErrors] = useState<{ path: string; message: string }[]>([]);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(section && (section === 'seo' || def.sections.some((s) => s.key === section)) ? section : def.sections[0]!.key);
  const [device, setDevice] = useState<keyof typeof WIDTHS>('Desktop');
  const [pane, setPane] = useState<'sections' | 'preview' | 'fields'>('fields');
  const [token, setToken] = useState('');
  const [dragged, setDragged] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'publish' | 'history' | null>(null);
  const [checked, setChecked] = useState(false);
  const [at, setAt] = useState('');
  const [revs, setRevs] = useState<Rev[] | null>(null);
  const dirty = !same(body, saved.draft);

  const adopt = useCallback((next: SiteDoc) => {
    setSaved(next);
    setBody(next.draft);
    setErrors([]);
    setConflict(false);
  }, [setSaved, setBody, setErrors, setConflict]);

  // Someone else's save or publish: take it only when there is nothing of ours to lose.
  const latest = useRef({ dirty, revision: saved.revision });
  useEffect(() => { latest.current = { dirty, revision: saved.revision }; });
  useEffect(() => {
    if (!latest.current.dirty && doc.revision > latest.current.revision) adopt(doc);
  }, [doc, adopt]);
  useEffect(() => {
    const check = async () => {
      if (latest.current.dirty) return;
      const res = await sitePageDoc(def.key);
      if (res.ok && !latest.current.dirty && (res.data as SiteDoc).revision > latest.current.revision) adopt(res.data as SiteDoc);
    };
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [def.key, adopt]);

  // The token lasts 60 minutes.
  useEffect(() => {
    const refresh = async () => {
      const res = await previewToken();
      if (res.ok) setToken(res.data.token);
      else toast.error(res.error);
    };
    void refresh();
    const timer = setInterval(refresh, 45 * 60_000);
    return () => clearInterval(timer);
  }, []);

  // Warn before leaving with unsaved edits: reloads and closing, and links inside the console.
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      const a = (e.target as Element).closest('a[href]');
      if (a && a.getAttribute('target') !== '_blank' && !window.confirm(LEAVE)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
    };
  }, [dirty]);

  const select = (key: string) => {
    setSelected(key);
    setPane('fields');
    window.history.replaceState(null, '', `?section=${key}`);
  };
  const edit = (path: (string | number)[], value: unknown) => setBody((b) => setIn(b as unknown as Record<string, unknown>, path, value) as unknown as PageContent);

  const fail = (res: Failure) => {
    if (res.status === 409) return setConflict(true);
    if (res.status === 400 && Array.isArray(res.details)) setErrors(res.details as { path: string; message: string }[]);
    toast.error(res.error);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };
  const reload = async () => {
    const res = await sitePageDoc(def.key);
    if (res.ok) adopt(res.data as SiteDoc);
    else toast.error(res.error);
  };

  const onSave = () =>
    run(async () => {
      const res = await saveDraft('pages', def.key, body, {}, saved.revision);
      if (!res.ok) return fail(res);
      adopt(res.data as SiteDoc);
      toast.success('Draft saved');
    });
  const onPublish = () =>
    run(async () => {
      const when = at ? new Date(`${at}:00+08:00`).toISOString() : undefined;
      const res = await publish('pages', def.key, when);
      setDialog(null);
      if (!res.ok) return fail(res);
      await reload();
      toast.success(when ? `Scheduled for ${fmt(when)}` : 'Published. The site updates within a few seconds.');
    });
  const onReview = () =>
    run(async () => {
      const res = await requestReview(def.key);
      if (res.ok) toast.success('Review requested');
      else toast.error(res.error);
    });
  const onHistory = async () => {
    setDialog('history');
    setRevs(null);
    const res = await revisions('pages', def.key);
    if (res.ok) setRevs(res.data as Rev[]);
    else toast.error(res.error);
  };
  const onRestore = (revision: number, live: boolean) =>
    run(async () => {
      if (live && !window.confirm(`Put version ${revision} live now? Visitors see it straight away.`)) return;
      if (!live && dirty && !window.confirm('Discard your unsaved changes and restore this version?')) return;
      const res = live ? await rollbackPublished(def.key, revision) : await rollback('pages', def.key, revision);
      if (!res.ok) return fail(res);
      // Rolling the live page back leaves the draft, and so any unsaved text, alone.
      if (live && dirty) setSaved(res.data as SiteDoc);
      else adopt(res.data as SiteDoc);
      setDialog(null);
      toast.success(live ? `Version ${revision} is live` : `Version ${revision} restored as the draft. Publish to put it live.`);
    });

  const status = dirty ? 'Unsaved draft' : saved.revision === 0 ? 'Not started' : saved.publishAt ? 'Scheduled' : saved.hasUnpublishedChanges || !saved.publishedAt ? 'Draft changes' : 'Published';
  const order = body.order;
  const move = (key: string, to: number) => {
    if (to < 0 || to >= order.length) return;
    const next = order.filter((k) => k !== key);
    next.splice(to, 0, key);
    edit(['order'], next);
  };
  const current = def.sections.find((s) => s.key === selected);
  const errorMap = Object.fromEntries(errors.map((e) => [e.path, e.message]));
  const jump = (path: string) => {
    const [root, key] = path.split('.');
    select(root === 'seo' ? 'seo' : key!);
    setTimeout(() => document.getElementById(`f-${path.split('.').join('-')}`)?.focus(), 50);
  };
  const src = token ? `${webUrl}${def.path}?cmsPreview=${encodeURIComponent(token)}${current ? `&cmsFocus=${current.key}` : ''}` : '';
  const cantPublish = dirty || busy || saved.revision === 0;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-3xl">{def.label} page</h2>
          <p className="text-sm text-ink-2">Edit text and photos section by section. Changes stay in draft until they are published.</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-ink">
          Page
          <select value={def.key} onChange={(e) => { if (!dirty || window.confirm(LEAVE)) router.push(`/cms/pages/${e.target.value}`); }} className="h-10 min-w-40 border border-rule-strong bg-paper-3 px-3">
            {pages.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </label>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 border border-rule bg-paper-2 p-3">
        <p className="flex items-center gap-2 text-sm text-muted">
          <Badge variant={status === 'Published' ? 'signal' : 'outline'}>{status}</Badge>
          {saved.publishAt && <span>goes live {fmt(saved.publishAt)}</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" disabled={!dirty || busy} onClick={() => { if (window.confirm('Discard your unsaved changes?')) adopt(saved); }}>Discard</Button>
          <Button size="sm" variant="ghost" onClick={onHistory} disabled={busy}>History</Button>
          {src && <Button size="sm" variant="ghost" asChild><a href={src} target="_blank" rel="noopener" className="no-underline">Open preview <ExternalLink aria-hidden /></a></Button>}
          {canWrite && <Button size="sm" variant="secondary" onClick={onSave} disabled={!dirty || busy}>Save draft</Button>}
          {canPublish && <Button size="sm" disabled={cantPublish} onClick={() => { setChecked(false); setAt(''); setDialog('publish'); }}>Publish</Button>}
          {!canPublish && canWrite && <Button size="sm" disabled={cantPublish} onClick={onReview}>Request review</Button>}
        </div>
      </div>

      {conflict && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-danger bg-paper-2 px-4 py-3 text-sm text-ink">
          Someone else saved this page after you opened it. Your text is still here; copy what you need before reloading.
          <Button size="sm" variant="secondary" onClick={() => run(reload)}>Reload latest version</Button>
        </div>
      )}
      {errors.length > 0 && (
        <div role="alert" className="border-l-2 border-danger bg-paper-2 px-4 py-3 text-sm text-ink">
          <ul>
            {errors.map((e) => (
              <li key={e.path}>
                <button type="button" className="text-left underline" onClick={() => jump(e.path)}>{e.path.replace(/^sections\./, '').replaceAll('.', ' › ')}: {e.message}</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div role="group" aria-label="Editor panels" className="flex gap-2 xl:hidden">
        {(['sections', 'preview', 'fields'] as const).map((p) => <Button key={p} size="sm" variant={pane === p ? 'secondary' : 'ghost'} aria-pressed={pane === p} onClick={() => setPane(p)}>{p[0]!.toUpperCase() + p.slice(1)}</Button>)}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[16rem_minmax(0,1fr)_22rem]">
        <section aria-label="Sections" className={cn('flex-col gap-2 xl:flex', pane === 'sections' ? 'flex' : 'hidden')}>
          <h3 className="text-lg">Sections</h3>
          {def.reorderable && <p className="text-xs text-muted">Drag sections or use the arrows to change their order.</p>}
          <ol className="flex flex-col gap-1">
            {order.map((key, i) => {
              const s = def.sections.find((x) => x.key === key)!;
              const hidden = body.hidden.includes(key);
              return (
                <li
                  key={key}
                  draggable={def.reorderable && canWrite}
                  onDragStart={() => setDragged(key)}
                  onDragOver={(e) => { if (def.reorderable && dragged) e.preventDefault(); }}
                  onDrop={() => { if (dragged) move(dragged, i); setDragged(null); }}
                  onDragEnd={() => setDragged(null)}
                  className={cn('flex items-center gap-1 border px-2 py-1', selected === key ? 'border-signal bg-paper-2' : 'border-rule')}
                >
                  {def.reorderable && <GripVertical aria-hidden className="size-4 shrink-0 cursor-grab text-muted" />}
                  <button type="button" aria-current={selected === key} onClick={() => select(key)} className="min-w-0 flex-1 py-1 text-left text-sm text-ink">
                    {s.label}
                    {hidden && <span className="ml-1 text-xs text-muted">Hidden</span>}
                    {!same(body.sections[key], saved.published.sections[key]) && <span className="ml-1 text-xs text-ink-2">Edited</span>}
                  </button>
                  {def.reorderable && (
                    <>
                      <Button size="icon-sm" variant="ghost" aria-label={`Move ${s.label} up`} disabled={!canWrite || i === 0} onClick={() => move(key, i - 1)}><ArrowUp /></Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Move ${s.label} down`} disabled={!canWrite || i === order.length - 1} onClick={() => move(key, i + 1)}><ArrowDown /></Button>
                    </>
                  )}
                  {s.hideable && <input type="checkbox" aria-label={`Show ${s.label}`} checked={!hidden} disabled={!canWrite} onChange={(e) => edit(['hidden'], e.target.checked ? body.hidden.filter((k) => k !== key) : [...body.hidden, key])} className="size-4 accent-(--gs-signal)" />}
                </li>
              );
            })}
          </ol>
          <button type="button" aria-current={selected === 'seo'} onClick={() => select('seo')} className={cn('border px-2 py-2 text-left text-sm text-ink', selected === 'seo' ? 'border-signal bg-paper-2' : 'border-rule')}>Search and sharing</button>
        </section>

        <section aria-label="Preview" className={cn('min-w-0 flex-col gap-2 xl:flex', pane === 'preview' ? 'flex' : 'hidden')}>
          <div className="flex justify-center gap-2">
            {(Object.keys(WIDTHS) as (keyof typeof WIDTHS)[]).map((d) => <Button key={d} size="sm" variant={device === d ? 'secondary' : 'ghost'} aria-pressed={device === d} onClick={() => setDevice(d)}>{d}</Button>)}
          </div>
          {dirty && <p className="text-center text-xs text-muted">The preview shows the last saved draft.</p>}
          {/* A new key reloads the frame after every save. */}
          {src && <Preview key={saved.revision} src={src} width={WIDTHS[device]} />}
        </section>

        <section aria-label="Fields" className={cn('min-w-0 flex-col gap-4 xl:flex xl:max-h-[80svh] xl:overflow-y-auto xl:pr-1', pane === 'fields' ? 'flex' : 'hidden')}>
          <h3 className="text-lg">{current?.label ?? 'Search and sharing'}</h3>
          {current?.description && <p className="text-sm text-muted">{current.description}</p>}
          <fieldset disabled={!canWrite}>
            <FormProvider value={{ set: edit, errors: errorMap }}>
              {current
                ? <Fields key={current.key} fields={current.fields.map(formField)} value={body.sections[current.key]} path={['sections', current.key]} />
                : <Fields key="seo" fields={seoFields.map(formField)} value={body.seo} path={['seo']} />}
            </FormProvider>
          </fieldset>
        </section>
      </div>

      <Dialog open={dialog === 'publish'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="border-rule bg-paper p-5">
          <DialogTitle className="text-xl">Publish {def.label}</DialogTitle>
          <DialogDescription className="text-sm text-ink-2">The saved draft replaces what visitors see.</DialogDescription>
          <label className="flex items-center gap-3 text-sm text-ink">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="size-5 accent-(--gs-signal)" />
            I checked desktop and mobile
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Schedule for later (optional, Philippine time)
            <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="h-10 border border-rule-strong bg-paper-3 px-3 text-sm" />
          </label>
          <Button className="self-end" disabled={!checked || busy} onClick={onPublish}>{at ? 'Schedule' : 'Publish now'}</Button>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'history'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-h-[80svh] overflow-y-auto border-rule bg-paper p-5 sm:max-w-2xl">
          <DialogTitle className="text-xl">History</DialogTitle>
          <DialogDescription className="text-sm text-ink-2">The last 100 saves and publishes.</DialogDescription>
          {!revs && <p className="text-sm text-muted">Loading versions…</p>}
          {revs && !revs.length && <p className="text-sm text-muted">No earlier versions yet.</p>}
          <ol className="flex flex-col divide-y divide-rule">
            {revs?.map((r) => (
              <li key={`${r.revision}-${r.createdAt}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-sm text-ink">
                  Version {r.revision}{r.note ? `, ${r.note}` : ''}
                  <span className="block text-xs text-muted">{fmt(r.createdAt)}{r.by ? ` by ${r.by.displayName ?? r.by.email}` : ''}</span>
                </span>
                <span className="flex gap-1">
                  {canWrite && <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRestore(r.revision, false)}>Restore to draft</Button>}
                  {canPublish && <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRestore(r.revision, true)}>Make live</Button>}
                </span>
              </li>
            ))}
          </ol>
        </DialogContent>
      </Dialog>
    </div>
  );
}
