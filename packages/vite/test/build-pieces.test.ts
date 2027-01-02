/**
 * SDD-89 §3.5 and §4.1, criteria 9–14 — extracted pieces in a real build of a real workspace: a
 * guide library, a component library that depends on it, and an app that depends on both and
 * extracts some of the guide's files into `src/guide`. What is measured is the HTML that comes
 * out and the files published with it.
 *
 * The libraries are installed as pnpm installs them, as links under the workspace root.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { build, type Logger } from 'vite';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fudic } from '../src/index.js';
import { runtimeAlias } from './helpers/alias.js';

const manifest = (name: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ name, version: '1.0.0', type: 'module', ...extra }, null, 2);

/** The library's component: it adopts the guide's `button`. */
const CARD = `<ui-card>
  <template shadowrootmode="open" shadowrootadoptedstylesheets="button">
    <button>b</button>
  </template>
</ui-card>
`;

/** The app's component: it adopts `button`, `select` and `tag`, a piece only the app has. */
const PANEL = `<link rel="component" href="@acme/ui/ui-card.fud">
<app-panel>
  <template shadowrootmode="open" shadowrootadoptedstylesheets="button select tag">
    <button>p</button><select><option>o</option></select><mark>m</mark><ui-card></ui-card>
  </template>
</app-panel>
`;

const LAYOUT = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    @RenderHead()
  </head>
  <body>@RenderBody()</body>
</html>
`;

const INDEX = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-panel.fud">
<h1>Tienda</h1>
<app-panel></app-panel>
`;

interface OutFile {
  readonly fileName: string;
  readonly source?: string | Uint8Array;
}

interface Built {
  readonly output: OutFile[];
  readonly error?: string;
  readonly warnings: readonly string[];
}

function recorder(warnings: string[]): Logger {
  const noop = (): void => {};
  return {
    info: noop,
    warn: (message: string) => warnings.push(message),
    warnOnce: (message: string) => warnings.push(message),
    // What a failing typecheck prints, and what the build says before it stops with its count.
    error: (message: string) => warnings.push(message),
    clearScreen: noop,
    hasErrorLogged: () => false,
    hasWarned: false,
  };
}

/** The guide every workspace here installs: the shape of `@fudic/guide`, a few files of it. */
const GUIDE: Readonly<Record<string, string>> = {
  'libs/guide/package.json': manifest('@acme/guide', { files: ['*.css', 'icons', 'fudic.json'] }),
  'libs/guide/fudic.json': JSON.stringify({ kind: 'lib', globalStyles: { base: 'base.css' }, guide: { sheet: 'guide.css' } }),
  'libs/guide/guide.css': ['tokens', 'document', 'base', 'h1', 'button', 'select'].map((f) => `@import "./${f}.css";`).join('\n'),
  'libs/guide/tokens.css': ':root { --acme-ink: #111111; }',
  'libs/guide/document.css': 'body { margin: 0; color: var(--acme-ink); }',
  'libs/guide/base.css': '*, *::before, *::after { box-sizing: border-box; }',
  'libs/guide/h1.css': ':where(h1) { font-size: 2rem; }',
  'libs/guide/button.css': ':where(button) { padding: 1px; }',
  'libs/guide/select.css': ':where(select) { background: url(./icons/arrow.svg) no-repeat; }',
  'libs/guide/icons/arrow.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 8"><path d="M0 0"/></svg>',
};

/** What the app extracted (criteria 9–12): tokens, button, select with its icon, base, and guide.css with a new piece. */
const EXTRACTED: Readonly<Record<string, string>> = {
  'apps/tienda/src/guide/tokens.css': ':root { --acme-ink: #222222; }',
  'apps/tienda/src/guide/button.css': ':where(button) { padding: 9px; }',
  'apps/tienda/src/guide/select.css': ':where(select) { background: url(./icons/arrow.svg) no-repeat; }',
  'apps/tienda/src/guide/icons/arrow.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 8"><path d="M9 9"/></svg>',
  'apps/tienda/src/guide/base.css': '*, *::before, *::after { box-sizing: content-box; }',
  'apps/tienda/src/guide/guide.css': ['tokens', 'document', 'base', 'h1', 'button', 'select', 'tag'].map((f) => `@import "./${f}.css";`).join('\n'),
  'apps/tienda/src/guide/tag.css': ':where(mark) { padding: 0 2px; }',
};

async function buildWorkspace(files: Readonly<Record<string, string>>, links: readonly string[] = ['ui', 'guide']): Promise<Built> {
  const ws = mkdtempSync(join(tmpdir(), 'fudic-pieces-'));
  const tree: Record<string, string> = {
    ...GUIDE,
    'libs/ui/package.json': manifest('@acme/ui', {
      dependencies: { '@acme/guide': '*' },
      exports: { './ui-card.fud': './src/ui-card.fud' },
      files: ['src'],
    }),
    'libs/ui/fudic.json': JSON.stringify({ kind: 'lib', prefix: 'ui' }),
    'libs/ui/src/ui-card.fud': CARD,
    'apps/tienda/package.json': manifest('@acme/tienda', { dependencies: { '@acme/ui': '*', '@acme/guide': '*' } }),
    'apps/tienda/fudic.json': JSON.stringify({ kind: 'app', id: 'tienda', prefix: 'app', css: 'link', guide: { pieces: 'src/guide' } }),
    'apps/tienda/src/layouts/_layout.fud': LAYOUT,
    'apps/tienda/src/routes/index.fud': INDEX,
    'apps/tienda/src/components/app-panel.fud': PANEL,
    ...files,
  };
  for (const [path, contents] of Object.entries(tree)) {
    const abs = join(ws, path);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, contents);
  }
  const modules = join(ws, 'node_modules', '@acme');
  mkdirSync(modules, { recursive: true });
  for (const name of links) symlinkSync(join(ws, 'libs', name), join(modules, name), 'junction');

  const warnings: string[] = [];
  try {
    const result = (await build({
      root: join(ws, 'apps', 'tienda'),
      logLevel: 'warn',
      customLogger: recorder(warnings),
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic()],
      build: { write: false, minify: false },
    })) as unknown as { output: OutFile[] };
    return { output: result.output, warnings };
  } catch (error) {
    return { output: [], error: error instanceof Error ? error.message : String(error), warnings };
  }
}

const text = (file: OutFile | undefined): string =>
  file?.source === undefined ? '' : typeof file.source === 'string' ? file.source : Buffer.from(file.source).toString('utf8');
const page = (built: Built, name: string): string => text(built.output.find((o) => o.fileName.endsWith(name)));
/** The published file a `href`/`url()` of the page names. */
const published = (built: Built, url: string): string => text(built.output.find((o) => url.endsWith(o.fileName)));
const linksIn = (html: string): string[] => [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/gu)].map((m) => m[1]!);
/** The `<link>` hrefs inside the shadow root of the first `<tag>` of `html`. */
function adoptedIn(html: string, tag: string): Record<string, string> {
  const from = html.indexOf(`<${tag}>`);
  const root = html.slice(from, html.indexOf('</template>', from));
  return Object.fromEntries(
    [...root.matchAll(/<link rel="stylesheet" href="(\/assets\/([a-z]+)-[\w-]+\.css)">/gu)].map((m) => [m[2]!, m[1]!]),
  );
}

describe('a route of an app that extracted pieces (criteria 9–12)', () => {
  let built: Built;
  beforeAll(async () => {
    built = await buildWorkspace(EXTRACTED);
  }, 300000);

  it('builds, and says nothing of its pieces', () => {
    expect(built.error).toBeUndefined();
    const said = built.warnings.join('\n');
    expect(said).not.toContain('FUD1590');
    expect(said).not.toContain('FUD0741');
    expect(said).not.toContain('FUD0363');
  });

  it('criterion 9: the page receives the extracted tokens and keeps h1 from the guide', () => {
    const guide = published(built, linksIn(page(built, 'index.html'))[0]!);
    expect(guide).toContain('#222222');
    expect(guide).not.toContain('#111111');
    expect(guide).toContain('font-size:2rem');
  });

  it('criterion 9: a component of the app adopts the extracted button', () => {
    expect(published(built, adoptedIn(page(built, 'index.html'), 'app-panel')['button']!)).toContain('padding:9px');
  });

  it('on the page of the app, a component of a library receives the app\'s pieces: one sheet per name (§4.1.6)', () => {
    const html = page(built, 'index.html');
    const card = adoptedIn(html, 'ui-card');
    const panel = adoptedIn(html, 'app-panel');
    expect(card['button']).toBe(panel['button']);
    expect(card['base']).toBe(panel['base']);
    expect(published(built, card['button']!)).toContain('padding:9px');
    expect(published(built, card['base']!)).toContain('box-sizing:content-box');
  });

  it('criterion 10: the arrow of the extracted select is its own folder\'s, published and linked', () => {
    const select = published(built, adoptedIn(page(built, 'index.html'), 'app-panel')['select']!);
    const arrow = /url\("?([^")]*arrow[^")]*\.svg)"?\)/u.exec(select)?.[1];
    expect(arrow).toMatch(/arrow-[\w-]+\.svg$/u);
    expect(published(built, arrow!)).toContain('M9 9');
  });

  it('criterion 11: the extracted base.css reaches the page and every component of the app', () => {
    expect(published(built, linksIn(page(built, 'index.html'))[0]!)).toContain('box-sizing:content-box');
    const base = adoptedIn(page(built, 'index.html'), 'app-panel')['base'];
    expect(base).toBeDefined();
    expect(published(built, base!)).toContain('box-sizing:content-box');
  });

  it('criterion 12: a piece added by the extracted guide.css is adopted like any other', () => {
    const tag = adoptedIn(page(built, 'index.html'), 'app-panel')['tag'];
    expect(tag).toBeDefined();
    expect(published(built, tag!)).toContain('padding:0 2px');
  });
});

describe('what is wrong with the pieces (criteria 13, 14)', () => {
  it('criterion 13: a file that replaces nothing and nothing imports is FUD1590, and the build goes on', async () => {
    const built = await buildWorkspace({ ...EXTRACTED, 'apps/tienda/src/guide/stray.css': 'p { margin: 0; }' });
    expect(built.error).toBeUndefined();
    expect(built.warnings.join('\n')).toMatch(/src\/guide\/stray\.css.*FUD1590|FUD1590.*src\/guide\/stray\.css/u);
  }, 300000);

  it('criterion 13: a pieces folder that is not there is FUD0740', async () => {
    const built = await buildWorkspace({});
    expect(`${built.error ?? ''}\n${built.warnings.join('\n')}`).toContain('FUD0740');
  }, 300000);

  it('criterion 14: two sibling libraries that extract the same file are FUD1592', async () => {
    const lib = (name: string): Record<string, string> => ({
      [`libs/${name}/package.json`]: manifest(`@acme/${name}`, { dependencies: { '@acme/guide': '*' }, files: ['src'] }),
      [`libs/${name}/fudic.json`]: JSON.stringify({ kind: 'lib', prefix: name, guide: { pieces: 'src/guide' } }),
      [`libs/${name}/src/guide/button.css`]: `:where(button) { padding: ${name === 'a' ? 3 : 4}px; }`,
    });
    const built = await buildWorkspace(
      {
        ...lib('a'),
        ...lib('b'),
        'apps/tienda/package.json': manifest('@acme/tienda', { dependencies: { '@acme/ui': '*', '@acme/a': '*', '@acme/b': '*', '@acme/guide': '*' } }),
        'apps/tienda/fudic.json': JSON.stringify({ kind: 'app', id: 'tienda', prefix: 'app', css: 'link' }),
      },
      ['ui', 'guide', 'a', 'b'],
    );
    expect(`${built.error ?? ''}\n${built.warnings.join('\n')}`).toContain('FUD1592');
  }, 300000);
});
