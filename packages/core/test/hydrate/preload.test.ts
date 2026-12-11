/**
 * SDD-17 §4.7.1: the channel of a page with no Service Worker. It fetches and parses,
 * it does NOT evaluate, and it says so when the chunk is in place.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createPreloadWarmChannel } from '../../src/hydrate/warm/preload.js';
import { WARMED_EVENT, type WarmedDetail } from '../../src/hydrate/warm/channel.js';

function links(): HTMLLinkElement[] {
  return [...document.head.querySelectorAll('link')];
}

/** The tags announced from now on. */
function listen(): string[] {
  const seen: string[] = [];
  document.addEventListener(WARMED_EVENT, (e) => {
    seen.push((e as CustomEvent<WarmedDetail>).detail.tag);
  });
  return seen;
}

/** Let the promises the channel chains settle. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Fire `load` on every link of the head whose URL ends in `path`. */
function land(...paths: readonly string[]): void {
  for (const link of links()) {
    if (paths.some((p) => link.href.endsWith(p))) link.dispatchEvent(new Event('load'));
  }
}

describe('the modulepreload channel', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
  });

  it('deposits one modulepreload per chunk, and evaluates none of them', () => {
    createPreloadWarmChannel({ document }).warm(
      ['/h/app-counter.js', '/h/app-toggle.js'],
      ['app-counter', 'app-toggle'],
    );

    expect(links().map((l) => [l.rel, l.getAttribute('href')])).toEqual([
      ['modulepreload', '/h/app-counter.js'],
      ['modulepreload', '/h/app-toggle.js'],
    ]);
    // Low, like the worker's `fetch(url, { priority: 'low' })`: warm is background network
    // in both channels, or it is not warm (§4.7).
    expect(links().map((l) => l.getAttribute('fetchpriority'))).toEqual(['low', 'low']);
    // `preload` would fetch it as a plain resource and `prefetch` would not parse it;
    // neither of the three evaluates, which is the invariant this channel must keep.
    expect(document.head.querySelector('script')).toBeNull();
  });

  it('reports each chunk by tag when it lands, and not when it fails', async () => {
    const seen = listen();

    createPreloadWarmChannel({ document }).warm(
      ['/h/app-toggle.js', '/h/app-broken.js'],
      ['app-toggle', 'app-broken'],
    );
    await flush();
    expect(seen).toEqual([]); // ordered, not yet arrived

    links()[0]?.dispatchEvent(new Event('load'));
    links()[1]?.dispatchEvent(new Event('error'));
    await flush();
    expect(seen).toEqual(['app-toggle']);
  });

  it('defaults to the page it runs in', () => {
    createPreloadWarmChannel().warm(['/h/app-solo.js'], ['app-solo']);

    expect(links()).toHaveLength(1);
  });
});

/**
 * BUG-53 §4.3 and SDD-93 §3.3: with the graphs the build wrote into the page, a link per file of
 * each tag's graph, and the files every tag loads named once under `"*"`.
 */
describe('the modulepreload channel with graphs', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
  });

  const GRAPHS: Readonly<Record<string, readonly string[]>> = {
    'app-counter': ['/assets/element.js', '/_fudic/core/live.js'],
    'app-toggle': ['/assets/element.js', '/_fudic/core/signal.js'],
  };
  const hrefs = (): string[] => links().map((l) => new URL(l.href).pathname);

  it('preloads the chunk and its graph in the same batch, all at a low priority', () => {
    createPreloadWarmChannel({ document, graphs: GRAPHS }).warm(['/h/app-counter.js'], ['app-counter']);
    expect(hrefs()).toEqual(['/h/app-counter.js', '/assets/element.js', '/_fudic/core/live.js']);
    expect(new Set(links().map((l) => l.getAttribute('fetchpriority')))).toEqual(new Set(['low']));
  });

  it('criterion 5: one link per URL, across tags and against what the head preloaded', async () => {
    // The head's own preload of a runtime piece, by another spelling of the same URL.
    const head = document.createElement('link');
    head.rel = 'modulepreload';
    head.href = new URL('/_fudic/core/signal.js', document.baseURI).href;
    document.head.appendChild(head);
    const seen = listen();

    const channel = createPreloadWarmChannel({ document, graphs: GRAPHS });
    channel.warm(['/h/app-counter.js', '/h/app-toggle.js'], ['app-counter', 'app-toggle']);
    expect(hrefs().toSorted()).toEqual(
      [
        '/_fudic/core/live.js',
        '/_fudic/core/signal.js',
        '/assets/element.js',
        '/h/app-counter.js',
        '/h/app-toggle.js',
      ].toSorted(),
    );

    // criterion 6: announced once every file of the tag landed, the head's included.
    land('/h/app-toggle.js');
    await flush();
    expect(seen).toEqual([]);
    land('/assets/element.js');
    await flush();
    expect(seen).toEqual(['app-toggle']);
    land('/h/app-counter.js', '/_fudic/core/live.js');
    await flush();
    expect(seen).toEqual(['app-toggle', 'app-counter']);
  });

  it('criterion 6: a file of the graph that fails keeps the tag unannounced', async () => {
    const seen = listen();
    createPreloadWarmChannel({ document, graphs: GRAPHS }).warm(['/h/app-counter.js'], ['app-counter']);
    land('/h/app-counter.js', '/assets/element.js');
    links()
      .find((l) => l.href.endsWith('/_fudic/core/live.js'))
      ?.dispatchEvent(new Event('error'));
    await flush();
    expect(seen).toEqual([]);
  });

  it('criterion 11: what every tag loads, under "*", joins each tag once, at low priority', async () => {
    const seen = listen();
    const graphs = { ...GRAPHS, '*': ['/_fudic/core/element.js', '/_fudic/dom/template.js'] };
    createPreloadWarmChannel({ document, graphs }).warm(
      ['/h/app-counter.js', '/h/app-toggle.js'],
      ['app-counter', 'app-toggle'],
    );
    // Each URL once, though both tags load the shared files.
    expect(hrefs().toSorted()).toEqual(
      [
        '/_fudic/core/element.js',
        '/_fudic/core/live.js',
        '/_fudic/core/signal.js',
        '/_fudic/dom/template.js',
        '/assets/element.js',
        '/h/app-counter.js',
        '/h/app-toggle.js',
      ].toSorted(),
    );
    expect(new Set(links().map((l) => l.getAttribute('fetchpriority')))).toEqual(new Set(['low']));

    // A tag is warm only once the shared files landed too.
    land('/h/app-toggle.js', '/assets/element.js', '/_fudic/core/signal.js');
    await flush();
    expect(seen).toEqual([]);
    land('/_fudic/core/element.js', '/_fudic/dom/template.js');
    await flush();
    expect(seen).toEqual(['app-toggle']);
  });

  it('a tag with no entry of its own preloads its chunk and the shared files', () => {
    createPreloadWarmChannel({ document, graphs: { '*': ['/_fudic/core/element.js'] } }).warm(
      ['/h/app-solo.js'],
      ['app-solo'],
    );
    expect(hrefs()).toEqual(['/h/app-solo.js', '/_fudic/core/element.js']);
  });

  it('criterion 7: a tag with nothing in the graphs preloads the chunk alone', async () => {
    const seen = listen();
    createPreloadWarmChannel({ document, graphs: {} }).warm(['/h/app-counter.js'], ['app-counter']);
    expect(hrefs()).toEqual(['/h/app-counter.js']);
    land('/h/app-counter.js');
    await flush();
    expect(seen).toEqual(['app-counter']);
  });
});
