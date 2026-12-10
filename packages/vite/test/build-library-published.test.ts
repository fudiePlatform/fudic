/**
 * SDD-93 §3.1, §4.1 and criteria 1–5, in real `vite build`s of a real workspace: a library is
 * compiled once per version of itself and of the framework, under
 * `/_fudic/<version>-<print>/<short>/`, and every app of the origin that builds it with the same
 * inputs writes the same bytes at the same URLs.
 *
 * The runtime is installed, not aliased (as in `build-runtime-linked.test.ts`): a library's
 * pieces are only external by URL when the publisher is found in `node_modules`, and two
 * versions of the framework are two installed copies.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { build, createServer, type ViteDevServer } from 'vite';
import type { AddressInfo } from 'node:net';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fudic } from '../src/index.js';

const pkgDir = (name: string): string => fileURLToPath(new URL(`../../${name}`, import.meta.url));

/** The library's store: one module, imported by the app and by a component of the library. */
const STORE = `import { signal } from "@fudic/core";
export const count = signal(0);
export function bump(): void { count.set(count() + 1); }
`;

/** Hydrates on a click, and reads the shared store. */
const THEME = `@code {
  import { bump } from "./pipes/store.ts";
  function toggle(): void { bump(); }
}

<ui-theme>
  <template shadowrootmode="open">
    <button @click="@toggle">tema</button>
  </template>
</ui-theme>
`;

/** A second component, that no app page uses: published all the same. */
const BADGE = `@code {
  let on = false;
  function flip(): void { on = !on; }
}

<ui-badge>
  <template shadowrootmode="open">
    <span @click="@flip">badge</span>
  </template>
</ui-badge>
`;

const LAYOUT = '<!DOCTYPE html>\n<html>\n<head><script src="fudic:runtime"></script>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

/** The app's own component, which imports the library's store through the package. */
const COUNTER = `@code {
  import { count, bump } from "@acme/ui/pipes/store";
  function more(): void { bump(); }
}

<app-counter>
  <template shadowrootmode="open">
    <button @click="@more">@(count())</button>
  </template>
</app-counter>
`;

const INDEX = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="@acme/ui/ui-theme.fud">
<link rel="component" href="../components/app-counter.fud">
<head><title>Home</title></head>
<ui-theme></ui-theme>
<app-counter></app-counter>
`;

const json = (value: unknown): string => JSON.stringify(value, null, 2);

interface OutFile {
  readonly type: 'chunk' | 'asset';
  readonly fileName: string;
  readonly code?: string;
  readonly source?: string | Uint8Array;
}

const text = (o: OutFile): string =>
  o.code ?? (typeof o.source === 'string' ? o.source : Buffer.from(o.source ?? new Uint8Array()).toString('utf8'));

/** The `/_fudic/` files of a build that are the library's, by path. */
function libraryFiles(output: readonly OutFile[]): Map<string, string> {
  return new Map(
    output.filter((o) => /^_fudic\/[^/]+\/ui\//u.test(o.fileName)).map((o) => [o.fileName, text(o)] as const),
  );
}

/** The library's folder in a build: `_fudic/<version>-<print>/ui/`. */
function libraryDir(output: readonly OutFile[]): string {
  const dirs = new Set([...libraryFiles(output).keys()].map((name) => /^(_fudic\/[^/]+\/ui\/)/u.exec(name)![1]!));
  expect([...dirs]).toHaveLength(1);
  return [...dirs][0]!;
}

/** The framework packages an app declares: what discovery finds the publishers by. */
const FRAMEWORK = ['core', 'dom', 'ssr', 'transport', 'di', 'forms'];
const FRAMEWORK_DEPS = Object.fromEntries(FRAMEWORK.map((name) => [`@fudic/${name}`, '*']));

/** Install the framework into `modules/@fudic`, the real packages or a copy at another version. */
function installFramework(modules: string, version?: string): void {
  const scope = join(modules, '@fudic');
  mkdirSync(scope, { recursive: true });
  for (const name of FRAMEWORK) {
    if (version === undefined || name !== 'core') {
      symlinkSync(pkgDir(name), join(scope, name), 'junction');
      continue;
    }
    // Another version of `@fudic/core`: its bytes and its manifest, at another version.
    const copy = join(scope, name);
    for (const dir of ['dist', 'runtime']) cpSync(join(pkgDir(name), dir), join(copy, dir), { recursive: true });
    const manifest = JSON.parse(readFileSync(join(pkgDir(name), 'package.json'), 'utf8')) as Record<string, unknown>;
    writeFileSync(join(copy, 'package.json'), json({ ...manifest, version }));
    symlinkSync(join(pkgDir(name), 'node_modules'), join(copy, 'node_modules'), 'junction');
  }
}

interface Workspace {
  readonly root: string;
  readonly app: (name: string) => string;
}

/**
 * A workspace with the library `@acme/ui` and the apps named, each with its own framework when
 * `versions` says so (installed under the app), the shared one otherwise.
 */
function workspace(
  apps: Readonly<Record<string, { readonly core?: string; readonly locales?: readonly string[]; readonly sw?: boolean }>>,
  extra: Readonly<Record<string, string>> = {}): Workspace {
  const ws = mkdtempSync(join(tmpdir(), 'fudic-libpub-'));
  const tree: Record<string, string> = {
    'libs/ui/package.json': json({
      name: '@acme/ui',
      type: 'module',
      dependencies: { '@fudic/core': '*' },
      exports: { './ui-theme.fud': './src/ui-theme.fud', './ui-badge.fud': './src/ui-badge.fud', './pipes/*': './src/pipes/*.ts' },
    }),
    'libs/ui/fudic.json': json({ kind: 'lib', prefix: 'ui' }),
    'libs/ui/src/ui-theme.fud': THEME,
    'libs/ui/src/ui-badge.fud': BADGE,
    'libs/ui/src/pipes/store.ts': STORE,
    'libs/ui/src/pipes/store.test.ts': 'export {};\n',
    ...Object.fromEntries(
      Object.entries(apps).flatMap(([name, options]) => [
        [
          `apps/${name}/package.json`,
          json({ name: `@acme/${name}`, type: 'module', dependencies: { '@acme/ui': '*', ...FRAMEWORK_DEPS } }),
        ],
        [
          `apps/${name}/fudic.json`,
          json({
            kind: 'app',
            id: name,
            prefix: 'app',
            ...(options.locales === undefined ? {} : { locales: options.locales, site: 'https://example.com' }),
          }),
        ],
        // What a workspace app has: the resolution that reads a package's `exports`.
        [
          `apps/${name}/tsconfig.json`,
          json({
            compilerOptions: {
              module: 'esnext',
              moduleResolution: 'bundler',
              target: 'es2022',
              allowImportingTsExtensions: true,
              noEmit: true,
            },
          }),
        ],
        [`apps/${name}/src/layouts/_layout.fud`, LAYOUT],
        [`apps/${name}/src/routes/index.fud`, INDEX],
        [`apps/${name}/src/components/app-counter.fud`, COUNTER],
        ...(options.sw === true ? [[`apps/${name}/sw.json`, json({ shell: [] })] as const] : []),
      ]),
    ),
    ...extra,
  };
  for (const [path, contents] of Object.entries(tree)) {
    const abs = join(ws, path);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, contents);
  }
  const modules = join(ws, 'node_modules');
  mkdirSync(join(modules, '@acme'), { recursive: true });
  symlinkSync(join(ws, 'libs', 'ui'), join(modules, '@acme', 'ui'), 'junction');
  installFramework(modules);
  for (const [name, options] of Object.entries(apps)) {
    if (options.core !== undefined) installFramework(join(ws, 'apps', name, 'node_modules'), options.core);
  }
  return { root: ws, app: (name) => join(ws, 'apps', name) };
}

async function buildApp(root: string): Promise<OutFile[]> {
  const said: string[] = [];
  const noop = (): void => {};
  try {
    const result = (await build({
      root,
      logLevel: 'warn',
      customLogger: {
        info: noop,
        warn: (m: string) => said.push(m),
        warnOnce: (m: string) => said.push(m),
        error: (m: string) => said.push(m),
        clearScreen: noop,
        hasErrorLogged: () => false,
        hasWarned: false,
      },
      plugins: [fudic()],
      build: { write: false, minify: false },
    })) as unknown as { output: OutFile[] };
    return result.output;
  } catch (error) {
    // What the build said before it stopped is what explains it.
    throw new Error(`${String(error)}\n${said.join('\n')}`, { cause: error });
  }
}

describe('one library, two apps on one framework (criteria 1, 2, 4)', () => {
  let ws: Workspace;
  let site: OutFile[];
  let docs: OutFile[];

  beforeAll(async () => {
    ws = workspace({ site: {}, docs: {} });
    site = await buildApp(ws.app('site'));
    docs = await buildApp(ws.app('docs'));
  }, 600000);

  it('criterion 1: no app compiles the library into its own assets', () => {
    for (const output of [site, docs]) {
      expect(output.some((o) => /^assets\/h\/ui-/u.test(o.fileName))).toBe(false);
      expect(output.some((o) => /^sw\/c\/ui-/u.test(o.fileName))).toBe(false);
    }
  });

  it('criterion 1: both apps publish the same folder, byte for byte', () => {
    const dir = libraryDir(site);
    expect(dir).toMatch(/^_fudic\/0\.0\.0-[0-9a-f]{8}\/ui\/$/u);
    expect(libraryDir(docs)).toBe(dir);
    expect(libraryFiles(docs)).toEqual(libraryFiles(site));
    // And every `/_fudic/` file of one is the other's: the framework too.
    const all = (output: readonly OutFile[]): Map<string, string> =>
      new Map(output.filter((o) => o.fileName.startsWith('_fudic/') && !o.fileName.includes('/marker/')).map((o) => [o.fileName, text(o)] as const));
    expect(all(docs)).toEqual(all(site));
  });

  it('§3.1: every component is published, the ones no page uses included, and its browser modules', () => {
    const names = [...libraryFiles(site).keys()].map((n) => n.replace(libraryDir(site), ''));
    expect(names).toEqual(expect.arrayContaining(['h/ui-theme.js', 'h/ui-badge.js', 'r/ui-theme.js', 'r/ui-badge.js', 'm/pipes/store.js']));
    // What an `exports` pattern reaches that no browser loads stays out.
    expect(names.some((n) => n.includes('store.test'))).toBe(false);
  });

  it('§4.1: the framework stays external, by URL, in the library', () => {
    const theme = libraryFiles(site).get(`${libraryDir(site)}h/ui-theme.js`)!;
    expect(theme).toMatch(/from\s*["']\/_fudic\/[^"']+\/core\/[a-z-]+\.js["']/u);
    expect(theme).not.toContain('class FudicElement');
  });

  it('criterion 4: the store exists once in the browser — the app imports the published module by URL', () => {
    const dir = `/${libraryDir(site)}`;
    const store = `${dir}m/pipes/store.js`;
    const appChunks = site.filter((o) => o.type === 'chunk' && o.fileName.startsWith('assets/'));
    const counter = appChunks.find((o) => o.fileName.includes('app-counter'))!;
    expect(counter.code).toContain(store);
    // No copy of the store's code in the app.
    for (const chunk of appChunks) expect(chunk.code).not.toContain('function bump');
    // The store's code is in ONE file of the library, and both the published module the app
    // imports and the library's component reach that same file.
    const files = libraryFiles(site);
    const holders = [...files].filter(([, code]) => code.includes('function bump')).map(([name]) => `/${name}`);
    expect(holders).toHaveLength(1);
    const closure = (url: string, seen = new Set<string>()): Set<string> => {
      seen.add(url);
      const code = files.get(url.slice(1)) ?? '';
      for (const [, spec] of code.matchAll(/(?:from|import)\s*["']([^"']+)["']/gu)) {
        const next = new URL(spec!, `https://x${url}`).pathname;
        if (!seen.has(next)) closure(next, seen);
      }
      return seen;
    };
    expect(closure(store).has(holders[0]!)).toBe(true);
    expect(closure(`${dir}h/ui-theme.js`).has(holders[0]!)).toBe(true);
  });

  it('§3.2: the coordinator names the library by its prefix, and the manifest carries the table', () => {
    const dir = `/${libraryDir(site)}`;
    const html = text(site.find((o) => o.fileName === 'index.html')!);
    const main = /<script type="module"(?: nonce="[^"]*")? src="(\/fudic-main-[^"]+)"/u.exec(html)![1]!;
    const coordinator = text(site.find((o) => `/${o.fileName}` === main)!);
    // The table rides into the resolver; the bundler may inline the constant.
    expect(coordinator.replace(/\s/gu, '')).toMatch(new RegExp(`createUrlResolver\\("/","[0-9a-f]+",\\{"ui":"${dir}"\\}\\)`, 'u'));
    const manifest = JSON.parse(text(site.find((o) => o.fileName === 'fudic-routes.json')!)) as {
      libs?: Record<string, string>;
    };
    expect(manifest.libs).toEqual({ ui: dir });
  });

  it('criterion 2: rebuilding with no change to the library leaves its folder the same, byte for byte', async () => {
    const again = await buildApp(ws.app('site'));
    expect(libraryFiles(again)).toEqual(libraryFiles(site));
  }, 300000);

  it('criterion 2: a byte of a component changes the library print and not the framework', async () => {
    const changed = workspace({ site: {} }, { 'libs/ui/src/ui-badge.fud': BADGE.replace('badge</span>', 'badge!</span>') });
    const output = await buildApp(changed.app('site'));
    expect(libraryDir(output)).not.toBe(libraryDir(site));
    const framework = (o: readonly OutFile[]): string[] =>
      o.filter((f) => f.fileName.startsWith('_fudic/') && !/^_fudic\/[^/]+\/ui\//u.test(f.fileName)).map((f) => f.fileName).toSorted();
    expect(framework(output)).toEqual(framework(site));
  }, 300000);
});

describe('an app with a Service Worker (§4.2)', () => {
  let output: OutFile[];
  let dir: string;

  beforeAll(async () => {
    output = await buildApp(workspace({ shop: { sw: true } }).app('shop'));
    dir = `/${libraryDir(output)}`;
  }, 300000);

  it('the route’s render requires the library’s component by its published URL, and the worker links it', () => {
    expect(output.some((o) => /^sw\/c\/ui-/u.test(o.fileName))).toBe(false);
    const manifest = JSON.parse(text(output.find((o) => o.fileName === 'fudic-routes.json')!)) as {
      libs?: Record<string, string>;
      routes: { pattern: string; deps?: string[] }[];
    };
    expect(manifest.libs).toEqual({ ui: dir });
    const deps = manifest.routes.find((r) => r.pattern === '/')!.deps!;
    // Named whole, by URL: the worker's `depUrl` takes it as it is.
    expect(deps).toContain(`${dir}r/ui-theme.js`);
    const route = output.find((o) => /^sw\/c\/index-[^/]+\.js$/u.test(o.fileName))!;
    expect(text(route)).toContain(`${dir}r/ui-theme.js`);
    // The library's render is not compiled into the app's.
    expect(text(route)).not.toContain('ui-theme>');
  });

  it('the library is not precached in the app’s shell: it lives in the origin’s runtime cache', () => {
    // The worker is the chunk that names its shell cache.
    const sw = output.filter((o) => o.fileName.endsWith('.js') && text(o).includes('shell-'));
    expect(sw.length, output.map((o) => o.fileName).filter((n) => !n.startsWith('_fudic/')).join(', ')).toBeGreaterThan(0);
    for (const chunk of sw) expect(text(chunk)).not.toContain(`${dir}h/`);
    for (const chunk of sw) expect(text(chunk)).not.toContain(`${dir}r/`);
  });
});

describe('dev (criterion 6)', () => {
  let server: ViteDevServer;
  let origin: string;
  let ws: Workspace;

  beforeAll(async () => {
    ws = workspace({ site: {} });
    server = await createServer({
      root: ws.app('site'),
      logLevel: 'silent',
      plugins: [fudic({ liveCheck: false })],
      server: { port: 0 },
    });
    await server.listen();
    origin = `http://localhost:${(server.httpServer!.address() as AddressInfo).port}`;
  }, 120000);

  afterAll(async () => {
    await server.close();
  });

  it('publishes nothing: the library is served from its source, and a change to it is served next', async () => {
    const page = await (await fetch(`${origin}/`, { headers: { accept: 'text/html' } })).text();
    expect(page).toContain('<ui-theme');
    expect(page).not.toMatch(/\/_fudic\/0\.0\.0-[0-9a-f]{8}\/ui\//u);
    // The component's client half, compiled from the library's own file.
    const main = /<script type="module"[^>]* src="([^"]+)"/gu;
    const scripts = [...page.matchAll(main)].map((m) => m[1]!);
    const coordinator = await (await fetch(`${origin}${scripts.at(-1)!}`)).text();
    expect(coordinator).not.toContain('$libs');

    writeFileSync(join(ws.root, 'libs/ui/src/ui-theme.fud'), THEME.replace('>tema<', '>tema nuevo<'));
    // The watcher hears it, and the next render reads the new source.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const again = await (await fetch(`${origin}/`, { headers: { accept: 'text/html' } })).text();
    expect(again).toContain('tema nuevo');
  });
});

describe('two versions of the framework (criterion 3)', () => {
  it('two folders of the library, and each app imports its own', async () => {
    const ws = workspace({ one: {}, two: { core: '0.0.2' } });
    const one = await buildApp(ws.app('one'));
    const two = await buildApp(ws.app('two'));
    const dirOne = libraryDir(one);
    const dirTwo = libraryDir(two);
    expect(dirTwo).not.toBe(dirOne);
    // Each library imports its own app's framework, and each coordinator names its own library.
    /** The framework folder the library's files import `core` from: one per build. */
    const coreOf = (output: readonly OutFile[], dir: string): string => {
      // The browser half: the render half is the worker's and links its own way.
      const code = [...libraryFiles(output)]
        .filter(([name]) => name.startsWith(dir) && !name.startsWith(`${dir}r/`))
        .map(([, c]) => c)
        .join('\n');
      const found = new Set([...code.matchAll(/\/_fudic\/([^/]+)\/core\//gu)].map((m) => m[1]!));
      const summary = [...libraryFiles(output)].map(([name, c]) => `${name}: ${[...new Set([...c.matchAll(/\/_fudic\/([^/]+)\/(\w+)\//gu)].map((m) => `${m[1]!}/${m[2]!}`))].join(',')}`);
      expect([...found], summary.join('\n')).toHaveLength(1);
      return [...found][0]!;
    };
    const coreOne = coreOf(one, dirOne);
    const coreTwo = coreOf(two, dirTwo);
    expect(coreOne).not.toBe(coreTwo);
    expect(coreTwo).toMatch(/^0\.0\.2-/u);
    const libsOf = (output: readonly OutFile[]): unknown =>
      (JSON.parse(text(output.find((o) => o.fileName === 'fudic-routes.json')!)) as { libs: unknown }).libs;
    expect(libsOf(one)).toEqual({ ui: `/${dirOne}` });
    expect(libsOf(two)).toEqual({ ui: `/${dirTwo}` });
  }, 600000);
});

describe('languages (criterion 5)', () => {
  it('one chunk per language under h/<locale>/, and the page asks for its own', async () => {
    const ws = workspace({ intl: { locales: ['es', 'en'] } });
    const output = await buildApp(ws.app('intl'));
    const dir = libraryDir(output);
    const names = [...libraryFiles(output).keys()].map((n) => n.replace(dir, ''));
    expect(names).toEqual(expect.arrayContaining(['h/es/ui-theme.js', 'h/en/ui-theme.js', 'r/es/ui-theme.js', 'r/en/ui-theme.js']));
    // The runtime resolves `en/ui-theme` through the prefix table into the library's folder.
    const { createUrlResolver } = await import('@fudic/transport');
    const urls = createUrlResolver('/', 'x', { ui: `/${dir}` });
    expect(urls.hydrateUrl('en/ui-theme')).toBe(`/${dir}h/en/ui-theme.js`);
  }, 300000);
});
