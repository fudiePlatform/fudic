/**
 * The icons of the guide in a real app: which ones each page carries, where they go, whose file
 * wins, and the dev server doing the same and following the folder.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build, createServer, type Logger, type ViteDevServer } from 'vite';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fudic } from '../src/index.js';
import { runtimeAlias } from './helpers/alias.js';

const svg = (d: string): string =>
  `<!-- ${d} --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`;

const LAYOUT = (css: string): string => `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    ${css}
    @RenderHead()
  </head>
  <body>@RenderBody()</body>
</html>
`;

const ICON = `@code {
  const { name } = props<{ name: Icon }>();
}
<app-icon>
  <template shadowrootmode="open"><span style:mask-image=@("var(--guide-icon-" + name + ")")></span></template>
</app-icon>
`;

const PANEL = `<link rel="component" href="./app-icon.fud">
@code {
  const { open } = props<{ open?: boolean }>();
}
<head><style>button { mask: var(--guide-icon-close); }</style></head>
<app-panel>
  <template shadowrootmode="open">
    <button>x</button>
    @if (open === true) { <app-icon .name="i7"></app-icon> }
  </template>
</app-panel>
`;

const USES = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-panel.fud">
<link rel="component" href="../components/app-icon.fud">
<app-panel></app-panel><app-icon .name="logo"></app-icon><app-icon .name="logo"></app-icon>
`;

const NONE = '<link rel="layout" href="../layouts/_layout.fud">\n<p>nada</p>\n';

const FILES: Readonly<Record<string, string>> = {
  'libs/guide/package.json': JSON.stringify({ name: '@acme/guide', version: '1.0.0' }),
  'libs/guide/fudic.json': JSON.stringify({ kind: 'lib', guide: { sheet: 'guide.css' } }),
  'libs/guide/guide.css': '@import "./p.css";\n@import "./select.css";',
  'libs/guide/p.css': ':where(p) { margin: 0; }',
  'libs/guide/select.css': ':where(select) { mask: var(--guide-icon-arrow); }',
  'libs/guide/icons/arrow.svg': svg('Marrow'),
  'libs/guide/icons/close.svg': svg('Mguide'),
  'package.json': JSON.stringify({ name: 'icons', version: '1.0.0', type: 'module', dependencies: { '@acme/guide': '*' } }),
  'fudic.json': JSON.stringify({ kind: 'app', id: 'icons', prefix: 'app', guide: { pieces: 'src/guide' } }),
  'sw.json': JSON.stringify({ shell: [] }),
  'src/guide/icons/close.svg': svg('Mown'),
  'src/guide/icons/logo.svg': svg('Mlogo'),
  ...Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`src/guide/icons/i${i}.svg`, svg(`M${i}`)])),
  'src/layouts/_layout.fud': LAYOUT('<link rel="stylesheet" href="fudic:css?inline">'),
  'src/components/app-icon.fud': ICON,
  'src/components/app-panel.fud': PANEL,
  'src/routes/index.fud': USES,
  'src/routes/none.fud': NONE,
};

function project(files: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'fudic-icons-'));
  for (const [path, contents] of Object.entries({ ...FILES, ...files })) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  mkdirSync(join(root, 'node_modules', '@acme'), { recursive: true });
  symlinkSync(join(root, 'libs', 'guide'), join(root, 'node_modules', '@acme', 'guide'), 'junction');
  return root;
}

interface OutFile {
  readonly fileName: string;
  readonly source?: string | Uint8Array;
}
interface Built {
  readonly root: string;
  readonly said: string;
  file(end: string): string;
}

async function buildApp(files: Readonly<Record<string, string>> = {}, write = false): Promise<Built> {
  const root = project(files);
  const said: string[] = [];
  const say = (message: string): void => void said.push(message);
  const noop = (): void => {};
  const customLogger: Logger = { info: noop, warn: say, warnOnce: say, error: say, clearScreen: noop, hasErrorLogged: () => false, hasWarned: false };
  let output: OutFile[] = [];
  try {
    ({ output } = (await build({
      root,
      logLevel: 'warn',
      customLogger,
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic()],
      build: { write, minify: false },
    })) as unknown as { output: OutFile[] });
  } catch (error) {
    say(String(error));
  }
  return {
    root,
    said: said.join('\n'),
    file: (end) => {
      const found = output.find((o) => o.fileName.endsWith(end));
      return found?.source === undefined ? '' : Buffer.from(found.source as Uint8Array).toString('utf8');
    },
  };
}

/** The icons a CSS declares, in its order. */
const declared = (css: string): string[] => [...css.matchAll(/--guide-icon-([\w-]+):url/gu)].map((m) => m[1]!);

describe('the icons of each page', () => {
  let built: Built;
  beforeAll(async () => {
    built = await buildApp({}, true);
  }, 120_000);

  it('are the ones it uses out of 202, each once, the one of a closed @if too', () => {
    expect(built.said).not.toContain('FUD16');
    expect(declared(built.file('index.html'))).toEqual(['close', 'i7', 'logo']);
  });

  it('are drawn by the component that is given their name', () => {
    expect(built.file('index.html')).toMatch(/style="mask-image: ?var\(--guide-icon-logo\);?"/u);
  });

  it('are none in a page that uses none', () => {
    expect(built.file('none.html') + built.file('none/index.html')).toContain('nada');
    expect(built.file('none.html') + built.file('none/index.html')).not.toContain('--guide-icon-');
  });

  it('are the project’s file where it has one, without its comments', () => {
    expect(built.file('index.html')).toContain('Mown');
    expect(built.file('index.html')).not.toContain('Mguide');
    expect(built.file('index.html')).not.toContain('%3C!--');
  });

  it('are among what the output needs of the policy', () => {
    const needs = JSON.parse(readFileSync(join(built.root, '.fudic', 'csp-needs.json'), 'utf8')) as Record<string, unknown[]>;
    expect(needs['page.headers']).toContainEqual({ loads: 'data-image', piece: 'the icons of the guide' });
  });
});

describe('where they go', () => {
  it('in the sheet of the page with fudic:css, and with the guide in a layout with no marker', async () => {
    const [file, bare] = await Promise.all([
      buildApp({ 'src/layouts/_layout.fud': LAYOUT('<link rel="stylesheet" href="fudic:css">') }),
      buildApp({ 'src/layouts/_layout.fud': LAYOUT('') }),
    ]);
    for (const one of [file, bare]) {
      const html = one.file('index.html');
      expect(declared(html)).toEqual([]);
      const href = /<link rel="stylesheet" href="([^"]+)"/u.exec(html)![1]!;
      expect(declared(one.file(href.slice(1)))).toEqual(['close', 'i7', 'logo']);
    }
  }, 180_000);
});

/** A component that draws the icon it is given as `fud-icon` does. */
const DRAWN = `@code {
  const { name } = props<{ name: Icon }>();
}
<app-icon>
  <template shadowrootmode="open"><svg style:mask=@("var(--guide-icon-" + name + "--mask, none)")><use href=@("fudic:icons#" + name)></use></svg></template>
</app-icon>
`;
const SPRITE = '<link rel="preload" as="image" type="image/svg+xml" href="fudic:icons">';

describe('in a sprite the page downloads', () => {
  it('the page or its layout asks for it, the page wins, and two with the same icons share the file', async () => {
    const page = (head: string): string => USES.replace('<app-panel>', `<head>${head}</head>\n<app-panel>`);
    const built = await buildApp({
      'src/layouts/_layout.fud': LAYOUT(`<link rel="stylesheet" href="fudic:css?inline">${SPRITE}`),
      'src/components/app-icon.fud': DRAWN,
      'src/routes/index.fud': USES,
      'src/routes/own.fud': page(SPRITE),
      'src/routes/inside.fud': page(SPRITE.replace('fudic:icons', 'fudic:icons?inline')),
    });
    expect(built.said).not.toContain('FUD16');
    const at = (name: string): string => built.file(`${name}.html`) || built.file(`${name}/index.html`);
    const url = /<link data-fud-icons [^>]*href="([^"]+)"/u.exec(at('index'))![1]!;
    for (const html of [at('index'), at('own')]) {
      expect(html.split('data-fud-icons')).toHaveLength(2);
      expect(html).toContain(`<link data-fud-icons rel="preload" as="image" type="image/svg+xml" href="${url}">`);
      expect(html.match(new RegExp(`<use href="${url}#logo">`, 'gu'))).toHaveLength(2);
      // Only the one a CSS reads is in the page.
      expect(declared(html)).toEqual(['close']);
    }
    expect([...built.file(url.slice(1)).matchAll(/<symbol id="([^"]+)"/gu)].map((m) => m[1])).toEqual(['i7', 'logo']);
    expect(at('inside')).not.toContain('data-fud-icons');
    expect(declared(at('inside'))).toEqual(['close', 'i7', 'logo']);
    expect(at('none')).not.toContain('data-fud-icons');
  }, 120_000);

  it('is what one that mixes its colours with the text needs', async () => {
    const mixed = { 'src/guide/icons/logo.svg': '<svg viewBox="0 0 24 24"><path fill="red" d="M1 1"/><path fill="currentColor" d="M2 2"/></svg>' };
    const [inside, sprite] = await Promise.all([
      buildApp(mixed),
      buildApp({ ...mixed, 'src/layouts/_layout.fud': LAYOUT(SPRITE) }),
    ]);
    expect(inside.said).toContain('FUD1644');
    expect(sprite.said).not.toContain('FUD1644');
  }, 120_000);
});

describe('what is wrong stops the build', () => {
  it('a file that is no icon, a CSS that reads none, a value nobody can read', async () => {
    const [bad, unknown, unread] = await Promise.all([
      buildApp({ 'src/guide/icons/bad.svg': '<svg/>' }),
      buildApp({
        'src/layouts/_layout.fud': LAYOUT('<link rel="stylesheet" href="./layout.css">'),
        'src/layouts/layout.css': '@import "./more.css";\np { margin: 0; }',
        'src/layouts/more.css': 'p { mask: var(--guide-icon-nope); }',
      }),
      buildApp({ 'src/routes/index.fud': `${USES}<app-icon .name=@pick()></app-icon>\n@code { const pick = () => "logo" as Icon; }\n` }),
    ]);
    expect(bad.said).toContain('FUD1641');
    expect(bad.said).toContain('src/guide/icons/bad.svg');
    expect(unknown.said).toContain('FUD1642');
    expect(unknown.said).toContain('more.css:1:');
    expect(unread.said).toContain('FUD1640');
  }, 180_000);
});

describe('fudic dev', () => {
  let server: ViteDevServer;
  let root: string;
  beforeAll(async () => {
    root = project();
    server = await createServer({
      root,
      logLevel: 'silent',
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic({ liveCheck: false })],
      server: { port: 0 },
    });
    await server.listen();
  }, 120_000);
  afterAll(() => server.close());

  const page = async (): Promise<string> => {
    const { port } = server.httpServer!.address() as AddressInfo;
    return (await fetch(`http://localhost:${port}/`, { headers: { accept: 'text/html' } })).text();
  };

  it('writes the same icons, and follows a file that changes', async () => {
    expect(declared(await page())).toEqual(['close', 'i7', 'logo']);
    writeFileSync(join(root, 'src/guide/icons/logo.svg'), svg('Mnew'));
    await expect.poll(page, { timeout: 15_000, interval: 100 }).toContain('Mnew');
  }, 60_000);
});
