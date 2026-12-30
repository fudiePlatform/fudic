/**
 * `renderRoute`: what every route module did on its own, written once — the request's `io`, the
 * links to the page in its other locales, the runtime's tags of the `<head>`, and the stream.
 */

import { describe, expect, it } from 'vitest';
import { GESTURE_LISTENER } from '@fudic/dom';
import {
  alternatesHtml,
  renderRoute,
  type AlternatesInfo,
  type PageIo,
  type RenderContext,
  type RouteModule,
  type RuntimeInfo,
} from '../src/index.js';

async function text(stream: ReadableStream<Uint8Array>): Promise<{ html: string; sizes: number[] }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let html = '';
  const sizes: number[] = [];
  for (let step = await reader.read(); !step.done; step = await reader.read()) {
    sizes.push(step.value.length);
    html += decoder.decode(step.value, { stream: true });
  }
  return { html, sizes };
}

const ctx = (over: Partial<RenderContext> = {}): RenderContext => ({ url: new URL('https://x.dev/'), nonce: '', ...over });

/** A route whose page records what it was handed and writes `out`. */
function recording(over: Partial<RouteModule> = {}, out = '<p>ok</p>') {
  const seen: { data?: unknown; io?: PageIo; ioc?: unknown; props?: unknown } = {};
  const route: RouteModule = {
    page: (w, data, io, ioc, props) => {
      Object.assign(seen, { data, io, ioc, props });
      w.raw(out);
    },
    runtime: undefined,
    alternates: undefined,
    ...over,
  };
  return { route, seen };
}

describe('renderRoute: what the page is handed', () => {
  it('with no resolution, the data and layout props the context brings; data defaults to {}', async () => {
    const a = recording();
    expect((await text(renderRoute(a.route, ctx({ data: { n: 1 }, layout: { l: 2 } })))).html).toBe('<p>ok</p>');
    expect(a.seen.data).toEqual({ n: 1 });
    expect(a.seen.props).toEqual({ l: 2 });

    const b = recording();
    await text(renderRoute(b.route, ctx()));
    expect(b.seen.data).toEqual({});
    expect(b.seen.props).toBeUndefined();
  });

  it('data that is falsy but defined is handed on as it is', async () => {
    const a = recording();
    await text(renderRoute(a.route, ctx({ data: null })));
    expect(a.seen.data).toBeNull();
  });

  it('the route’s own resolution, handed the context and the request’s container', async () => {
    const root = { container: true };
    let resolvedWith: unknown[] = [];
    const a = recording({
      root: () => root,
      ioc: true,
      resolve: async (c, r) => {
        resolvedWith = [c.url.pathname, r];
        return [{ from: 'resolve' }, { layout: 'resolve' }];
      },
    });
    await text(renderRoute(a.route, ctx({ url: new URL('https://x.dev/a'), data: { ignored: true } })));
    expect(resolvedWith).toEqual(['/a', root]);
    expect(a.seen.data).toEqual({ from: 'resolve' });
    expect(a.seen.props).toEqual({ layout: 'resolve' });
    expect(a.seen.ioc).toBe(root);
  });

  it('the container goes to the page only when the route says so', async () => {
    const a = recording({ root: () => ({}) });
    await text(renderRoute(a.route, ctx()));
    expect(a.seen.ioc).toBeUndefined();
    const b = recording({ ioc: true });
    await text(renderRoute(b.route, ctx()));
    expect(b.seen.ioc).toBeUndefined();
  });

  it('io carries the nonce, the error report and the runtime', async () => {
    const onError = (): void => {};
    const runtime: RuntimeInfo = { boot: '', main: '/m.js', pieces: [], inline: '' };
    const a = recording({ runtime });
    await text(renderRoute(a.route, ctx({ nonce: 'n1', onError })));
    expect(a.seen.io!.nonce).toBe('n1');
    expect(a.seen.io!.onError).toBe(onError);
    expect(a.seen.io!.runtime).toBe(runtime);
    expect(a.seen.io!.alternates).toBeUndefined();
  });

  it('with no onError in the context, io has none', async () => {
    const a = recording();
    await text(renderRoute(a.route, ctx()));
    expect(a.seen.io!.onError).toBeUndefined();
  });

  it('the chunks hold the route’s buffer, or STREAM_BUFFER', async () => {
    const big = 'x'.repeat(20);
    expect((await text(renderRoute(recording({ buffer: 8 }, big).route, ctx()))).sizes).toEqual([8, 8, 4]);
    expect((await text(renderRoute(recording({}, big).route, ctx()))).sizes).toEqual([20]);
  });

  it('an asynchronous page: what it flushes leaves first', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const route: RouteModule = {
      page: async (w) => {
        w.raw('<head></head>');
        w.flush();
        await gate;
        w.raw('<body></body>');
      },
      runtime: undefined,
      alternates: undefined,
    };
    const reader = renderRoute(route, ctx()).getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('<head></head>');
    release();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('<body></body>');
    expect((await reader.read()).done).toBe(true);
  });

  it('a resolution that rejects errors the stream', async () => {
    const boom = new Error('load');
    const a = recording({ resolve: () => Promise.reject(boom) });
    await expect(text(renderRoute(a.route, ctx()))).rejects.toBe(boom);
  });
});

describe('io.head: the runtime’s tags', () => {
  /** The tags, without the listener every page that hydrates carries: its own test looks at it. */
  async function head(...args: Parameters<typeof whole>): Promise<string> {
    return (await whole(...args)).replace(/<script(?: nonce="N")?>\(function.*?<\/script>/u, '');
  }

  async function whole(
    runtime: RuntimeInfo | undefined,
    inline: boolean,
    nonce = '',
    alternates?: AlternatesInfo,
    { hydrates = true, parted = false }: { hydrates?: boolean; parted?: boolean } = {},
  ): Promise<string> {
    const a = recording({ runtime, alternates });
    await text(renderRoute(a.route, ctx({ nonce, url: new URL('https://x.dev/es/a') })));
    return a.seen.io!.head(inline, hydrates, parted);
  }

  const base: RuntimeInfo = { boot: '', main: '/m.js', pieces: [], inline: '' };

  it('a page that hydrates carries the listener of the gestures, once and before the runtime', async () => {
    for (const inline of [false, true]) {
      const html = await whole({ ...base, inline: 'run()' }, inline, 'N');
      expect(html.startsWith(`<script nonce="N">${GESTURE_LISTENER}</script>`)).toBe(true);
      expect(html.split(GESTURE_LISTENER)).toHaveLength(2);
    }
  });

  it('a page with no state carries not one byte of script', async () => {
    for (const inline of [false, true]) {
      expect(await whole({ ...base, pieces: ['/a.js'], later: ['/l.js'], inline: 'run()' }, inline, 'N', undefined, { hydrates: false })).toBe('');
    }
  });

  it('no runtime, no tags — even with alternates', async () => {
    expect(await head(undefined, false)).toBe('');
    expect(await head(undefined, true, '', { locale: 'es', locales: ['en', 'es'], base: '/' })).toBe('');
  });

  it('by URL with no pieces: the runtime alone, no preload', async () => {
    expect(await head(base, false)).toBe('<script type="module" src="/m.js"></script>');
  });

  it('by URL with pieces: the runtime and its pieces preloaded, then the low-priority ones', async () => {
    expect(await head({ ...base, pieces: ['/a.js', '/b.js'], later: ['/l.js'] }, false)).toBe(
      '<link rel="modulepreload" href="/m.js"><link rel="modulepreload" href="/a.js"><link rel="modulepreload" href="/b.js">' +
        '<link rel="modulepreload" fetchpriority="low" href="/l.js"><script type="module" src="/m.js"></script>',
    );
  });

  it('later pieces with no pieces are still preloaded with low priority', async () => {
    expect(await head({ ...base, later: ['/l.js'] }, false)).toBe(
      '<link rel="modulepreload" fetchpriority="low" href="/l.js"><script type="module" src="/m.js"></script>',
    );
  });

  it('the boot entry first, and the nonce on every tag', async () => {
    expect(await head({ ...base, boot: '/boot.js', pieces: ['/a.js'], later: ['/l.js'] }, false, 'N')).toBe(
      '<script type="module" nonce="N" src="/boot.js"></script>' +
        '<link rel="modulepreload" nonce="N" href="/m.js"><link rel="modulepreload" nonce="N" href="/a.js">' +
        '<link rel="modulepreload" fetchpriority="low" nonce="N" href="/l.js">' +
        '<script type="module" nonce="N" src="/m.js"></script>',
    );
  });

  it('inline: the runtime written in the page, with its nonce, and no preload', async () => {
    expect(await head({ ...base, boot: '/boot.js', pieces: ['/a.js'], inline: 'run()' }, true, 'N')).toBe(
      '<script type="module" nonce="N" src="/boot.js"></script><script type="module" nonce="N">run()</script>',
    );
  });

  it('inline asked but the runtime has no inline text: by URL, with no preload', async () => {
    expect(await head({ ...base, pieces: ['/a.js'] }, true)).toBe('<script type="module" src="/m.js"></script>');
  });

  it('a page with nothing to hydrate: the boot entry alone, in either form (BUG-31 §T1)', async () => {
    const runtime = { ...base, boot: '/boot.js', pieces: ['/a.js'], later: ['/l.js'], inline: 'run()' };
    const boot = '<script type="module" nonce="N" src="/boot.js"></script>';
    expect(await head(runtime, false, 'N', undefined, { hydrates: false })).toBe(boot);
    expect(await head(runtime, true, 'N', undefined, { hydrates: false })).toBe(boot);
    // And without a boot entry, nothing at all.
    expect(await head(base, false, '', undefined, { hydrates: false })).toBe('');
  });

  it('a page in parts runs the runtime async, by URL and inline (SDD-70)', async () => {
    expect(await head({ ...base, boot: '/boot.js', pieces: ['/a.js'] }, false, 'N', undefined, { parted: true })).toBe(
      '<script type="module" nonce="N" src="/boot.js"></script>' +
        '<link rel="modulepreload" nonce="N" href="/m.js"><link rel="modulepreload" nonce="N" href="/a.js">' +
        '<script type="module" async nonce="N" src="/m.js"></script>',
    );
    expect(await head({ ...base, inline: 'run()' }, true, '', undefined, { parted: true })).toBe(
      '<script type="module" async>run()</script>',
    );
    expect(await head(base, true, '', undefined, { parted: true })).toBe('<script type="module" async src="/m.js"></script>');
  });

  it('the alternates go in front of the runtime', async () => {
    expect(await head(base, false, '', { locale: 'es', locales: ['en', 'es'], base: '/', root: 'en' })).toBe(
      '<link rel="canonical" href="https://x.dev/es/a">' +
        '<link rel="alternate" hreflang="en" href="https://x.dev/a">' +
        '<link rel="alternate" hreflang="es" href="https://x.dev/es/a">' +
        '<link rel="alternate" hreflang="x-default" href="https://x.dev/a">' +
        '<script type="module" src="/m.js"></script>',
    );
  });

  it('io.alternates holds the same links', async () => {
    const a = recording({ alternates: { locale: 'es', locales: ['en', 'es'], base: '/', root: 'en' } });
    await text(renderRoute(a.route, ctx({ url: new URL('https://x.dev/es/a') })));
    expect(a.seen.io!.alternates).toBe(alternatesHtml({ locale: 'es', locales: ['en', 'es'], base: '/', root: 'en' }, new URL('https://x.dev/es/a')));
  });
});

describe('alternatesHtml', () => {
  const links = (canonical: string, alternates: readonly [string, string][], xDefault: string): string =>
    `<link rel="canonical" href="${canonical}">` +
    alternates.map(([l, h]) => `<link rel="alternate" hreflang="${l}" href="${h}">`).join('') +
    `<link rel="alternate" hreflang="x-default" href="${xDefault}">`;

  it.each<[string, AlternatesInfo, string, string]>([
    ['a prefixed page, with a root locale', { locale: 'es', locales: ['en', 'es'], base: '/', root: 'en' }, 'https://x.dev/es/docs/a',
      links('https://x.dev/es/docs/a', [['en', 'https://x.dev/docs/a'], ['es', 'https://x.dev/es/docs/a']], 'https://x.dev/docs/a')],
    ['the root locale’s own page', { locale: 'en', locales: ['en', 'es'], base: '/', root: 'en' }, 'https://x.dev/docs/a',
      links('https://x.dev/docs/a', [['en', 'https://x.dev/docs/a'], ['es', 'https://x.dev/es/docs/a']], 'https://x.dev/docs/a')],
    ['a language’s home is /es, the root’s is the base', { locale: 'es', locales: ['en', 'es'], base: '/', root: 'en' }, 'https://x.dev/es',
      links('https://x.dev/es', [['en', 'https://x.dev/'], ['es', 'https://x.dev/es']], 'https://x.dev/')],
    ['the root home', { locale: 'en', locales: ['en', 'es'], base: '/', root: 'en' }, 'https://x.dev/',
      links('https://x.dev/', [['en', 'https://x.dev/'], ['es', 'https://x.dev/es']], 'https://x.dev/')],
    ['no root locale: every locale prefixed, x-default without prefix', { locale: 'es', locales: ['en', 'es'], base: '/' }, 'https://x.dev/es/a',
      links('https://x.dev/es/a', [['en', 'https://x.dev/en/a'], ['es', 'https://x.dev/es/a']], 'https://x.dev/a')],
    ['under a base', { locale: 'es', locales: ['en', 'es'], base: '/fudic/', root: 'en' }, 'https://x.dev/fudic/es/a',
      links('https://x.dev/fudic/es/a', [['en', 'https://x.dev/fudic/a'], ['es', 'https://x.dev/fudic/es/a']], 'https://x.dev/fudic/a')],
    ['a path outside the base is taken as it is', { locale: 'en', locales: ['en'], base: '/fudic/', root: 'en' }, 'https://x.dev/other',
      links('https://x.dev/fudic/other', [['en', 'https://x.dev/fudic/other']], 'https://x.dev/fudic/other')],
    ['on the site, not the request’s origin', { locale: 'es', locales: ['en', 'es'], base: '/', root: 'en', site: 'https://fudic.dev' }, 'http://localhost:5173/es/a',
      links('https://fudic.dev/es/a', [['en', 'https://fudic.dev/a'], ['es', 'https://fudic.dev/es/a']], 'https://fudic.dev/a')],
    ['an href escaped for its attribute', { locale: 'en', locales: ['en'], base: '/', root: 'en' }, 'https://x.dev/a&b',
      links('https://x.dev/a&amp;b', [['en', 'https://x.dev/a&amp;b']], 'https://x.dev/a&amp;b')],
  ])('%s', (_name, info, url, html) => {
    expect(alternatesHtml(info, new URL(url))).toBe(html);
  });
});
