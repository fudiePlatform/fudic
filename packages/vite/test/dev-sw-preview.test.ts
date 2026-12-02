/**
 * Finding 15 (SDD-20 §4.11): with `"dev": "preview"` the worker registers in dev, and it paints
 * — the manifest gives each route its mode and its chunks, and the dev server serves those
 * chunks, linkable, under `/sw/c/`, made again after a change.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type AddressInfo } from 'node:net';
import { fudic } from '../src/index.js';
import { runtimeAlias } from './helpers/alias.js';

const LAYOUT = '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';
const PAGE = (text: string): string => `<link rel="layout" href="./_layout.fud">\n<head><title>Home</title></head>\n<p>${text}</p>\n`;

let server: ViteDevServer;
let origin: string;
let root: string;

async function start(dev: 'preview' | 'off'): Promise<void> {
  root = mkdtempSync(join(tmpdir(), 'fudic-dev-sw-preview-'));
  mkdirSync(join(root, 'src', 'routes'), { recursive: true });
  writeFileSync(join(root, 'src/routes/_layout.fud'), LAYOUT);
  writeFileSync(join(root, 'src/routes/index.fud'), PAGE('first'));
  writeFileSync(join(root, 'sw.json'), JSON.stringify({ shell: [], dev }));
  writeFileSync(join(root, 'fudic.json'), JSON.stringify({ id: 'test' }));
  server = await createServer({
    root,
    logLevel: 'silent',
    resolve: { alias: { ...runtimeAlias } },
    plugins: [fudic({ liveCheck: false })],
    server: { port: 0 },
  });
  await server.listen();
  origin = `http://localhost:${(server.httpServer!.address() as AddressInfo).port}`;
}

interface Manifest {
  readonly build: string;
  readonly routes: readonly { readonly pattern: string; readonly mode: string; readonly deps?: readonly string[] }[];
}
const manifest = async (): Promise<Manifest> => (await fetch(`${origin}/fudic-routes.json`)).json() as Promise<Manifest>;
const chunk = async (): Promise<Response> => fetch(`${origin}/sw/c/index-dev.js`);

describe('vite dev — "dev": "preview" (finding 15)', () => {
  beforeAll(() => start('preview'), 120_000);
  afterAll(() => server.close());

  it('the manifest gives each route its mode and the chunks the worker links', async () => {
    const file = await manifest();
    expect(file.build).toBe('dev');
    expect(file.routes).toEqual([expect.objectContaining({ pattern: '/', mode: 'ssg', deps: expect.any(Array) })]);
  }, 60_000);

  it('serves the route chunk under /sw/c/, linkable, and makes it again after a change', async () => {
    const res = await chunk();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/javascript');
    const code = await res.text();
    expect(code).toContain('exports');
    expect(code).toContain('first');
    // What it requires carries the name the worker asks for, never a hash.
    expect(code).not.toMatch(/-[\w-]{8}\.js/u);
    writeFileSync(join(root, 'src/routes/index.fud'), PAGE('second'));
    await expect.poll(async () => (await chunk()).text(), { timeout: 30_000, interval: 200 }).toContain('second');
    // A name it never made goes on to the rest of the server.
    expect((await fetch(`${origin}/sw/c/nope-dev.js`)).status).toBe(404);
  }, 60_000);

  it('a page the link pass cannot compile is an error of the server, not a manifest', async () => {
    writeFileSync(join(root, 'src/routes/index.fud'), '<link rel="layout" href="./_layout.fud">\n<p>@(</p>\n');
    await expect.poll(async () => (await fetch(`${origin}/fudic-routes.json`)).status, { timeout: 30_000, interval: 200 }).toBe(500);
  }, 60_000);
});

describe('vite dev — "dev": "off"', () => {
  beforeAll(() => start('off'), 120_000);
  afterAll(() => server.close());

  it('every route is the server’s, and nothing is linked', async () => {
    expect((await manifest()).routes).toEqual([{ pattern: '/', mode: 'ssr' }]);
    expect((await chunk()).status).toBe(404);
  });
});
