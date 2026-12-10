/**
 * Findings 71 and 89: what a compile reads outside Vite's module graph is seen by a running
 * `vite dev` without a restart — `fudic.json` and its sheets, a file the layout links, and a
 * catalog that did not exist when the page was first compiled.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createLogger, createServer, type ViteDevServer } from 'vite';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type AddressInfo } from 'node:net';
import { fudic } from '../src/index.js';
import { runtimeAlias } from './helpers/alias.js';

const LAYOUT = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <link rel="icon" href="../brand/icon.svg">
    @RenderHead()
  </head>
  <body><main>@RenderBody()</main></body>
</html>
`;

const ROUTE = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-card.fud">
<head><title>Home</title></head>
<h1>Welcome to the shop</h1>
<app-card></app-card>
`;

const CARD = `<app-card>
  <template shadowrootmode="open">
    <p class="muted">card</p>
  </template>
</app-card>
`;

/** The Spanish catalog of the route: only the heading, by the key of its text. */
const CATALOG = {
  'routes/index.fud': {
    '4138857b': { source: 'Welcome to the shop', translation: 'Te damos la bienvenida a la tienda', where: 'src/routes/index.fud', at: 1 },
  },
};

const CONFIG = { id: 'test', locales: ['en', 'es'] };

let server: ViteDevServer;
let origin: string;
let root: string;
/** What dev wrote to the terminal as an error. */
const errors: string[] = [];

const write = (file: string, text: string): void => writeFileSync(join(root, file), text);
const page = async (path = '/'): Promise<string> =>
  (await fetch(`${origin}${path}`, { headers: { accept: 'text/html' } })).text();
/** The watcher is asynchronous: the page is asked until it answers differently. */
const NEXT = { timeout: 15000, interval: 100 };

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'fudic-dev-reload-'));
  for (const dir of ['src/routes', 'src/layouts', 'src/components', 'src/brand']) mkdirSync(join(root, dir), { recursive: true });
  write('src/layouts/_layout.fud', LAYOUT);
  write('src/routes/index.fud', ROUTE);
  write('src/components/app-card.fud', CARD);
  write('src/brand/icon.svg', '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#111111"/></svg>');
  write('theme.css', '.muted { color: gray; }\n');
  write('fudic.json', JSON.stringify(CONFIG));
  server = await createServer({
    root,
    customLogger: { ...createLogger('silent'), error: (message: string) => void errors.push(message) },
    resolve: { alias: { ...runtimeAlias } },
    plugins: [fudic({ liveCheck: false })],
    server: { port: 0 },
  });
  await server.listen();
  origin = `http://localhost:${(server.httpServer!.address() as AddressInfo).port}`;
}, 120000);

afterAll(async () => {
  await server.close();
});

describe('vite dev — files read outside the module graph (findings 71 and 89)', () => {
  it('a sheet added to globalStyles reaches the components, and its edits too', async () => {
    expect(await page()).not.toContain('.muted');
    write('fudic.json', JSON.stringify({ ...CONFIG, globalStyles: { theme: 'theme.css' } }));
    await expect.poll(page, NEXT).toContain('color:gray');
    write('theme.css', '.muted { color: slategray; }\n');
    await expect.poll(page, NEXT).toContain('color:slategray');
  }, 60_000);

  it('a fudic.json emptied and filled again in two quick writes is read whole (finding 141)', async () => {
    write('theme.css', '.muted { color: teal; }\n');
    await expect.poll(page, NEXT).toContain('color:teal');
    // As `cat > fudic.json` writes it: the file truncated, and its text a moment later.
    write('fudic.json', '');
    await new Promise((resolve) => setTimeout(resolve, 20));
    write('fudic.json', JSON.stringify(CONFIG));
    await expect.poll(page, NEXT).not.toContain('color:teal');
    write('fudic.json', '');
    await new Promise((resolve) => setTimeout(resolve, 20));
    write('fudic.json', JSON.stringify({ ...CONFIG, globalStyles: { theme: 'theme.css' } }));
    await expect.poll(page, NEXT).toContain('color:teal');
    // And it stays so: no later read of the empty file takes it back.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await page()).toContain('color:teal');
  }, 60_000);

  it('a linked file that changes is published again under its new name', async () => {
    const icon = async (): Promise<string> => /<link rel="icon" href="([^"]+)"/u.exec(await page())![1]!;
    const before = await icon();
    write('src/brand/icon.svg', '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#222222"/></svg>');
    await expect.poll(icon, NEXT).not.toBe(before);
    expect(await (await fetch(`${origin}${await icon()}`)).text()).toContain('#222222');
  }, 30_000);

  it('a catalog that appears translates the page it did not exist for', async () => {
    expect(await page('/es/')).toContain('Welcome to the shop');
    mkdirSync(join(root, 'src', 'locales', 'es', 'routes'), { recursive: true });
    write('src/locales/es/routes/index.json', JSON.stringify(CATALOG));
    await expect.poll(() => page('/es/'), NEXT).toContain('Te damos la bienvenida a la tienda');
  }, 30_000);
});

describe('vite dev — a fudic.json that does not read (finding 150)', () => {
  it('says its FUD0725 when it changes, as the build does', async () => {
    write('fudic.json', JSON.stringify({ ...CONFIG, baseline: { target: '2023', allow: ['starting-style'] } }));
    await expect.poll(() => errors.join('\n'), NEXT).toContain('FUD0725');
    expect(errors.join('\n')).toContain('write the year without quotes, 2023');
    write('fudic.json', JSON.stringify(CONFIG));
  }, 30_000);
});
