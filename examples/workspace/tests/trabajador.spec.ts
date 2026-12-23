/**
 * The page the Service Worker paints is the page the server paints (SDD-95 criterion 23).
 *
 * One renderer and one writer (§4.9): the worker links the same route chunks, with the same
 * `@fudic/ssr` as a builtin, and answers with the `ReadableStream` of the same `renderRoute`. So
 * `/compartida/x` — a route with a parameter, which no build writes — comes out of the storefront's
 * server and out of its worker byte for byte the same.
 *
 * And the first byte of the body is measured on both roads with one criterion: from the request of
 * the navigation to the first chunk that carries a byte after `</head>`, read off the browser's
 * own network events. The worker paints navigations only, so a navigation is what is measured.
 */

import { test, expect, type Browser, type Page } from '@playwright/test';

/** The storefront's own server (`vite preview`), or the one origin of Cloudflare. */
const TIENDA = process.env['FUDIC_E2E_ORIGIN'] ?? 'http://localhost:4375';
const PAGE = `${TIENDA}/compartida/x`;

function controllerOf(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const worker = navigator.serviceWorker.controller;
    return worker === null ? null : new URL(worker.scriptURL).pathname;
  });
}

interface Timed {
  readonly html: string;
  readonly fromWorker: boolean;
  /** Milliseconds from the request to the first chunk with a byte of the body. */
  readonly bodyMs: number;
  /** Milliseconds from the request to the last chunk. */
  readonly totalMs: number;
}

/** Navigate to `url` and time its document, chunk by chunk, from the network events. */
async function navigate(page: Page, url: string): Promise<Timed> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  let id: string | undefined;
  let start = 0;
  const chunks: { readonly at: number; readonly bytes: number }[] = [];
  cdp.on('Network.requestWillBeSent', (e) => {
    if (id === undefined && e.type === 'Document' && e.request.url === url) {
      id = e.requestId;
      start = e.timestamp;
    }
  });
  cdp.on('Network.dataReceived', (e) => {
    if (e.requestId === id) chunks.push({ at: e.timestamp, bytes: e.dataLength });
  });
  const response = (await page.goto(url))!;
  const html = await response.text();
  await cdp.detach();
  const headEnd = new TextEncoder().encode(html.slice(0, html.indexOf('</head>') + '</head>'.length)).length;
  let received = 0;
  let bodyAt = Number.NaN;
  for (const chunk of chunks) {
    received += chunk.bytes;
    if (received > headEnd) {
      bodyAt = chunk.at;
      break;
    }
  }
  return {
    html,
    fromWorker: response.fromServiceWorker(),
    bodyMs: (bodyAt - start) * 1000,
    totalMs: ((chunks.at(-1)?.at ?? Number.NaN) - start) * 1000,
  };
}

/** A page of a context no worker controls: what the server answers, as a browser receives it. */
async function fromServer(browser: Browser): Promise<Timed> {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await navigate(page, PAGE); // warm: the server's first render of the module
    return await navigate(page, PAGE);
  } finally {
    await context.close();
  }
}

test('a page the worker paints is the page the server paints, and both give their first body byte', async ({ page, browser }) => {
  const server = await fromServer(browser);
  expect(server.fromWorker).toBe(false);
  expect(server.html).toContain('Pintada por el Service Worker.');

  // The storefront under its own worker. The first visit of a template is the network's; the
  // worker warms it behind and paints it from then on.
  await page.goto(`${TIENDA}/`);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  for (let attempt = 0; attempt < 5 && (await controllerOf(page)) === null; attempt++) await page.reload();
  expect(await controllerOf(page)).not.toBeNull();
  await expect.poll(async () => (await page.goto(PAGE))?.fromServiceWorker() === true, { timeout: 15_000 }).toBe(true);

  const worker = await navigate(page, PAGE);
  expect(worker.fromWorker).toBe(true);
  // Byte for byte, but for the nonce: every response, from either road, carries a fresh one.
  const unnonced = (html: string): string => html.replace(/ nonce="[^"]*"/gu, ' nonce=""');
  expect(server.html).toContain(' nonce="');
  expect(unnonced(worker.html)).toBe(unnonced(server.html));

  for (const [road, t] of [['server', server], ['worker', worker]] as const) {
    expect(Number.isFinite(t.bodyMs), road).toBe(true);
    expect(t.bodyMs, road).toBeLessThanOrEqual(t.totalMs);
    const line = `${road}: first body byte ${t.bodyMs.toFixed(2)} ms, complete ${t.totalMs.toFixed(2)} ms`;
    test.info().annotations.push({ type: 'first body byte', description: line });
    console.log(line);
  }
});
