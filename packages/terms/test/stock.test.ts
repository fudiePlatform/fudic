/**
 * The stock extension over real Chrome: the page it hands over, `act` through the host's settle,
 * `text` as a person sees it; plus `defineExtension` and `termsDir`.
 */

import { existsSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defineExtension, stock, termsDir, type BenchExtension, type TermContext } from '../src/index.js';
import { SERVICE_WORKER_PROBE } from '../src/service-worker.js';
import { fakeHost, launch, SPEC_DIR, type FakeHost } from './browser.js';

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

describe('stock', () => {
  it('hands over the host page itself', () => {
    expect(ctx.page).toBe(host.page);
  });

  it('hands over what the host knows of the criterion (SDD-82 §3.7), as the host answers it', async () => {
    host.record.url = 'http://127.0.0.1:1/usuarios';
    host.record.calls = [{ name: 'save', args: { id: 1 }, faked: true, status: 200 }];
    host.record.response = { status: 201, headers: { 'x-a': 'b' } };
    host.record.lastWhen = { requests: 3, downloads: ['a.csv'] };
    host.record.reloaded = true;
    host.record.paths = ['hola'];
    expect(ctx.url).toBe('http://127.0.0.1:1/usuarios');
    expect(ctx.resolve('hola.txt')).toBe(`${SPEC_DIR}/hola.txt`);
    expect(ctx.calls()).toBe(host.record.calls);
    expect(ctx.response()).toBe(host.record.response);
    expect(ctx.lastWhen()).toBe(host.record.lastWhen);
    expect(await ctx.reloaded()).toBe(true);
    expect(await ctx.paths()).toEqual(['hola']);
    await ctx.quiet();
    await ctx.clock(5, 'then');
    await ctx.advance(10);
    expect(host.told).toEqual(['quiet', 'clock 5 then', 'advance 10']);
  });

  it('ignores the ctx it receives: the base ctx is built from the host alone', async () => {
    const other = {
      page,
      locate: () => {
        throw new Error('not this one');
      },
      act: () => Promise.reject(new Error('not this one')),
      text: () => Promise.reject(new Error('not this one')),
    } as unknown as TermContext;
    const built = stock.context!(other, host);
    expect(built).not.toBe(other);
    await page.setContent('<ui-a>hi</ui-a>');
    expect(await built.text(built.locate('ui-a'))).toBe('hi');
  });

  it('its setup keeps the page\'s register() calls before any script of the page runs', async () => {
    const scripts: unknown[] = [];
    await stock.setup!({ addInitScript: async (script: unknown) => void scripts.push(script) } as never);
    expect(scripts).toEqual([SERVICE_WORKER_PROBE]);
  });
});

describe('ctx.act', () => {
  it('runs the gesture through the host settle and returns its result', async () => {
    await page.setContent('<button onclick="this.textContent = \'done\'">go</button>');
    const button = ctx.locate('button');
    const result = await ctx.act(button, async () => {
      await button.click();
      return 42;
    });
    expect(result).toBe(42);
    expect(host.settled).toHaveLength(1);
    expect(await ctx.text(button)).toBe('done');
  });

  it('hands settle the raw locator of a ctx.locate: what the host reads while waiting neither counts nor marks', async () => {
    await page.setContent('<button style="margin:0">go</button><button>other</button>');
    const button = ctx.locate('role:button/"go"');
    await ctx.act(button, async () => undefined);
    const raw = host.settled[0]!;
    expect(raw).not.toBe(button);
    expect(raw.toString()).toBe(button.toString());
    await raw.isVisible();
    expect(host.located).toEqual([]);
  });

  it('hands settle any other locator as it is', async () => {
    await page.setContent('<button>go</button>');
    const plain = page.locator('button');
    await ctx.act(plain, async () => undefined);
    expect(host.settled[0]).toBe(plain);
  });

  it('a gesture that rejects rejects act', async () => {
    await page.setContent('<button>go</button>');
    const button = ctx.locate('button');
    await expect(ctx.act(button, () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(host.settled).toHaveLength(1);
  });
});

describe('ctx.text', () => {
  it('enters shadow roots', async () => {
    await page.setContent(`
      <ui-card><template shadowrootmode="open"><h2>Title</h2><p>Body</p></template></ui-card>`);
    expect(await ctx.text(ctx.locate('ui-card'))).toBe('TitleBody');
  });

  it('puts in each slot what is assigned to it, the default slot included', async () => {
    await page.setContent(`
      <ui-card>
        <template shadowrootmode="open">[<slot name="icon"></slot>] <slot></slot></template>
        <span slot="icon">★</span>
        Hello
      </ui-card>`);
    expect(await ctx.text(ctx.locate('ui-card'))).toBe('[★] Hello');
  });

  it('a slot with nothing assigned shows its fallback content', async () => {
    await page.setContent(`
      <ui-card><template shadowrootmode="open"><slot name="icon">no icon</slot></template></ui-card>`);
    expect(await ctx.text(ctx.locate('ui-card'))).toBe('no icon');
  });

  it('skips style, script and template, and comments', async () => {
    await page.setContent(`
      <ui-card>
        <template shadowrootmode="open">
          <style>p { color: red }</style>
          <script>void 0</script>
          <template>hidden</template>
          <!-- a comment -->
          <p>shown</p>
        </template>
      </ui-card>`);
    expect(await ctx.text(ctx.locate('ui-card'))).toBe('shown');
  });

  it('collapses runs of white space and trims', async () => {
    await page.setContent('<p>  one \n\n\t two   three  </p>');
    expect(await ctx.text(ctx.locate('p'))).toBe('one two three');
  });

  it('a nested host is flattened too', async () => {
    await page.setContent(`
      <ui-outer>
        <template shadowrootmode="open">
          <ui-inner><template shadowrootmode="open">in <slot></slot></template>slotted</ui-inner>
        </template>
      </ui-outer>`);
    expect(await ctx.text(ctx.locate('ui-outer'))).toBe('in slotted');
  });

  it('marks the target, as any checked call', async () => {
    await page.setContent('<p style="margin:0">x</p>');
    await ctx.text(ctx.locate('p'));
    expect(host.located.map((l) => l.ref)).toEqual(['p']);
  });
});

describe('defineExtension', () => {
  it('returns the very extension it receives', () => {
    const extension: BenchExtension = { setup: async () => {} };
    expect(defineExtension(extension)).toBe(extension);
  });
});

describe('termsDir', () => {
  it('is absolute, exists, and has given/, when/ and then/', () => {
    const dir = termsDir();
    expect(isAbsolute(dir)).toBe(true);
    expect(statSync(dir).isDirectory()).toBe(true);
    for (const block of ['given', 'when', 'then']) expect(existsSync(join(dir, block))).toBe(true);
  });
});
