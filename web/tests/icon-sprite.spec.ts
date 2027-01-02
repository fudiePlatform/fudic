/**
 * What a downloaded sprite of icons rests on, in the four engines people use: a `<use>` inside a
 * shadow root draws a `<symbol>` of a file of the page's origin in the colour of the text, and a
 * page that preloads the sprite asks for it once, whatever the number of icons drawn from it.
 */

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';

/** Two icons: a square that leaves its edge empty, and a wide one that fills its canvas. */
const SPRITE =
  '<svg xmlns="http://www.w3.org/2000/svg">' +
  '<symbol id="square" viewBox="0 0 24 24"><path d="M6 6h12v12H6z"/></symbol>' +
  '<symbol id="wide" viewBox="0 0 24 12"><path d="M0 0h24v12H0z" fill="none" stroke="currentColor" stroke-width="24"/></symbol></svg>';

const PRELOAD = '<link rel="preload" as="image" type="image/svg+xml" href="/sprite.svg">';

const icon = (id: string, name: string, height: number): string =>
  `<x-icon id="${id}"><template shadowrootmode="open"><style>
    :host { display: block; width: 48px; height: ${height}px; }
    svg { display: block; width: 100%; height: 100%; fill: currentColor; }
  </style><svg aria-hidden="true"><use href="/sprite.svg#${name}"/></svg></template></x-icon>`;

const html = (head: string): string =>
  `<!doctype html><html lang="en"><head>${head}<style>` +
  ':root { color-scheme: light dark } body { margin: 0; color: light-dark(rgb(200,0,0), rgb(0,0,200)); background: light-dark(white, black) }' +
  `</style></head><body>${icon('square', 'square', 48)}${icon('wide', 'wide', 24)}${icon('again', 'square', 48)}</body></html>`;

/** A server of its own, and not `page.route`: intercepting turns the browser's cache off, and the cache is what is counted. */
let server: Server;
let asked = 0;

test.beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.url === '/sprite.svg') {
      asked++;
      response.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=31536000, immutable' }).end(SPRITE);
      return;
    }
    response
      .writeHead(200, {
        'content-type': 'text/html',
        'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      })
      .end(html(request.url === '/preloaded' ? PRELOAD : ''));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
});

test.afterAll(() => {
  server.closeAllConnections();
  server.close();
});

/** Opens a page with three icons of the sprite; answers how many times it asked for it. */
async function open(page: Page, path: '/plain' | '/preloaded'): Promise<number> {
  asked = 0;
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`);
  await page.waitForLoadState('networkidle');
  return asked;
}

/** What is painted at each of `points` of what `id` finds: its red, green and blue. */
async function pixels(page: Page, id: string, points: readonly (readonly [number, number])[]): Promise<(readonly number[])[]> {
  const png = (await page.locator(id).screenshot()).toString('base64');
  // Read in a page of its own: the policy of the tested one lets no `data:` in.
  const reader = await page.context().newPage();
  const read = await reader.evaluate(
    async ({ data, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data].slice(0, 3));
    },
    { data: png, points },
  );
  await reader.close();
  return read;
}

/** An engine may round a colour, or manage it: near enough is the same one. */
function near(actual: readonly (readonly number[])[], expected: readonly (readonly number[])[]): void {
  actual.forEach((rgb, i) =>
    rgb.forEach((channel, c) => expect(Math.abs(channel - expected[i]![c]!), `${rgb} is not ${expected[i]}`).toBeLessThan(40)),
  );
}

const CENTRE_AND_CORNER = [[24, 24], [3, 3]] as const;

test('an icon of a downloaded sprite takes the colour of the text, in light and in dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page, '/preloaded');
  near(await pixels(page, '#square', CENTRE_AND_CORNER), [[200, 0, 0], [255, 255, 255]]);
  near(await pixels(page, '#again', CENTRE_AND_CORNER), [[200, 0, 0], [255, 255, 255]]);
  // A stroke in `currentColor` takes it too, and the drawing fills a box that is not square.
  near(await pixels(page, '#wide', [[24, 12], [3, 3]]), [[200, 0, 0], [200, 0, 0]]);
  await page.emulateMedia({ colorScheme: 'dark' });
  near(await pixels(page, '#square', CENTRE_AND_CORNER), [[0, 0, 200], [0, 0, 0]]);
});

test('an icon of a downloaded sprite is seen with high contrast', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari has no forced colours');
  await page.emulateMedia({ forcedColors: 'active' });
  await open(page, '/preloaded');
  const [middle, corner] = await pixels(page, '#square', CENTRE_AND_CORNER);
  const apart = middle!.reduce((sum, channel, i) => sum + Math.abs(channel - corner![i]!), 0);
  expect(apart, `${middle} on ${corner}`).toBeGreaterThan(300);
});

test('the sprite is asked for once with no preload', async ({ page }) => {
  expect(await open(page, '/plain')).toBe(1);
});

test('the sprite is asked for once when the page preloads it', async ({ page, browserName }) => {
  // Safari's engine does not give a <use> what an image preload brought: it asks again, that once.
  expect(await open(page, '/preloaded')).toBe(browserName === 'webkit' ? 2 : 1);
});
