import { describe, expect, test } from 'vitest';
import { settled, track } from '../src/pending.js';

describe('defining a tag upgrades its instances in place', () => {
  test('the same element, of its class, with its shadow root and its fields', () => {
    class Kept extends HTMLElement {
      #mark = 'stamped';
      mark(): string {
        return this.#mark;
      }
    }
    const holder = document.createElement('div');
    document.body.append(holder);
    holder.innerHTML = '<x-kept></x-kept>';
    const el = holder.firstElementChild!;
    el.attachShadow({ mode: 'open' }).innerHTML = '<p>painted</p>';
    customElements.define('x-kept', Kept);
    expect(holder.firstElementChild).toBe(el);
    expect(el).toBeInstanceOf(Kept);
    expect((el as Kept).mark()).toBe('stamped');
    expect(el.shadowRoot!.innerHTML).toBe('<p>painted</p>');
  });

  test('inside a shadow root as well', () => {
    class Inner extends HTMLElement {}
    const host = document.createElement('div');
    document.body.append(host);
    host.attachShadow({ mode: 'open' }).innerHTML = '<x-inner></x-inner>';
    const el = host.shadowRoot!.firstElementChild!;
    customElements.define('x-inner', Inner);
    expect(host.shadowRoot!.firstElementChild).toBe(el);
    expect(el).toBeInstanceOf(Inner);
  });

  test('upgrade() does what a browser does: an element of a tag defined by then, in place, and its own below', () => {
    class Late extends HTMLElement {
      readonly late = true;
    }
    // A template parsed before the tag was defined: happy-dom's clones of it are plain elements.
    const template = document.createElement('template');
    template.innerHTML = '<x-late><x-late></x-late></x-late><x-late></x-late>';
    customElements.define('x-late', Late);
    const clone = (): DocumentFragment => document.importNode(template.content, true);
    const first = clone();
    const el = first.firstElementChild!;
    expect(el).not.toBeInstanceOf(Late);
    customElements.upgrade(el);
    expect(el).toBeInstanceOf(Late);
    expect(el.firstElementChild).toBeInstanceOf(Late);
    // A fragment is walked too, and one already upgraded is left as it is.
    const second = clone();
    const loose = second.lastElementChild!;
    second.append(el);
    customElements.upgrade(second);
    expect(loose).toBeInstanceOf(Late);
    expect((el as Late).late).toBe(true);
    // What holds no element, and what has no definition, upgrade nothing.
    customElements.upgrade(document.createTextNode('t'));
    const unknown = document.createElement('x-nobody');
    customElements.upgrade(unknown);
    expect(Object.getPrototypeOf(unknown)).toBe(HTMLElement.prototype);
  });

  test('a whenDefined still resolves', async () => {
    const defined = customElements.whenDefined('x-awaited');
    customElements.define('x-awaited', class extends HTMLElement {});
    await defined;
    expect(customElements.get('x-awaited')).toBeDefined();
  });
});

// Finding 148: each locale compiles its own module of a component, and both define its tag.
describe('a page of each locale sees the definitions of its locale', () => {
  test('another locale\'s goes before the page is parsed, and comes back with a page of its own', async () => {
    const { enterLocale } = await import('../src/upgrade.js');
    class Es extends HTMLElement {}
    class En extends HTMLElement {}
    class Shared extends HTMLElement {}
    try {
      enterLocale('es', ['x-lang']);
      customElements.define('x-lang', Es);
      customElements.define('x-shared', Shared);
      // The same locale defining it again is a mistake, and happy-dom says so as a browser does.
      expect(() => customElements.define('x-lang', class extends HTMLElement {})).toThrow('has already been used');

      enterLocale('en', ['x-lang']);
      expect(customElements.get('x-lang')).toBeUndefined();
      // A tag no page lists — a library's — stays.
      expect(customElements.get('x-shared')).toBe(Shared);
      document.body.innerHTML = '<x-lang></x-lang>';
      const el = document.body.firstElementChild!;
      expect(Object.getPrototypeOf(el)).toBe(HTMLElement.prototype);
      customElements.define('x-lang', En);
      expect(el).toBeInstanceOf(En);

      enterLocale('es', ['x-lang']);
      expect(customElements.get('x-lang')).toBe(Es);
      enterLocale('es', ['x-lang']);
      expect(customElements.get('x-lang')).toBe(Es);
      // A locale that never defined it leaves it undefined; the next one that did puts its own back.
      enterLocale('fr', ['x-lang']);
      expect(customElements.get('x-lang')).toBeUndefined();
      enterLocale('en', ['x-lang']);
      expect(customElements.get('x-lang')).toBe(En);
    } finally {
      enterLocale(undefined, []);
    }
  });
});

describe('settled', () => {
  test('waits for what is tracked, whichever way it ends', async () => {
    const order: string[] = [];
    void track(Promise.resolve().then(() => order.push('resolved')));
    track(Promise.reject(new Error('failed'))).catch(() => order.push('rejected'));
    await settled();
    expect(order.sort()).toEqual(['rejected', 'resolved']);
  });

  test('and for what that work tracks in turn', async () => {
    let done = false;
    void track(
      Promise.resolve().then(() => {
        void track(
          Promise.resolve().then(() => {
            done = true;
          }),
        );
      }),
    );
    await settled();
    expect(done).toBe(true);
  });
});

describe('the guard over happy-dom', () => {
  test('a registry without the internals it was written for fails loudly', async () => {
    const { HAPPY_DOM, upgradeInPlaceOnDefine } = await import('../src/upgrade.js');
    expect(() => upgradeInPlaceOnDefine({} as CustomElementRegistry)).toThrow(
      `through happy-dom ${HAPPY_DOM}'s registry, and this happy-dom keeps no callbacks list there`,
    );
    const odd = { [Symbol('callbacks')]: [] } as unknown as CustomElementRegistry;
    expect(() => upgradeInPlaceOnDefine(odd)).toThrow(`install happy-dom ${HAPPY_DOM}`);
  });
});
