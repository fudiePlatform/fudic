/**
 * `ctx.locate` over real Chrome: references by tag and by role through shadow roots, and the
 * workbench's rule — one reference, one element — with its mark for the shot.
 */

import type { Browser, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { stock, type TermContext } from '../src/index.js';
import { fakeHost, launch, type FakeHost } from './browser.js';

let browser: Browser;
let page: Page;
let host: FakeHost;
let ctx: TermContext;

beforeAll(async () => {
  browser = await launch();
});

afterAll(async () => {
  await browser.close();
});

beforeEach(async () => {
  page = await browser.newPage();
  host = fakeHost(page);
  ctx = stock.context!(undefined as never, host);
});

afterEach(async () => {
  await page.close();
});

/** A `ui-menu` whose items live in its shadow root. */
const MENU = `
  <ui-menu>
    <template shadowrootmode="open">
      <ul role="menu">
        <li role="menuitem">First</li>
        <li role="menuitem">First one</li>
        <li role="menuitem" data-x="2">Second</li>
      </ul>
    </template>
  </ui-menu>`;

describe('ctx.locate: references', () => {
  it('locates by tag', async () => {
    await page.setContent(MENU);
    expect(await ctx.locate('ui-menu').evaluate((el) => el.localName)).toBe('ui-menu');
  });

  it('locates by role through a shadow root', async () => {
    await page.setContent(MENU);
    expect(await ctx.locate('role:menu').evaluate((el) => el.localName)).toBe('ul');
  });

  it('locates by role and exact name through a shadow root', async () => {
    await page.setContent(MENU);
    const item = ctx.locate('role:menuitem/"First"');
    expect(await item.textContent()).toBe('First');
    expect(await ctx.locate('role:menuitem/"Second"').getAttribute('data-x')).toBe('2');
  });

  it('a tag selector pierces shadow roots too', async () => {
    await page.setContent(MENU);
    expect(await ctx.locate('ul').getAttribute('role')).toBe('menu');
  });
});

/** A table with one "Delete" per row: what a step reference tells apart (SDD-82 §3.3). */
const TABLE = `
  <ui-table>
    <template shadowrootmode="open">
      <table>
        <tr><td>Ana</td><td>ana@fudic.dev</td><td><button data-who="ana">Delete</button></td></tr>
        <tr><td>Luis Pérez</td><td>luis@fudic.dev</td><td><button data-who="luis">Delete</button></td></tr>
      </table>
    </template>
  </ui-table>`;

describe('ctx.locate: references in steps (SDD-82 criterion 3)', () => {
  it('each step searches inside the one before it, the row by a name it contains', async () => {
    await page.setContent(TABLE);
    const button = ctx.locate('role:row/~"Luis">role:button/"Delete"');
    expect(await button.getAttribute('data-who')).toBe('luis');
  });

  it('a contained name is not an exact one', async () => {
    await page.setContent(TABLE);
    expect(await ctx.locate('role:row/"Luis"').count()).toBe(0);
    expect(await ctx.locate('role:row/~"luis"').count()).toBe(1);
  });

  it('tag steps, and a tag before a role', async () => {
    await page.setContent(TABLE);
    expect(await ctx.locate('ui-table>td').count()).toBe(6);
    expect(await ctx.locate('ui-table>role:button').count()).toBe(2);
  });

  it('a name with an escaped quote, and a `>` inside the quotes', async () => {
    await page.setContent('<button>say "hi"</button><button>a&gt;b</button>');
    expect(await ctx.locate('role:button/"say \\"hi\\""').textContent()).toBe('say "hi"');
    expect(await ctx.locate('role:button/"a>b"').textContent()).toBe('a>b');
  });

  it('the rule still holds: a reference that gives two elements fails', async () => {
    await page.setContent(TABLE);
    await expect(ctx.locate('role:row>role:button/"Delete"').isVisible()).rejects.toThrow('matches 2 elements');
  });
});

describe('ctx.locate: one element', () => {
  it('runs the call and reports the reference with its box', async () => {
    await page.setContent('<ui-box style="display:block;position:absolute;left:10px;top:20px;width:30px;height:40px"></ui-box>');
    expect(await ctx.locate('ui-box').isVisible()).toBe(true);
    expect(host.located).toEqual([{ ref: 'ui-box', box: { x: 10, y: 20, width: 30, height: 40 } }]);
  });

  it('marks once per checked call', async () => {
    await page.setContent(MENU);
    const menu = ctx.locate('role:menu');
    await menu.isVisible();
    await menu.getAttribute('role');
    expect(host.located.map((l) => l.ref)).toEqual(['role:menu', 'role:menu']);
  });

  it('does not mark an element without a box', async () => {
    await page.setContent('<ui-box style="display:none"></ui-box>');
    expect(await ctx.locate('ui-box').isVisible()).toBe(false);
    expect(host.located).toEqual([]);
  });
});

describe('ctx.locate: where the element was written (SDD-64 §4.4, criterion 14)', () => {
  /** A library card whose title is a `<span>` the emit did not stamp, inside its shadow root. */
  const LIB = '../../libs/ui/src/components/ui-card/ui-card.fud';
  const CARD = `
    <app-page data-fud-src="src/pages/index.fud:4:5">
      <template shadowrootmode="open">
        <ui-card data-fud-src="src/components/app-page.fud:9:7">
          <template shadowrootmode="open">
            <h2 data-fud-src="${LIB}:3:5"><span>Title</span></h2>
            <slot></slot>
          </template>
          <b>light</b>
        </ui-card>
      </template>
    </app-page>
    <p>no fud wrote me</p>`;

  it('an element with the attribute brings its own', async () => {
    await page.setContent(CARD);
    await ctx.locate('role:heading').isVisible();
    expect(host.sources).toEqual([`${LIB}:3:5`]);
  });

  it('a span without it climbs to the nearest ancestor that has it, with the library path as written', async () => {
    await page.setContent(CARD);
    await ctx.locate('role:heading').locator('span').click();
    // `locator()` gives an unguarded locator: no mark. Through `ctx.locate`, the text's element is the span.
    expect(host.sources).toEqual([]);
    await ctx.locate('ui-card h2 span').click();
    expect(host.sources).toEqual([`${LIB}:3:5`]);
  });

  it('it crosses the host of a shadow root on the way up', async () => {
    await page.setContent(CARD.replace(` data-fud-src="${LIB}:3:5"`, ''));
    await ctx.locate('ui-card h2 span').click();
    expect(host.sources).toEqual(['src/components/app-page.fud:9:7']);
  });

  it('a slotted element climbs through its light DOM parent', async () => {
    await page.setContent(CARD);
    await ctx.locate('ui-card > b').click();
    expect(host.sources).toEqual(['src/components/app-page.fud:9:7']);
  });

  it('an element no .fud wrote, nor any ancestor, brings null', async () => {
    await page.setContent(CARD);
    await ctx.locate('body > p').click();
    expect(host.sources).toEqual([null]);
  });
});

describe('ctx.locate: several elements', () => {
  const MESSAGE = 'role:menuitem matches 3 elements; a reference must match one';

  it.each([
    ['isVisible', (ctx: TermContext) => ctx.locate('role:menuitem').isVisible()],
    ['click', (ctx: TermContext) => ctx.locate('role:menuitem').click()],
    ['getAttribute', (ctx: TermContext) => ctx.locate('role:menuitem').getAttribute('data-x')],
    ['evaluate', (ctx: TermContext) => ctx.locate('role:menuitem').evaluate((el) => el.localName)],
    ['boundingBox', (ctx: TermContext) => ctx.locate('role:menuitem').boundingBox()],
  ])('%s rejects saying how many, and marks nothing', async (_name, call) => {
    await page.setContent(MENU);
    await expect(call(ctx)).rejects.toThrow(MESSAGE);
    expect(host.located).toEqual([]);
  });

  it('says how many for a tag reference too', async () => {
    await page.setContent('<ui-a></ui-a><ui-a></ui-a>');
    await expect(ctx.locate('ui-a').isVisible()).rejects.toThrow('ui-a matches 2 elements; a reference must match one');
  });

  it('the substring of a name does not count with an exact name', async () => {
    await page.setContent(MENU);
    // `First` would match `First one` too without `exact`.
    expect(await ctx.locate('role:menuitem/"First"').isVisible()).toBe(true);
  });
});

describe('ctx.locate: no element', () => {
  it('a checked call runs without marking', async () => {
    await page.setContent(MENU);
    expect(await ctx.locate('ui-none').isVisible()).toBe(false);
    expect(host.located).toEqual([]);
  });

  it('count() gives 0 and does not throw', async () => {
    await page.setContent(MENU);
    expect(await ctx.locate('ui-none').count()).toBe(0);
    expect(host.located).toEqual([]);
  });
});

describe('ctx.locate: free calls neither count nor mark', () => {
  it('count, all, evaluateAll and allTextContents speak of all the matches', async () => {
    await page.setContent(MENU);
    const items = ctx.locate('role:menuitem');
    expect(await items.count()).toBe(3);
    expect(await items.all()).toHaveLength(3);
    expect(await items.evaluateAll((els) => els.length)).toBe(3);
    expect(await items.allTextContents()).toEqual(['First', 'First one', 'Second']);
    expect(host.located).toEqual([]);
  });

  it('first, nth, locator and getByRole build another locator, unguarded', async () => {
    await page.setContent(MENU);
    const items = ctx.locate('role:menuitem');
    expect(await items.first().textContent()).toBe('First');
    expect(await items.nth(2).textContent()).toBe('Second');
    const menu = ctx.locate('ui-menu');
    expect(await menu.locator('li').count()).toBe(3);
    expect(await menu.getByRole('menuitem', { name: 'Second' }).textContent()).toBe('Second');
    expect(host.located).toEqual([]);
  });

  it("Playwright's own properties and the language's symbols pass through as they are", async () => {
    await page.setContent(MENU);
    const raw = page.locator('ui-menu');
    const guarded = ctx.locate('ui-menu');
    const privates = Object.getOwnPropertyNames(Object.getPrototypeOf(raw)).filter(
      (key) => key.startsWith('_') && typeof Reflect.get(raw, key) === 'function',
    );
    expect(privates.length).toBeGreaterThan(0);
    for (const key of privates) expect(Reflect.get(guarded, key)).toBe(Reflect.get(raw, key));

    const symbol = Symbol('probe');
    const probe = (): string => 'probe';
    Reflect.set(guarded, symbol, probe);
    expect(Reflect.get(guarded, symbol)).toBe(probe);
    expect(host.located).toEqual([]);
  });

  it('a value that is not a function is returned as is', async () => {
    await page.setContent(MENU);
    const guarded = ctx.locate('ui-menu');
    expect(guarded.page()).toBe(page);
    expect(String(guarded)).toBe(String(page.locator('ui-menu')));
    expect(Reflect.get(guarded, Symbol.iterator)).toBeUndefined();
  });
});

describe('ctx.locate: a field named by a label of the page, in a browser with no bridge', () => {
  const FIELDS = '<input data-fudic-named="Phone (home)"><input aria-label="Email"><button data-fudic-named="Phone (home)">x</button>';

  it('is found by that name, whole or in part, and by its role', async () => {
    const browserType = () => ({ name: () => 'firefox' });
    Object.assign(page.context(), { browser: () => ({ browserType }) });
    await page.setContent(FIELDS);
    for (const [ref, count] of [['role:textbox/"Phone (home)"', 1], ['role:textbox/~"phone"', 1], ['role:textbox/"Phone"', 0], ['role:textbox/"Email"', 1]] as const) {
      expect(await ctx.locate(ref).count(), ref).toBe(count);
    }
  });

  it('with the bridge, the browser says it and nothing else is looked at', async () => {
    await page.setContent(FIELDS);
    expect(await ctx.locate('role:textbox/"Phone (home)"').count()).toBe(0);
  });
});
