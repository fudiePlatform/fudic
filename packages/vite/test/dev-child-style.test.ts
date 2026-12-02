/**
 * Finding 69: a component the browser creates — inside an `@if` of the page — is written by the
 * page's client module, and that module has to know the child's `<style>` as soon as the child
 * gains one, or the host the browser builds adopts everything but its own sheet.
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

const ROUTE = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-box.fud">
@code {
  import { signal } from "@fudic/core";
  const shown = signal(true);
  function toggle() { shown.set(!shown()); }
}
<head><title>Home</title></head>
<button type="button" @click=@toggle>Toggle</button>
@if (shown()) {
  <app-box></app-box>
}
`;

const BOX = `<app-box>
  <template shadowrootmode="open"><p>box</p></template>
</app-box>
`;

let server: ViteDevServer;
let origin: string;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'fudic-dev-child-style-'));
  for (const dir of ['src/routes', 'src/layouts', 'src/components']) mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, 'src/layouts/_layout.fud'), LAYOUT);
  writeFileSync(join(root, 'src/routes/index.fud'), ROUTE);
  writeFileSync(join(root, 'src/components/app-box.fud'), BOX);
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
}, 120000);

afterAll(async () => {
  await server.close();
});

/** What the page's client module writes on the host it creates. */
async function clientAdopt(): Promise<string> {
  await fetch(`${origin}/`, { headers: { accept: 'text/html' } });
  const code = await (await fetch(`${origin}/@fudic/h/index.js`)).text();
  return /<app-box[^>]*data-fud-adopt="([^"]*)"/u.exec(code)?.[1] ?? '';
}

describe('vite dev — a child that gains a <style> (finding 69)', () => {
  it('the host the browser creates adopts it at once, without a restart', async () => {
    expect(await clientAdopt()).not.toContain('app-box');
    writeFileSync(join(root, 'src/components/app-box.fud'), `<head>\n  <style>\n    :host { display: block; }\n  </style>\n</head>\n\n${BOX}`);
    await expect.poll(clientAdopt, { timeout: 15000, interval: 100 }).toContain('app-box');
  }, 60_000);
});
