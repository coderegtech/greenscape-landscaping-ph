// The generated /sw.js run against a fake worker scope: what it shows for a push and where a click goes.
import { describe, expect, it, vi } from 'vitest';
import { swSource } from '../../packages/ui/src/notifications/sw.ts';

const ORIGIN = 'https://app.example.test';

interface Win { url: string; controlled?: boolean; focused?: boolean; visibilityState?: string; focus: () => Promise<void>; navigate: (u: string) => Promise<unknown> }
const win = (path: string, over: Partial<Win> = {}): Win => ({ url: ORIGIN + path, focus: vi.fn(async () => {}), navigate: vi.fn(async () => ({})), ...over });

function worker(wins: Win[] = [], endpoint = 'https://fcm.googleapis.com/x') {
  const handlers: Record<string, (e: unknown) => void> = {};
  const shown: [string, any][] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  // The browser's rule: one focus() or openWindow() per click.
  let used = false;
  const spend = () => { if (used) throw new Error('InvalidAccessError'); used = true; };
  const openWindow = vi.fn(async () => spend());
  for (const w of wins) {
    const focus = w.focus;
    w.focus = vi.fn(async () => { spend(); await focus(); });
  }
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (name: string, fn: (e: unknown) => void) => void (handlers[name] = fn),
    clients: { matchAll: async (o: { includeUncontrolled?: boolean }) => wins.filter((w) => o.includeUncontrolled || w.controlled !== false), openWindow },
    registration: { showNotification: async (t: string, o: unknown) => void shown.push([t, o]), pushManager: { getSubscription: async () => ({ endpoint }) } },
  };
  new Function('self', swSource())(self);
  const fire = async (name: string, event: object) => {
    let done: Promise<unknown> = Promise.resolve();
    handlers[name]!({ ...event, waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  const push = (raw: string) => fire('push', { data: { json: () => JSON.parse(raw), text: () => raw } });
  const click = (url: string, action = '') => {
    used = false;
    return fire('notificationclick', { action, notification: { close: vi.fn(), data: { url } } });
  };
  return { push, click, shown, openWindow };
}

describe('push event', () => {
  it('shows title, body, timestamp, image, category, route and actions', async () => {
    const w = worker();
    await w.push(JSON.stringify({ title: 'T', body: 'B', url: '/leave', tag: 'n1', timestamp: 123, image: '/a.png', category: 'hr' }));
    expect(w.shown).toEqual([['T', expect.objectContaining({ body: 'B', tag: 'n1', timestamp: 123, image: '/a.png', data: { url: '/leave', category: 'hr' } })]]);
    expect(w.shown[0]![1].actions.map((a: { action: string }) => a.action)).toEqual(['open', 'dismiss']);
  });

  it.each(['null', '3', '"text"', '[1]', 'not json', '{"title":{},"url":7}'])('still shows something for the payload %s', async (raw) => {
    const w = worker();
    await w.push(raw);
    expect(w.shown).toHaveLength(1);
    expect(w.shown[0]![0]).toBe('Greenscape');
    expect(w.shown[0]![1].data.url).toBe('/');
  });

  it('stays quiet while a tab is focused, except on Safari, which requires a visible notification', async () => {
    const focused = win('/', { focused: true, visibilityState: 'visible' });
    const chrome = worker([focused]);
    await chrome.push('{"title":"T"}');
    expect(chrome.shown).toHaveLength(0);
    const safari = worker([focused], 'https://web.push.apple.com/abc');
    await safari.push('{"title":"T"}');
    expect(safari.shown).toHaveLength(1);
  });
});

describe('notification click', () => {
  it('reuses an open tab and takes it to the route', async () => {
    const tab = win('/');
    const w = worker([tab]);
    await w.click('/leave');
    expect(tab.focus).toHaveBeenCalled();
    expect(tab.navigate).toHaveBeenCalledWith(`${ORIGIN}/leave`);
    expect(w.openWindow).not.toHaveBeenCalled();
  });

  it('prefers the tab already on the route and does not reload it', async () => {
    const other = win('/');
    const there = win('/leave', { controlled: false });
    const w = worker([other, there]);
    await w.click('/leave');
    expect(there.focus).toHaveBeenCalled();
    expect(there.navigate).not.toHaveBeenCalled();
    expect(other.focus).not.toHaveBeenCalled();
  });

  it('opens a window, without focusing first, when there is no tab it can navigate', async () => {
    for (const wins of [[], [win('/', { controlled: false })]]) {
      const w = worker(wins);
      await w.click('/leave');
      expect(w.openWindow).toHaveBeenCalledWith(`${ORIGIN}/leave`);
    }
  });

  it('never opens a foreign address, and Dismiss opens nothing', async () => {
    const w = worker();
    await w.click('https://evil.example/x');
    expect(w.openWindow).toHaveBeenCalledWith(`${ORIGIN}/`);
    w.openWindow.mockClear();
    await w.click('/leave', 'dismiss');
    expect(w.openWindow).not.toHaveBeenCalled();
  });
});
