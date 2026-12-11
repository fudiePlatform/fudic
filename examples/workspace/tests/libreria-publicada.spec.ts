/**
 * SDD-93 criterion 7: a library published once, shared by the two applications of the origin.
 *
 * Both apps link `@fudic/example-ui`, and each `dist` carries the same folder of it under
 * `/_fudic/<version>-<print>/example-ui/`. That path is the origin's, not an app's: each worker
 * serves it from `fudic-runtime-<version>`, cache first, and so what the first app's worker fetched
 * the second one finds there without asking the network.
 *
 * The network is watched with the Chrome DevTools Protocol: Playwright reports, on the context,
 * every request a page OR a Service Worker sends to the network, and nothing a worker answers from
 * its cache. A CDP session on the page adds whether the document itself came from the worker.
 */

import { test, expect, type BrowserContext, type Page, type Request } from '@playwright/test';

interface App {
  readonly home: string;
  /** The pathname of its worker's script. */
  readonly worker: string;
}

const TIENDA: App = { home: '/', worker: '/fudic-sw.js' };
const ADMIN: App = { home: '/admin/', worker: '/admin/fudic-sw.js' };

/**
 * The shared card and toggle, which both `/compartida/:nombre` pages render from the library: a
 * route with a parameter and no data, so the worker paints it on a static origin.
 */
const SHARED_PAGE = 'compartida/x';
const SHARED = 'ui-card[data-shared]';
const TOGGLE = 'ui-toggle[data-shared]';

/** Any file of the library's publication, whatever its version and print. */
const LIBRARY = /\/_fudic\/[^/]+\/example-ui\//u;

function controllerOf(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const worker = navigator.serviceWorker.controller;
    return worker === null ? null : new URL(worker.scriptURL).pathname;
  });
}

/** Open an app until ITS OWN worker controls the page (see `caches.spec.ts`), and let it settle. */
/**
 * Visit a page the worker paints. The first navigation to a template is cold: the network
 * serves it — on this static origin, a 404 — and the worker warms the template behind it, its
 * deps included. From the next one, the worker paints it.
 */
async function visitPainted(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect.poll(async () => (await page.goto(path))?.fromServiceWorker() === true, { timeout: 15_000 }).toBe(true);
}

async function open(page: Page, app: App): Promise<void> {
  await page.goto(app.home);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  for (let attempt = 0; attempt < 5 && (await controllerOf(page)) !== app.worker; attempt++) {
    await page.reload();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
  }
  expect(await controllerOf(page), `${app.home} is not controlled by ${app.worker}`).toBe(app.worker);
  await page.waitForTimeout(1500);
}

/** The library URLs in the origin's runtime caches. */
function cachedLibrary(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      if (!name.startsWith('fudic-runtime-')) continue;
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const path = new URL(request.url).pathname;
        if (/\/_fudic\/[^/]+\/example-ui\//u.test(path)) out.push(path);
      }
    }
    return out.sort();
  });
}

/**
 * Every request for a file of the library that reached the network: one a worker sent itself
 * (a worker answers from its cache without sending any), or one of the page its worker did not
 * answer.
 */
function watchLibrary(context: BrowserContext): { readonly asked: () => string[] } {
  const seen: string[] = [];
  const record = async (request: Request): Promise<void> => {
    const path = new URL(request.url()).pathname;
    if (!LIBRARY.test(path)) return;
    if (request.serviceWorker() !== null) {
      seen.push(`worker ${path}`);
      return;
    }
    if ((await request.response())?.fromServiceWorker() !== true) seen.push(`page ${path}`);
  };
  context.on('requestfinished', (request) => void record(request));
  context.on('requestfailed', (request) => void record(request));
  return { asked: () => [...seen] };
}

test.describe('a library published once, shared by the origin (SDD-93 criterion 7)', () => {
  test('the second app renders the shared card from the runtime cache the first filled, with no network', async ({
    page,
    context,
  }) => {
    // The storefront's worker renders `/compartida/x` with the library's render chunks, and the
    // first click on the toggle hydrates it with the library's hydration chunk: all kept.
    await open(page, TIENDA);
    await visitPainted(page, `${TIENDA.home}${SHARED_PAGE}`);
    await expect(page.locator(SHARED)).toBeVisible();
    await page.locator(TOGGLE).locator('button').click();
    await expect(page.locator(TOGGLE).locator('button')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(1000);
    const cached = await cachedLibrary(page);
    for (const file of ['/r/ui-card.js', '/r/ui-toggle.js', '/h/ui-toggle.js']) {
      expect(cached.some((path) => path.endsWith(file)), `${file} in\n${cached.join('\n')}`).toBe(true);
    }

    // From here on, nothing of the library may reach the network.
    const watched = watchLibrary(context);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const documents: { url: string; fromServiceWorker: boolean }[] = [];
    cdp.on('Network.responseReceived', (event) => {
      if (event.type === 'Document') documents.push({ url: event.response.url, fromServiceWorker: event.response.fromServiceWorker ?? false });
    });

    await open(page, ADMIN);
    await visitPainted(page, `${ADMIN.home}${SHARED_PAGE}`);
    await expect(page.locator(SHARED)).toBeVisible();
    await expect(page.locator(SHARED)).toContainText('Pintada por el Service Worker');
    // Its first click hydrates the same component, from the same file.
    await page.locator(TOGGLE).locator('button').click();
    await expect(page.locator(TOGGLE).locator('button')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(1000);

    // The back office's page was answered by its worker, which rendered it with the library's chunks.
    const last = documents.filter((d) => new URL(d.url).pathname === `${ADMIN.home}${SHARED_PAGE}`).at(-1);
    expect(last?.fromServiceWorker, JSON.stringify(documents)).toBe(true);
    // And not one file of the library went out: the origin's cache had them.
    expect(watched.asked()).toEqual([]);
    expect(await cachedLibrary(page)).toEqual(cached);
  });

  test('both apps name the same folder of the library', async ({ request }) => {
    const libs = async (path: string): Promise<unknown> =>
      ((await (await request.get(path)).json()) as { libs?: unknown }).libs;
    const tienda = await libs('/fudic-routes.json');
    const admin = await libs('/admin/fudic-routes.json');
    expect(tienda).toEqual({ ui: expect.stringMatching(/^\/_fudic\/[^/]+-[0-9a-f]{8}\/example-ui\/$/u) });
    expect(admin).toEqual(tienda);
  });
});
