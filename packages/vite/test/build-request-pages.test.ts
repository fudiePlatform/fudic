/**
 * SDD-95 criterion 2: a page painted on each request and the error page come out of the writer as
 * they came out of the tree it replaced. A real `vite build` and `vite preview`; what each serves
 * is compared with what `main` served before the writer, kept in `__golden__/request-pages.json`.
 *
 * What changes on its own from one build to the other is set aside: the nonce of each response,
 * the content hashes in the URLs (the runtime itself changed) and the order of the runtime's
 * preloads, which the same branch moved on purpose.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build, preview, type PreviewServer } from 'vite';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type AddressInfo } from 'node:net';
import { fudic } from '../src/index.js';
import { httpAlias, writeHttpTypecheckConfig } from './helpers/http-project.js';

const GOLDEN = new URL('./__golden__/request-pages.json', import.meta.url);

const FILES: Readonly<Record<string, string>> = {
  'fudic.json': JSON.stringify({ id: 'golden' }),
  'src/layouts/_layout.fud': `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <script type="module" src="fudic:runtime"></script>
  @RenderHead()
</head>
<body>
  <main>@RenderBody()</main>
  <footer class="pie"><p>pie &amp; fin</p></footer>
</body>
</html>
`,
  'src/components/app-nav.fud': `@code {
  const { current = "" } = props<{ current?: string }>();
}

<head>
  <style>a { color: teal; } a[aria-current="page"] { font-weight: bold; }</style>
</head>

<app-nav role="navigation">
  <template shadowrootmode="open">
    <a href="/" aria-current=@(current === 'home' ? 'page' : 'false')>Inicio</a>
    <a href="/panel" aria-current=@(current === 'panel' ? 'page' : 'false')>Panel</a>
  </template>
</app-nav>
`,
  'src/components/app-toggle.fud': `@code {
  import { signal } from '@fudic/core';
  const on = signal(false);
  function flip() { on.set(!on()); }
}

<app-toggle>
  <template shadowrootmode="open">
    <button @click="@flip" aria-pressed=@on()>@(on() ? 'sí' : 'no')</button>
  </template>
</app-toggle>
`,
  'src/snippets/ui.fud': `@snippet ficha(titulo: string, nota: string = "sin nota") {
  <article class="ficha" data-titulo=@titulo>
    <h3>@titulo</h3>
    <p>@nota</p>
  </article>
}
`,
  'src/routes/panel.fudapi': `load ssr
  title  str
  items  str[]
  empty  bool
`,
  'src/routes/panel.fud': `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-toggle.fud">
<link rel="snippet" href="../snippets/ui.fud">
<link rel="component" href="../components/app-nav.fud">
<link rel="server" href="./panel.fudapi">
<head><title>@data.title</title></head>
<app-nav .current="panel"></app-nav>
<h1 class="titulo" title=@data.title>@data.title</h1>
@if (data.empty) {
  <p>Nada</p>
} else {
  <ul>
    @foreach (const item of data.items) key (item) {
      <li data-item=@item>@item</li>
    }
  </ul>
}
@render ficha("uno")
@render ficha("dos", "con <nota> & más")
<app-toggle></app-toggle>
<input type="text" value=@data.title disabled=@data.empty>
`,
  'src/server/panel.ts': `import { load } from 'fudic:routes/panel';
load.handle(() => ({ title: 'Panel "de" <prueba>', items: ['a', 'b & c', '<d>'], empty: false }));
`,
  'src/routes/_error.fud': `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-toggle.fud">
<head><title>@data.status · @data.title</title></head>
<h1>@data.status</h1>
<p class="motivo">@data.title</p>
<app-toggle></app-toggle>
<a href=@data.home>Inicio</a>
`,
};

/** What a page is with what changes on its own set aside (see the top of this file). */
function comparable(html: string): string {
  const preloads: string[] = [];
  const kept = html
    // The listener of the gestures came later, and `@fudic/ssr` tests it.
    .replace(/<script[^>]*>[^<]*fud:listen[^<]*<\/script>/u, '')
    .replace(/ nonce="[^"]*"/gu, ' nonce=""')
    .replace(/'nonce-[^']*'/gu, "'nonce-'")
    .replace(/-[0-9a-f]{8}(?=[./"-])/gu, '-HASH')
    .replace(/-[\w-]{8}(?=\.(?:js|css)\b)/gu, '-HASH')
    .replace(/<link rel="modulepreload"[^>]*>/gu, (tag) => {
      preloads.push(tag);
      return '<!--preload-->';
    });
  return `${kept}\n${preloads.toSorted().join('\n')}`;
}

let root: string;
let server: PreviewServer;
let origin: string;
const get = async (path: string): Promise<{ status: number; html: string }> => {
  const res = await fetch(`${origin}${path}`, { headers: { accept: 'text/html' } });
  return { status: res.status, html: await res.text() };
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'fudic-request-pages-'));
  writeHttpTypecheckConfig(root, { module: 'esnext', moduleResolution: 'bundler', verbatimModuleSyntax: true, strict: true });
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const config = { root, logLevel: 'silent' as const, resolve: { alias: httpAlias }, plugins: [fudic()], build: { minify: false }, preview: { port: 0 } };
  await build(config);
  server = await preview(config);
  origin = `http://localhost:${(server.httpServer.address() as AddressInfo).port}`;
}, 300_000);

afterAll(async () => {
  await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
});

describe('SDD-95 criterion 2: the pages painted on request, as main painted them', () => {
  it('a page whose load runs on each request', async () => {
    const page = await get('/panel');
    expect(page.status).toBe(200);
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, string>;
    expect(comparable(page.html)).toBe(golden['/panel']);
  });

  it('the error page, for a URL nobody serves', async () => {
    const page = await get('/no-existe');
    expect(page.status).toBe(404);
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, string>;
    expect(comparable(page.html)).toBe(golden['/no-existe']);
  });
});
