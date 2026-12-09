import { describe, expect, test } from 'vitest';
import { HYDRATED_EVENT, signal } from '@fudic/core';
import { mount, renderToHtml } from '../src/index.js';
import * as XCounter from './fixtures/x-counter.fud';
import * as XGreeting from './fixtures/x-greeting.fud';
import * as XLabel from './fixtures/x-label.fud';
import * as XMeter from './fixtures/x-meter.fud';
import * as XShelf from './fixtures/x-shelf.fud';
import { Basket } from './fixtures/basket';
import fixtures from './fixtures/x-greeting.fixture';
import { GREETING } from './fixtures/greeting';
import * as XInjected from './fixtures/x-injected.fud';
import * as XOwner from './fixtures/x-owner.fud';
import * as XPair from './fixtures/x-pair.fud';
import * as XSlotted from './fixtures/x-slotted.fud';

/** The tags that report `fud:hydrated` from now on. */
function hydrations(): string[] {
  const tags: string[] = [];
  document.addEventListener(HYDRATED_EVENT, (e) => tags.push((e as CustomEvent<{ tag: string }>).detail.tag));
  return tags;
}

describe('criterion 3: an N1 component', () => {
  test('mounts with its root and the text of its props', async () => {
    const t = await mount(XGreeting, { props: { name: 'Ana' } });
    expect(t.host.localName).toBe('x-greeting');
    expect(t.root).toBe(t.host.shadowRoot);
    expect(t.root.querySelector('p')!.textContent).toBe('Hello, Ana');
  });

  test('the HTML is the server’s: its sheet is adopted, and its page is the document', async () => {
    const t = await mount(XGreeting);
    expect(t.root.adoptedStyleSheets).toHaveLength(1);
    expect(t.root.querySelector('p')!.textContent).toBe('Hello, nobody');
    // This package has no `fudic.json`: an app without `locales` is DEFAULT_LOCALE (SDD-71 §3.1).
    expect(document.documentElement.lang).toBe('en');
  });
});

describe('criterion 4: an N3 component', () => {
  test('the first click on a host nobody hydrated raises it, and counts', async () => {
    const t = await mount(XCounter, { props: { start: 2 } });
    const hydrated = hydrations();
    t.root.querySelector('button')!.click();
    await t.settled();
    expect(hydrated).toEqual(['x-counter']);
    expect(t.root.querySelector('output')!.textContent).toBe('3');
  });
});

describe('criterion 5: props', () => {
  test('via client, t.props repaints what depends on the prop', async () => {
    const t = await mount(XLabel, { via: 'client', props: { label: 'one' } });
    await t.props({ label: 'two' });
    expect(t.root.querySelector('span')!.textContent).toBe('two');
  });

  test('a prop the component does not declare is the test’s mistake', async () => {
    await expect(mount(XLabel, { props: { nope: 1 } })).rejects.toThrow('<x-label> declares no prop "nope"');
    const t = await mount(XLabel, { via: 'client' });
    await expect(t.props({ nope: 1 } as never)).rejects.toThrow('<x-label> declares no prop "nope"');
  });
});

describe('criterion 7: a .fudspec fixture', () => {
  test('serves as props', async () => {
    const t = await mount(XGreeting, { props: fixtures.formal });
    expect(t.root.querySelector('p')!.className).toBe('formal');
    expect(t.root.querySelector('p')!.textContent).toBe('Hello, Sra. Ruiz');
  });
});

describe('a case of the fixture with $content (finding 120)', () => {
  test.each(['ssr', 'client'] as const)('via %s: its children go inside the host, each to its slot', async (via) => {
    const t = await mount(XSlotted, { via, props: { $content: '<time slot="meta">May 2026</time><em>body</em>' } });
    const [meta, rest] = [...t.root.querySelectorAll('slot')];
    expect(meta!.assignedElements().map((e) => e.textContent)).toEqual(['May 2026']);
    expect(rest!.assignedElements().map((e) => e.tagName)).toEqual(['EM']);
  });
});

describe('criterion 8: providers', () => {
  const fake = [{ provide: GREETING, use: () => 'from the fake' }];

  test('take the place of a service the component injects', async () => {
    const t = await mount(XInjected, { via: 'client', providers: fake });
    expect(t.root.querySelector('p')!.textContent).toBe('from the fake');
  });

  test('without them, the real one answers', async () => {
    const t = await mount(XInjected, { via: 'client' });
    expect(t.root.querySelector('p')!.textContent).toBe('from the real service');
  });

  test('via ssr, the page’s tree stands with them before the first chunk is raised', async () => {
    const t = await mount(XOwner, { providers: fake });
    // The map was read into memory and removed from the DOM (SDD-70 §4.4).
    expect(document.getElementById('fud-ioc')).toBeNull();
    const child = t.root.querySelector('x-injected')!;
    expect(child.shadowRoot!.querySelector('p')!.textContent).toBe('from the owner');
    child.shadowRoot!.querySelector('button')!.click();
    await t.settled();
    expect(child.shadowRoot!.querySelector('button')!.textContent).toBe('1');
  });
});

describe('via client', () => {
  test('creates the element as a parent does, with its props in order', async () => {
    const t = await mount(XCounter, { via: 'client', props: { start: 5 } });
    expect(t.host.parentElement).toBe(document.body);
    expect(t.root.querySelector('output')!.textContent).toBe('5');
    t.root.querySelector('button')!.click();
    await t.settled();
    expect(t.root.querySelector('output')!.textContent).toBe('6');
  });

  test('a required Signal prop and a callback, handed as they are (finding 70)', async () => {
    const value = signal(2);
    const resets: number[] = [];
    const t = await mount(XMeter, { via: 'client', props: { value, onReset: () => resets.push(value()) } });
    expect(t.query('p')).toHaveTextContent('2 and 4');
    value.set(3);
    await t.settled();
    expect(t.query('p')).toHaveTextContent('3 and 6');
    await t.click(t.getByRole('button', { name: 'Reset' }));
    expect([value(), resets]).toEqual([0, [0]]);
    expect(t.query('p')).toHaveTextContent('0 and 0');
    // A new callback, as a parent would hand it.
    await t.props({ onReset: () => resets.push(-1) });
    await t.click(t.getByRole('button', { name: 'Reset' }));
    expect(resets).toEqual([0, -1]);
  });

  test('a required prop left out is the test’s mistake, named before anything is painted (finding 140)', async () => {
    await expect(mount(XMeter, { via: 'client' })).rejects.toThrow('mount(<x-meter>) needs the props "value", "onReset": pass them in props');
    await expect(mount(XMeter, { via: 'client', props: { value: signal(1) } })).rejects.toThrow('mount(<x-meter>) needs the prop "onReset": pass it in props');
    await expect(renderToHtml(XMeter)).rejects.toThrow('needs the props "value", "onReset"');
  });

  test('takes a prop that is not JSON', async () => {
    const label = { toString: () => 'object' };
    const t = await mount(XLabel, { via: 'client', props: { label } });
    expect(t.root.querySelector('span')!.textContent).toBe('object');
  });

  test('an N1 component comes up the same way', async () => {
    const t = await mount(XGreeting, { via: 'client', props: { name: 'Eva' } });
    expect(t.root.querySelector('p')!.textContent).toBe('Hello, Eva');
  });
});

describe('via ssr', () => {
  test('a prop that is not JSON is named in the error', async () => {
    await expect(mount(XLabel, { props: { label: new Map([[1, 2]]) } })).rejects.toThrow(
      `mount(<x-label>): prop "label" is not JSON, and via 'ssr' renders it on the server — mount it with via: 'client'`,
    );
    await expect(mount(XLabel, { props: { label: undefined } })).rejects.toThrow('prop "label" is not JSON');
  });

  test('a Date survives, at any depth: the hydration state marks it (SDD-61 §4.4)', async () => {
    const at = new Date(0);
    await expect(renderToHtml(XLabel, { props: { label: at } })).resolves.toContain('<x-label');
    await expect(renderToHtml(XLabel, { props: { label: [{ at }] } })).resolves.toContain('<x-label');
    // An object with a field named `$d` among others is data, and stays what it was.
    await expect(renderToHtml(XLabel, { props: { label: { $d: 1, n: 2 } } })).resolves.toContain('<x-label');
  });

  test('the same page twice is written once', async () => {
    const a = await mount(XGreeting, { props: { name: 'twice' } });
    const b = await mount(XGreeting, { props: { name: 'twice' } });
    expect(a.host).not.toBe(b.host);
    expect(b.root.querySelector('p')!.textContent).toBe('Hello, twice');
  });
});

describe('the page', () => {
  test('lives at http://localhost/ by default, or at the url it is given', async () => {
    await mount(XGreeting);
    expect(location.href).toBe('http://localhost/');
    await mount(XGreeting, { url: '/usuarios?page=2' });
    expect(location.href).toBe('http://localhost/usuarios?page=2');
  });

  test('unmount takes the component out', async () => {
    const t = await mount(XGreeting);
    t.unmount();
    expect(t.host.isConnected).toBe(false);
  });
});

describe('a page with two instances of one tag', () => {
  test('the first gesture raises both; the second one finds its tag already up', async () => {
    const t = await mount(XPair);
    const [first, second] = [...t.root.querySelectorAll('x-counter')].map((c) => c.shadowRoot!);
    first!.querySelector('button')!.click();
    await t.settled();
    second!.querySelector('button')!.click();
    await t.settled();
    expect(first!.querySelector('output')!.textContent).toBe('11');
    expect(second!.querySelector('output')!.textContent).toBe('21');
  });
});

describe('renderToHtml', () => {
  test('the page the server answers, with its props painted, and no DOM touched', async () => {
    const html = await renderToHtml(XGreeting, { props: { name: 'Ana' } });
    expect(html).toContain('Hello, Ana');
    expect(document.body.childElementCount).toBe(0);
    await expect(renderToHtml(XGreeting, { props: { name: () => 'x' } })).rejects.toThrow('prop "name" is not JSON');
  });
});

describe('a component that injects a service an ancestor provides (finding 86)', () => {
  for (const via of ['ssr', 'client'] as const) {
    test(`mounts alone via ${via}, with the service the test provides`, async () => {
      const basket = new Basket();
      const t = await mount(XShelf, { via, providers: [{ provide: Basket, use: () => basket }] });
      await t.click(t.getByRole('button', { name: 'Add' }));
      expect([basket.items, t.query('output')?.textContent]).toEqual([['tea'], '1']);
    });
  }
});
