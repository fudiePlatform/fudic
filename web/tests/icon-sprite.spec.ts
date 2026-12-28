/**
 * The ways an icon can be drawn, inside a shadow root, from a sprite the page downloads: which of
 * them the four engines people use agree on, and that the sprite is asked for once whatever the
 * number of icons drawn from it.
 */

import { expect, test, type Page } from '@playwright/test';

/** Two icons: a square that leaves its edge empty, and a wide one that fills its canvas. */
const SQUARE = '<path d="M6 6h12v12H6z"/>';
const WIDE = '<path d="M0 0h24v12H0z"/>';

/** Each icon in a cell of its own, one under the other, and a `<view>` that frames each cell. */
const CELLS =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 36">' +
  '<view id="square" viewBox="0 0 24 24"/><view id="wide" viewBox="0 24 24 12"/>' +
  `<svg width="24" height="24" viewBox="0 0 24 24">${SQUARE}</svg>` +
  `<svg y="24" width="24" height="12" viewBox="0 0 24 12">${WIDE}</svg></svg>`;

/** The icons one over the other, and only the one the address names is painted. */
const TARGET =
  '<svg xmlns="http://www.w3.org/2000/svg"><style>svg svg:not(:target){display:none}</style>' +
  `<svg id="square" viewBox="0 0 24 24">${SQUARE}</svg><svg id="wide" viewBox="0 0 24 12">${WIDE}</svg></svg>`;

const SYMBOLS =
  '<svg xmlns="http://www.w3.org/2000/svg">' +
  `<symbol id="square" viewBox="0 0 24 24">${SQUARE}</symbol><symbol id="wide" viewBox="0 0 24 12">${WIDE}</symbol></svg>`;

const mask = (url: string): string => `<span style="mask-image:url('${url}')"></span>`;
const use = (url: string): string => `<svg><use href="${url}"/></svg>`;

const WAYS = {
  'a mask over a <view>': { sprite: CELLS, square: mask('/sprite.svg#square'), wide: mask('/sprite.svg#wide') },
  'a mask over a frame in the address': {
    sprite: CELLS,
    square: mask('/sprite.svg#svgView(viewBox(0,0,24,24))'),
    wide: mask('/sprite.svg#svgView(viewBox(0,24,24,12))'),
  },
  'a mask over :target': { sprite: TARGET, square: mask('/sprite.svg#square'), wide: mask('/sprite.svg#wide') },
  '<use> of a <symbol>': { sprite: SYMBOLS, square: use('/sprite.svg#square'), wide: use('/sprite.svg#wide') },
};

const icon = (id: string, height: number, inside: string): string =>
  `<x-icon id="${id}"><template shadowrootmode="open"><style>
    :host { display: block; width: 48px; height: ${height}px; }
    span, svg { display: block; width: 100%; height: 100%; }
    span { mask: center / contain no-repeat; background: currentColor; }
    svg { fill: currentColor; }
  </style>${inside}</template></x-icon>`;

/** The red, green and blue at each of `points` of what `id` finds. */
async function pixels(page: Page, id: string, points: readonly (readonly [number, number])[]): Promise<string[]> {
  const png = (await page.locator(id).screenshot()).toString('base64');
  return page.evaluate(
    async ({ data, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return points.map(([x, y]) => {
        const [r = 0, g = 0, b = 0] = context.getImageData(x, y, 1, 1).data;
        return r > 150 && g < 60 && b < 60 ? 'ink' : r > 200 && g > 200 && b > 200 ? 'empty' : `${r},${g},${b}`;
      });
    },
    { data: png, points },
  );
}

for (const [way, { sprite, square, wide }] of Object.entries(WAYS)) {
  test(`from a downloaded sprite: ${way}`, async ({ page }) => {
    let asked = 0;
    await page.route('**/sprite.svg', (route) => {
      asked++;
      return route.fulfill({ contentType: 'image/svg+xml', headers: { 'cache-control': 'max-age=3600' }, body: sprite });
    });
    // The policy of a new app, without `data:`: a sprite of the app's own origin needs none.
    await page.route('**/sprite-page', (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: { 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" },
        body: `<!doctype html><html lang="en"><body style="margin:0;color:rgb(200,0,0);background:white">${icon('square', 48, square)}${icon('wide', 24, wide)}${icon('again', 48, square)}</body></html>`,
      }),
    );
    await page.goto('/sprite-page');
    await page.waitForLoadState('networkidle');
    const drawn = {
      square: await pixels(page, '#square', [[24, 24], [3, 3], [44, 44]]),
      wide: await pixels(page, '#wide', [[24, 12], [3, 3], [44, 20]]),
      again: await pixels(page, '#again', [[24, 24], [3, 3], [44, 44]]),
      asked,
    };
    expect(drawn).toEqual({
      square: ['ink', 'empty', 'empty'],
      wide: ['ink', 'ink', 'ink'],
      again: ['ink', 'empty', 'empty'],
      asked: 1,
    });
  });
}
