/**
 * What the icons of the guide rest on, in the four engines people use: a custom property of the
 * page that holds an SVG reaches a shadow root, where `mask` draws it in the colour of the text.
 * The first ones on a page of their own and no build: if an engine stops doing this, they say so by
 * themselves. The last, on a page of the website as it is published.
 */

import { expect, test, type Page } from '@playwright/test';

/** A square that fills the canvas but for its edge: the middle is drawn, the corner is not. */
const SVG = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M6 6h12v12H6z'/></svg>";
const PASTED = '<svg viewBox="0 0 24 24" width="48" height="48"><path fill="rgb(0, 128, 0)" d="M6 6h12v12H6z"/></svg>';

const PAGE = `<!doctype html><html lang="en"><head><style>
  :root { color-scheme: light dark; --guide-icon-square: url("data:image/svg+xml,${encodeURIComponent(SVG)}"); }
  body { margin: 0; color: light-dark(rgb(200, 0, 0), rgb(0, 0, 200)); background: light-dark(white, black); }
  x-icon { display: block; width: 48px; height: 48px; }
  :root { --guide-icon-own: url("data:image/svg+xml,${encodeURIComponent(SVG.replace('<path', "<path fill='rgb(0,128,0)'"))}"); --guide-icon-own--paint: var(--guide-icon-own) center/contain no-repeat; }
</style></head><body>
<x-icon id="named"><template shadowrootmode="open"><style>
  span { display: block; width: 48px; height: 48px; mask: var(--guide-icon-square) center / contain no-repeat; background: currentColor; }
  @media (forced-colors: active) { span { background: CanvasText; } }
</style><span></span></template></x-icon>
<x-icon id="own"><template shadowrootmode="open"><svg style="width:48px;height:48px;background:var(--guide-icon-own--paint, none);mask:var(--guide-icon-own--mask, none)"></svg></template></x-icon>
<x-icon id="pasted"><template shadowrootmode="open"><slot></slot></template>${PASTED}</x-icon>
</body></html>`;

type Rgb = readonly [number, number, number];

/** The colour in the middle and in the corner of what the selector `id` finds, read from a picture of it. */
async function drawn(page: Page, id: string): Promise<{ middle: Rgb; corner: Rgb }> {
  const png = (await page.locator(id).screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const at = (x: number, y: number): [number, number, number] => {
      const [r = 0, g = 0, b = 0] = context.getImageData(x, y, 1, 1).data;
      return [r, g, b];
    };
    return { middle: at(image.width >> 1, image.height >> 1), corner: at(2, 2) };
  }, png);
}

/** An engine may round a colour, or manage it: near enough is the same one. */
function near(actual: Rgb, expected: Rgb): void {
  actual.forEach((channel, i) => expect(Math.abs(channel - expected[i]!), `${actual} is not ${expected}`).toBeLessThan(40));
}

test('an icon by name takes the colour of the text, in light and in dark', async ({ page }) => {
  await page.setContent(PAGE);
  await page.emulateMedia({ colorScheme: 'light' });
  const light = await drawn(page, '#named');
  near(light.middle, [200, 0, 0]);
  near(light.corner, [255, 255, 255]);
  await page.emulateMedia({ colorScheme: 'dark' });
  const dark = await drawn(page, '#named');
  near(dark.middle, [0, 0, 200]);
  near(dark.corner, [0, 0, 0]);
});

test('an icon by name is seen with high contrast', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari has no forced colours');
  await page.setContent(PAGE);
  await page.emulateMedia({ forcedColors: 'active' });
  const { middle, corner } = await drawn(page, '#named');
  const apart = middle.reduce((sum, channel, i) => sum + Math.abs(channel - corner[i]!), 0);
  expect(apart, `${middle} on ${corner}`).toBeGreaterThan(300);
});

test('an icon with colours of its own keeps them, also with high contrast', async ({ page, browserName }) => {
  await page.setContent(PAGE);
  await page.emulateMedia({ colorScheme: 'light' });
  const light = await drawn(page, '#own');
  near(light.middle, [0, 128, 0]);
  near(light.corner, [255, 255, 255]);
  if (browserName === 'webkit') return;
  await page.emulateMedia({ forcedColors: 'active' });
  near((await drawn(page, '#own')).middle, [0, 128, 0]);
});

test('an SVG pasted inside a component keeps its own colours', async ({ page }) => {
  await page.setContent(PAGE);
  await page.emulateMedia({ colorScheme: 'light' });
  const { middle, corner } = await drawn(page, '#pasted');
  near(middle, [0, 128, 0]);
  near(corner, [255, 255, 255]);
});

for (const [where, path, at] of [
  ['in a sprite', '/docs/styles/icons', '.icon-sample fud-icon'],
  ['in the page', '/components/icon', 'fud-icon-example fud-icon'],
] as const) test(`a published page draws an icon of the guide ${where}, and its policy blocks nothing`, async ({ page }) => {
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    document.addEventListener('securitypolicyviolation', (e) => seen.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  // Before any picture: Playwright adds a `<style>` of its own to take one, and WebKit tells it.
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  // Four times bigger: at its own size a line is two pixels wide, and the one in the middle may be
  // half drawn. The cross goes through the middle, and leaves the middle of each side empty.
  await page.locator(at).first().evaluate((el) => (el as HTMLElement).style.setProperty('zoom', '4'));
  const { middle } = await drawn(page, `${at} >> nth=0`);
  const ink = await page.locator(at).first().evaluate((el) => {
    const canvas = document.createElement('canvas').getContext('2d')!;
    canvas.fillStyle = getComputedStyle(el).color;
    canvas.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = canvas.getImageData(0, 0, 1, 1).data;
    return [r, g, b] as const;
  });
  near(middle, ink);
});
