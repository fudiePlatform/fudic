/**
 * SDD-45 §4.2 and criterion 10, in a real `vite build`: the application LINKS the published
 * runtime instead of compiling it.
 *
 * Every other build test aliases the runtime packages to their `dist` and gives the temp
 * project no `node_modules`, so discovery finds no publisher and the whole of SDD-45 is
 * skipped — which is exactly why this one exists. Here the packages are installed the way a
 * consumer has them, so the pieces are discovered, the shim splits each import across the
 * URLs that answer it, and the copy lands under `_fudic/`.
 *
 * What it holds: not one file of the framework in `assets/`, the URLs carry no `base`, and a
 * piece nothing reaches is not copied. Those are the three halves of the same claim — a
 * `dist` that is deployable on its own and shareable with the next application.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { build } from 'vite';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fudic } from '../src/index.js';

/** The real package directory, which is what `node_modules/<name>` will point at. */
const pkgDir = (name: string): string =>
  fileURLToPath(new URL(`../../${name}`, import.meta.url));

/** A component that hydrates: client code and a hookup, so it claims an id. */
const COUNTER = `@code {
  let n = 0;
  function mas(): void { n += 1; }
}

<app-counter>
  <template shadowrootmode="open">
    <button @click="@mas">+1</button>
  </template>
</app-counter>
`;

/** Hydrated at LOAD: an `effect` does not wait for a gesture (BUG-53 §4.3). */
const TICKER = `@code {
  import { signal, effect } from "@fudic/core";
  const n = signal(0);
  effect(() => {
    const id = setInterval(() => n.set(n() + 1), 1000);
    return () => clearInterval(id);
  });
}

<app-ticker>
  <template shadowrootmode="open">
    <p>@(n())</p>
  </template>
</app-ticker>
`;

/** The layout every page links (SDD-88), with the runtime tag the pages used to write in their head. */
const BARE_LAYOUT = '<!DOCTYPE html>\n<html>\n<head><script src="fudic:runtime"></script>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

const LIVE = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-ticker.fud">
<head><title>Live</title></head>
<app-ticker></app-ticker>
`;

const PAGE = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-counter.fud">
<head><title>Home</title></head>
<app-counter></app-counter>
`;

/** Raised at load, and it mounts a hydratable child in its own shadow (SDD-93 criterion 12). */
const CLOCK = `<link rel="component" href="./app-counter.fud">
@code {
  import { signal, effect } from "@fudic/core";
  const t = signal(0);
  effect(() => {
    const id = setInterval(() => t.set(t() + 1), 1000);
    return () => clearInterval(id);
  });
}

<app-clock>
  <template shadowrootmode="open">
    <p>@(t())</p>
    <app-counter></app-counter>
  </template>
</app-clock>
`;

const CLOCK_PAGE = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-clock.fud">
<head><title>Clock</title></head>
<app-clock></app-clock>
`;

/** One component raised at load and one the viewport warms, in a page with no worker. */
const MIXED = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-ticker.fud">
<link rel="component" href="../components/app-counter.fud">
<head><title>Mixed</title></head>
<app-ticker></app-ticker><app-counter></app-counter>
`;

/** No code at all: a component the page can name and that has nothing to hydrate. */
const STATIC = `<app-static>
  <template shadowrootmode="open">
    <p>still</p>
  </template>
</app-static>
`;

/** The coordinator travels in the document, so its source is a string inside a chunk. */
const INLINE = `<link rel="layout" href="../layouts/_inline.fud">
<link rel="component" href="../components/app-counter.fud">
<link rel="component" href="../components/app-static.fud">
<head><title>Inline</title></head>
<app-counter></app-counter><app-static></app-static>
`;

interface OutFile {
  readonly type: 'chunk' | 'asset';
  readonly fileName: string;
  readonly code?: string;
  readonly source?: string;
}

let output: OutFile[];

/** The project of these tests on disk, with `extra` files at its root, ready to build. */
function project(extra: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'fudic-linked-'));
  for (const [name, text] of Object.entries(extra)) writeFileSync(join(root, name), text);
  mkdirSync(join(root, 'src', 'components'), { recursive: true });
  mkdirSync(join(root, 'src', 'routes'), { recursive: true });
  writeFileSync(join(root, 'src', 'components', 'app-counter.fud'), COUNTER);
  mkdirSync(join(root, 'src', 'layouts'), { recursive: true });
  writeFileSync(join(root, 'src', 'layouts', '_layout.fud'), BARE_LAYOUT);
  writeFileSync(join(root, 'src', 'layouts', '_inline.fud'), BARE_LAYOUT.replace('fudic:runtime', 'fudic:runtime?inline'));
  writeFileSync(join(root, 'src', 'routes', 'index.fud'), PAGE);
  writeFileSync(join(root, 'src', 'components', 'app-ticker.fud'), TICKER);
  writeFileSync(join(root, 'src', 'routes', 'live.fud'), LIVE);
  writeFileSync(join(root, 'src', 'components', 'app-static.fud'), STATIC);
  writeFileSync(join(root, 'src', 'routes', 'inline.fud'), INLINE);
  writeFileSync(join(root, 'src', 'components', 'app-clock.fud'), CLOCK);
  writeFileSync(join(root, 'src', 'routes', 'clock.fud'), CLOCK_PAGE);
  writeFileSync(join(root, 'src', 'routes', 'mixed.fud'), MIXED);

  // Installed, not aliased: discovery walks `node_modules` from the project root, and a
  // publisher is found by its `package.json` — which is the whole of §3.3.
  const scope = join(root, 'node_modules', '@fudic');
  mkdirSync(scope, { recursive: true });
  const installed = ['core', 'dom', 'ssr', 'transport', 'di', 'forms'];
  for (const name of installed) {
    symlinkSync(pkgDir(name), join(scope, name), 'junction');
  }
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'linked-app',
      type: 'module',
      dependencies: Object.fromEntries(installed.map((n) => [`@fudic/${n}`, '*'])),
    }),
  );
  return root;
}

beforeAll(async () => {
  const root = project();

  const result = (await build({
    root,
    logLevel: 'silent',
    plugins: [fudic()],
    build: { write: false, minify: false },
  })) as unknown as { output: OutFile[] };
  output = result.output;
}, 240000);

const pieces = (): OutFile[] => output.filter((o) => o.fileName.startsWith('_fudic/'));

describe('a build that links the published runtime', () => {
  it('copies the pieces it reached under `_fudic/<version>-<fingerprint>/<pkg>/`', () => {
    // The path mirrors the URL exactly, which is what makes a `dist` deployable on its own.
    // The fingerprint of the package's bytes rides with the version (BUG-47 §3).
    const js = pieces().filter((o) => o.fileName.endsWith('.js'));
    expect(js.length).toBeGreaterThan(0);
    for (const file of js) {
      expect(file.fileName).toMatch(/^_fudic\/\d+\.\d+\.\d+-[0-9a-f]{8}\/[a-z-]+\/[a-z-]+\.js$/u);
    }
  });

  it('the pieces’ source maps as the app’s build.sourcemap says: by Vite’s default, none, and none named', () => {
    // Whether the framework's code goes out with its maps is the app's choice, as for the rest
    // of its build (`piecesToCopy` has each mode).
    const js = pieces().filter((o) => o.fileName.endsWith('.js'));
    expect(js.length).toBeGreaterThan(0);
    expect(pieces().filter((o) => o.fileName.endsWith('.map'))).toEqual([]);
    for (const file of js) expect(String(file.code ?? file.source)).not.toContain('sourceMappingURL');
  });

  it('leaves not one file of the framework in `assets/`', () => {
    // The claim of §4.2, and the only way to see it is on the output: an `assets/` chunk
    // holding `signal` or the hydration capturer is a framework the application compiled.
    const assets = output.filter(
      (o) => o.fileName.startsWith('assets/') && o.fileName.endsWith('.js'),
    );
    for (const chunk of assets) {
      expect(chunk.code).not.toContain('class FudicElement');
      expect(chunk.code).not.toContain('function hydrate');
    }
  });

  it('names the pieces by origin-absolute URL, with no application `base`', () => {
    // A `base` on these URLs is what stops two applications of one origin sharing them
    // (§3.1), and the build most likely to be wrong is the one hardest to test.
    const importers = output.filter((o) => o.type === 'chunk' && o.code !== undefined);
    const urls = importers.flatMap((o) => [...(o.code ?? '').matchAll(/["'`](\/_fudic\/[^"'`]+)/gu)]);
    expect(urls.length).toBeGreaterThan(0);
    for (const [, url] of urls) {
      expect(url).toMatch(/^\/_fudic\//u);
    }
  });

  it('copies every URL a piece names, so the second hop is not a 404', () => {
    // A piece names other pieces by URL (§4.3), and the application never mentions those.
    // Copying only what the application names leaves a `dist` that 404s one hop down.
    const copied = new Set(pieces().map((o) => `/${o.fileName}`));
    for (const file of pieces().filter((o) => o.fileName.endsWith('.js'))) {
      for (const [, url] of (file.code ?? file.source ?? '').matchAll(
        /["'`](\/_fudic\/[^"'`]+\.js)["'`]/gu,
      )) {
        expect(copied.has(url as string)).toBe(true);
      }
    }
  });

  it('does not copy a piece nothing in this application reaches', () => {
    // What makes the prune measurable (criterion 10): this page has no form and no injected
    // service, so the form pieces are not in the output — counted on the `dist`, never
    // deduced from the source.
    const names = pieces().map((o) => o.fileName);
    expect(names.some((n) => n.includes('/forms/'))).toBe(false);
  });

  it('writes the coordinator at the root, and the head names it', () => {
    // Fixed by hand with `fileName` and not left to the default naming, which drops it in
    // `assets/` — a head tag pointing at a file nobody wrote. That happened.
    const coordinator = output.find((o) => /^fudic-main-[^/]+\.js$/u.test(o.fileName));
    expect(coordinator).toBeDefined();
    // And it imports its pieces as URLs rather than carrying them.
    expect(coordinator?.code).toMatch(/from\s*["'`]\/_fudic\//u);
  });

  it('preloads the pieces of the LOAD and not the deferred ones', () => {
    // §4.5: what earns a `<link rel="modulepreload">` is what the coordinator imports
    // statically, because the browser cannot discover those until it has parsed it. The DOM
    // adapter and the signal are asked for dynamically on purpose (§4.4.1), and preloading
    // them would buy back for every page the bytes that phase removed.
    const html = output.find((o) => o.fileName === 'index.html');
    const preloaded = [
      ...String(html?.source ?? '').matchAll(/rel="modulepreload"(?: nonce="[^"]*")? href="([^"]+)"/gu),
    ].map(([, url]) => url);

    expect(preloaded.length).toBeGreaterThan(0);
    expect(preloaded.some((u) => (u ?? '').includes('/core/hydrate.js'))).toBe(true);
    expect(preloaded.some((u) => (u ?? '').includes('/dom/browser.js'))).toBe(false);
    expect(preloaded.some((u) => (u ?? '').includes('/core/signal.js'))).toBe(false);
  });
});

describe('BUG-53 §4.1: the manifest names the runtime under each hydration chunk', () => {
  it('lists the pieces of `app-counter` with their static closure, every one copied', () => {
    const manifest = output.find((o) => o.fileName === 'fudic-routes.json')!;
    const file = JSON.parse(String(manifest.source)) as {
      hydrate: Record<string, string[]>;
      hydrateRuntime: string[];
    };
    // Its own pieces and the ones every hydration loads, named once in `hydrateRuntime`.
    const own = file.hydrate['app-counter']!.filter((d) => d.startsWith('/_fudic/'));
    const listed = [...own, ...file.hydrateRuntime];
    expect(listed.length).toBeGreaterThan(0);
    const byUrl = new Map(pieces().map((o) => [`/${o.fileName}`, o]));
    for (const url of listed) {
      const piece = byUrl.get(url);
      expect(piece, `${url} is copied`).toBeDefined();
      // Closed: what a listed piece imports statically is listed too.
      for (const [, next] of String(piece!.source ?? piece!.code).matchAll(
        /(?:^|[^.$\w])(?:from|import)\s*["'`](\/_fudic\/[^"'`]+\.js)["'`]/gu,
      )) {
        expect(listed, `${url} → ${next!}`).toContain(next);
      }
    }
  });

  it('SDD-93 criterion 13: the runtime pieces once, in `hydrateRuntime`, and no entry repeats one', () => {
    const file = JSON.parse(String(output.find((o) => o.fileName === 'fudic-routes.json')!.source)) as {
      hydrate: Record<string, string[]>;
      hydrateRuntime: string[];
    };
    expect(file.hydrateRuntime.length).toBeGreaterThan(0);
    expect(new Set(file.hydrateRuntime).size).toBe(file.hydrateRuntime.length);
    // The pieces the hydration runtime loads on demand are the ones named once.
    expect(file.hydrateRuntime.some((u) => u.endsWith('/dom/browser.js'))).toBe(true);
    const once = new Set(file.hydrateRuntime);
    for (const [tag, deps] of Object.entries(file.hydrate)) {
      for (const dep of deps) expect(once.has(dep), `${tag} repeats ${dep}`).toBe(false);
    }
  });
});

describe('BUG-53 §4.3: with no worker, the head preloads what the page hydrates at load', () => {
  const html = (name: string): string =>
    String(output.find((o) => o.fileName === name)?.source ?? '');
  /** Every modulepreload of the head, whatever its priority. */
  const preloads = (name: string): string[] =>
    [...html(name).matchAll(/<link rel="modulepreload"(?: fetchpriority="low")?(?: nonce="[^"]*")? href="([^"]+)">/gu)].map((m) => m[1]!);
  const lowPreloads = (name: string): string[] =>
    [...html(name).matchAll(/<link rel="modulepreload" fetchpriority="low"(?: nonce="[^"]*")? href="([^"]+)">/gu)].map((m) => m[1]!);

  it('names the eager chunk and its whole graph, each once, and nothing for a lazy page', () => {
    const file = JSON.parse(String(output.find((o) => o.fileName === 'fudic-routes.json')!.source)) as {
      build: string;
      hydrate: Record<string, string[]>;
      hydrateRuntime: string[];
    };
    const live = preloads('live/index.html');
    expect(live).toContain(`/assets/h/app-ticker-${file.build}.js`);
    // Its runtime too, the one the hydration runtime loads on demand included.
    for (const piece of [...(file.hydrate['app-ticker'] ?? []), ...file.hydrateRuntime].filter((d) => d.startsWith('/_fudic/'))) {
      expect(live).toContain(piece);
    }
    // SDD-93 §4.4: what comes up at load is needed at idle, and waits at low priority.
    expect(lowPreloads('live/index.html')).toContain(`/assets/h/app-ticker-${file.build}.js`);
    expect(live.some((u) => u.endsWith('/dom/browser.js'))).toBe(true);
    expect(new Set(live).size).toBe(live.length);
    // `app-counter` waits for a gesture: its page preloads the coordinator's closure alone.
    expect(preloads('index.html').some((u) => u.includes('/assets/h/'))).toBe(false);
    expect(html('live/index.html')).not.toContain('__fudic_eager_');
  });

  it('the coordinator carries its route’s graph, also inlined in the page, and the manifest goes unasked', () => {
    const file = JSON.parse(String(output.find((o) => o.fileName === 'fudic-routes.json')!.source)) as {
      hydrate: Record<string, string[]>;
      hydrateRuntime: string[];
    };
    const page = html('inline/index.html');
    expect(page).not.toContain('__fudic_graph__');
    expect(page).not.toContain('fudic-routes.json');
    // The graph of `app-counter` is in the page, as the JSON text the coordinator parses: its
    // pieces under "*", once, no entry of its own because it shares no chunk, and nothing the
    // head preloads already (SDD-93 §3.3).
    const graph = /JSON\.parse\((".*?[^\\]")\)/u.exec(page)![1]!;
    const table = JSON.parse(JSON.parse(graph) as string) as Record<string, string[]>;
    expect(Object.keys(table)).toEqual(['*']);
    // Nor the rest of the runtime, which the page asks for itself at the idle.
    const headed = new Set(preloads('inline/index.html'));
    const idle = (u: string): boolean => /\/core\/(?:start|registry)\.js$/u.test(u);
    expect(table['*']!.toSorted()).toEqual(
      [...new Set([...(file.hydrate['app-counter'] ?? []), ...file.hydrateRuntime])]
        .filter((u) => !headed.has(u) && !idle(u))
        .toSorted(),
    );
    for (const chunk of output.filter((o) => o.type === 'chunk')) {
      expect(chunk.code).not.toContain('__fudic_graph__');
    }
  });
});

/** SDD-93 §3.4: the `103`, the head and `main.js` come out of one count. */
describe('SDD-93: what a page loads, named once', () => {
  interface Route {
    readonly pattern: string;
    readonly hints?: number;
  }
  const manifest = (): { build: string; hints?: string[][]; routes: Route[]; hydrateRuntime: string[] } =>
    JSON.parse(String(output.find((o) => o.fileName === 'fudic-routes.json')!.source)) as never;
  const html = (name: string): string => String(output.find((o) => o.fileName === name)?.source ?? '');
  /** What starts the capturer: the head's preloads with no attribute. */
  const preloads = (name: string): string[] =>
    [...html(name).matchAll(/<link rel="modulepreload"(?: nonce="[^"]*")? href="([^"]+)">/gu)].map((m) => m[1]!);
  /** What the page raises at load: the head's preloads at low priority. */
  const lowPreloads = (name: string): string[] =>
    [...html(name).matchAll(/<link rel="modulepreload" fetchpriority="low"(?: nonce="[^"]*")? href="([^"]+)">/gu)].map((m) => m[1]!);
  const mainOf =(name: string): string => /<script type="module"(?: nonce="[^"]*")? src="([^"]+)"/u.exec(html(name))![1]!;
  /** The modules of a route's `Link`, in order, each with `low` when it says so. */
  const hinted = (pattern: string): string[] => {
    // Each list once, at the top; a route names its list by index.
    const file = manifest();
    const at = file.routes.find((r) => r.pattern === pattern)?.hints;
    return (at === undefined ? [] : file.hints![at]!)
      .filter((v) => v.includes('rel=modulepreload'))
      .map((v) => `${/^<([^>]+)>/u.exec(v)![1]!}${v.endsWith('; fetchpriority=low') ? ' low' : ''}`);
  };
  const coordinator = (name: string): string =>
    output.find((o) => `/${o.fileName}` === mainOf(name))!.code!;

  it('criteria 9 and 13: the 103 preloads what the head does, in the same order, low where the head says low', () => {
    for (const [file, pattern] of [
      ['live/index.html', '/live'],
      ['clock/index.html', '/clock'],
      ['mixed/index.html', '/mixed'],
      ['index.html', '/'],
    ] as const) {
      const head = preloads(file);
      const low = lowPreloads(file);
      expect(head.length, file).toBeGreaterThan(0);
      // What starts the capturer is at normal priority; the rest of the runtime waits for the idle.
      expect(head.some((u) => u.includes('/core/hydrate.js')), file).toBe(true);
      expect(low.some((u) => u.includes('/core/start.js')), file).toBe(true);
      expect(hinted(pattern), file).toEqual([...head, ...low.map((u) => `${u} low`)]);
      // `main` heads both lists, as the coordinator it is; `boot` is in neither.
      expect(head[0], file).toBe(mainOf(file));
      expect(hinted(pattern).some((u) => u.includes('fudic-boot-')), file).toBe(false);
      // No URL twice, across both lists.
      expect(new Set([...head, ...low]).size, file).toBe(head.length + low.length);
    }
    // What the page raises at load is among the low ones; a page that raises nothing has none of it.
    expect(lowPreloads('live/index.html').some((u) => u.includes('/assets/h/'))).toBe(true);
    expect(lowPreloads('index.html').some((u) => u.includes('/assets/h/'))).toBe(false);
  });

  it('criterion 10: a page whose every component comes up at load carries no table and no warm', () => {
    const main = coordinator('live/index.html');
    expect(main).not.toContain('$graphs');
    expect(main).not.toContain('warm-preload');
    expect(main).not.toContain('hydrateNameOf');
    expect(main).not.toMatch(/\bwarm:/u);
    // Nor does the head or the 103 preload the warm piece for it.
    expect([...preloads('live/index.html'), ...lowPreloads('live/index.html')].some((u) => u.includes('warm'))).toBe(false);
  });

  it('criterion 12: the child of a component raised at load is in the head and the 103 at low, not in the table', () => {
    const { build } = manifest();
    const low = lowPreloads('clock/index.html');
    expect(low).toContain(`/assets/h/app-clock-${build}.js`);
    expect(low).toContain(`/assets/h/app-counter-${build}.js`);
    expect(hinted('/clock')).toContain(`/assets/h/app-counter-${build}.js low`);
    const main = coordinator('clock/index.html');
    expect(main).not.toContain('$graphs');
    expect(main).not.toContain('app-counter');
  });

  it('criteria 11 and 14: what the viewport warms is in the table, with the pieces once under "*"', () => {
    const { build } = manifest();
    const head = lowPreloads('mixed/index.html');
    // The ticker comes up at load: in the head. The counter waits for the viewport: not there.
    expect(head).toContain(`/assets/h/app-ticker-${build}.js`);
    expect(head).not.toContain(`/assets/h/app-counter-${build}.js`);
    const main = coordinator('mixed/index.html');
    expect(main).toContain('warm-preload');
    const literal = /JSON\.parse\((".*?[^\\]")\)/u.exec(main)![1]!;
    const table = JSON.parse(JSON.parse(literal) as string) as Record<string, string[]>;
    expect(table).not.toHaveProperty('app-ticker');
    // Nothing the head preloads: here the ticker's load already brings every piece the counter
    // needs, so there is no "*" left to name.
    const headed = new Set([...preloads('mixed/index.html'), ...head]);
    const star = new Set(table['*'] ?? []);
    expect(star.size).toBe((table['*'] ?? []).length);
    for (const [tag, files] of Object.entries(table)) {
      for (const url of files) expect(headed.has(url), `${tag} names ${url}, which the head preloads`).toBe(false);
      if (tag !== '*') for (const url of files) expect(star.has(url), `${tag} repeats ${url}`).toBe(false);
    }
    // The channel is still the viewport's, handed the table by tag.
    expect(main).toMatch(/graphs: \$graphs/u);
  });
});

describe('the inline form against page.headers (SDD-84 §3.4, criterion 10)', () => {
  it('a page policy without the nonce stops the build with FUD0803 on the layout that asks for it', async () => {
    const root = project({ 'page.headers': "Content-Security-Policy: script-src 'self'\n" });
    await expect(build({ root, logLevel: 'silent', plugins: [fudic()], build: { write: false, minify: false } })).rejects.toThrow(
      /FUD0803/u,
    );
  }, 240000);
});
