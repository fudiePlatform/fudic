/**
 * SDD-93 §3.5 and §4.5: the runtime installs in two halves. When `main` runs it only listens;
 * the rest is its own piece (`start.ts`), asked for once the browser is idle, unless a gesture
 * on a component gets there first.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { browserDom } from '@fudic/dom';
import { installHydration, listenOn, type HydrationOptions } from './_install.js';
import { READY_EVENT, startHydration } from '../../src/hydrate/start.js';
import type { PartBlock } from '../../src/hydrate/maps.js';
import type { PartsOptions } from '../../src/hydrate/parts.js';
import { signal } from '../../src/signal.js';
import { host, publish, TestRegistry } from './_page.js';

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function click(target: EventTarget): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(event);
  return event;
}

/** An idle the test opens by hand: `start` runs the second half when the test says. */
function heldIdle(): { readonly idle: (start: () => void) => void; readonly open: () => void } {
  let pending: (() => void) | null = null;
  return {
    idle: (start) => {
      pending = start;
    },
    open: () => {
      pending?.();
    },
  };
}

/** Parts the test feeds by hand, before or after the idle. */
function fedParts(): {
  readonly parts: (options: PartsOptions) => Promise<void>;
  readonly feed: (block: PartBlock) => void;
  readonly finish: () => void;
} {
  let onPart: PartsOptions['onPart'] | null = null;
  let finish = (): void => {};
  return {
    parts: (options) => {
      onPart = options.onPart;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    },
    feed: (block) => onPart?.(block, 0),
    finish: () => {
      finish();
    },
  };
}

let app: HTMLElement;

interface Run {
  readonly trace: string[];
  readonly asked: string[];
  /** How many times the second half was asked for: what downloads `core/start`. */
  readonly starts: number;
  readonly ready: number;
  readonly started: Promise<unknown>;
}

/**
 * The runtime over the document as it stands, with a fake network that records what it was
 * asked for and a chunk per tag whose shadow listens to `click`, so a replay is observable.
 */
function run(options: Partial<HydrationOptions> = {}, hold?: { tag: string; until: Promise<void> }): Run {
  const trace: string[] = [];
  const asked: string[] = [];
  let starts = 0;
  let ready = 0;
  document.addEventListener(READY_EVENT, () => {
    ready += 1;
  });
  const registry = new TestRegistry();
  const { started } = installHydration({
    root: app,
    document,
    registry,
    importDeferred: async () => ({ dom: browserDom, signal }),
    importStart: async () => {
      starts += 1;
      return startHydration;
    },
    resolveChunk: (tag) => {
      asked.push(tag);
      return tag;
    },
    importModule: async (tag) => {
      if (hold !== undefined && hold.tag === tag) await hold.until;
      trace.push(`define:${tag}`);
      registry.define(
        tag,
        class extends HTMLElement {
          h(props: readonly unknown[]): void {
            trace.push(`h:${tag}#${this.getAttribute('data-fud-id')}:${JSON.stringify(props)}`);
            this.shadowRoot?.addEventListener('click', () => {
              trace.push(`handler:${tag}`);
            });
          }
        },
      );
    },
    ...options,
  });
  return {
    trace,
    asked,
    get starts(): number {
      return starts;
    },
    get ready(): number {
      return ready;
    },
    started,
  };
}

beforeEach(() => {
  publish();
  app = document.createElement('div');
  document.body.appendChild(app);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the first half: listening, and nothing else', () => {
  it('criterion 15: before the idle the rest is not asked for, no block is read and nothing observed', async () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor() {
          throw new Error('nothing is observed before the idle');
        }
      },
    );
    const { idle } = heldIdle();
    const r = run({ idle, warm: { warm: () => undefined } });
    publish({ eager: ['ins-eager'], state: [[0, 1], ['E']] });
    host('ins-eager', 0);
    await settle();

    expect(r.starts).toBe(0);
    expect(r.asked).toEqual([]);
    expect(r.trace).toEqual([]);
    expect(r.ready).toBe(0);
  });

  it('at the idle it asks for the rest once, reads the blocks, raises what comes up at load and announces itself', async () => {
    const { idle, open } = heldIdle();
    const r = run({ idle });
    // Published after install and before the idle: the second half is the one that reads them.
    publish({ eager: ['ins-eager'], state: [[0, 1], ['E']] });
    host('ins-eager', 0);
    await settle();
    expect(r.trace).toEqual([]);

    open();
    await r.started;
    await settle();
    expect(r.starts).toBe(1);
    expect(r.ready).toBe(1);
    expect(r.trace).toEqual(['define:ins-eager', 'h:ins-eager#0:["E"]']);
  });

  it('the viewport observer starts at the idle and not before', async () => {
    let observers = 0;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor() {
          observers += 1;
        }
        observe(): void {
          // never intersects here
        }
        unobserve(): void {
          // nothing observed
        }
      },
    );
    host('ins-warm', 0, app);
    const { idle, open } = heldIdle();
    const r = run({ idle, warm: { warm: () => undefined } });
    await settle();
    expect(observers).toBe(0);
    open();
    await r.started;
    expect(observers).toBe(1);
  });

  it('`started` settles once the rest is up, and hands back its cells', async () => {
    const { idle, open } = heldIdle();
    const r = run({ idle });
    let up = false;
    void r.started.then(() => {
      up = true;
    });
    await settle();
    expect(up).toBe(false);
    open();
    const { cells } = (await r.started) as { cells: unknown };
    expect(cells).toBeDefined();
  });
});

describe('a gesture before the idle', () => {
  it('criterion 16: on a component it asks for the rest, hydrates the component and the handler hears it once', async () => {
    publish({ state: [[0, 1], ['C']] });
    app = document.createElement('div');
    document.body.appendChild(app);
    const el = host('ins-cold', 0, app);
    const button = document.createElement('button');
    el.shadowRoot!.appendChild(button);
    const { idle, open } = heldIdle();
    const r = run({ idle });

    const first = click(button);
    // Held: the component is not there to see it yet.
    expect(first.defaultPrevented).toBe(true);
    await r.started;
    await settle();
    expect(r.starts).toBe(1);
    expect(r.ready).toBe(1);
    expect(r.trace).toEqual(['define:ins-cold', 'h:ins-cold#0:["C"]', 'handler:ins-cold']);

    // The idle that comes later finds the work done: it asks for nothing a second time.
    open();
    await settle();
    expect(r.starts).toBe(1);
    expect(r.ready).toBe(1);
    expect(r.trace.filter((t) => t.startsWith('handler:'))).toHaveLength(1);
  });

  it('a gesture on no component is left alone and asks for nothing', async () => {
    const outside = document.createElement('button');
    app.appendChild(outside);
    const { idle } = heldIdle();
    const r = run({ idle });
    expect(click(outside).defaultPrevented).toBe(false);
    await settle();
    expect(r.starts).toBe(0);
  });

  it('once the rest is up, a gesture goes straight to its capturer', async () => {
    publish({ state: [[0, 1], ['C']] });
    app = document.createElement('div');
    document.body.appendChild(app);
    const el = host('ins-late', 0, app);
    const button = document.createElement('button');
    el.shadowRoot!.appendChild(button);
    const { idle, open } = heldIdle();
    const r = run({ idle });
    open();
    await r.started;
    click(button);
    await settle();
    expect(r.trace).toEqual(['define:ins-late', 'h:ins-late#0:["C"]', 'handler:ins-late']);
  });

  it('an event with no path is not a gesture on anything', async () => {
    const { idle } = heldIdle();
    const r = run({ idle });
    const bare = new Event('click');
    Object.defineProperty(bare, 'composedPath', { value: () => [] });
    app.dispatchEvent(bare);
    await settle();
    expect(r.starts).toBe(0);
  });
});

describe('the parts of a page that arrive before the idle', () => {
  it('criterion 17: a part that arrived before the idle is absorbed at it, with the same rules', async () => {
    const { idle, open } = heldIdle();
    const fed = fedParts();
    const r = run({ idle, parts: fed.parts });
    host('ins-late', 0, app);
    fed.feed({ eager: ['ins-late'], state: [0, [0, 1], ['L']] });
    fed.finish();
    await settle();
    expect(r.trace).toEqual([]);

    open();
    await r.started;
    await settle();
    expect(r.trace).toEqual(['define:ins-late', 'h:ins-late#0:["L"]']);
  });

  it('a part before the idle and the last one after it: absorbed at the idle, then at arrival', async () => {
    const { idle, open } = heldIdle();
    const fed = fedParts();
    const r = run({ idle, parts: fed.parts });
    host('ins-one', 0, app);
    fed.feed({ eager: ['ins-one'], state: [0, [0, 1], ['1']] });
    open();
    await r.started;
    await settle();
    expect(r.trace).toEqual(['define:ins-one', 'h:ins-one#0:["1"]']);

    // After the idle, a part comes up as it arrives, as it always did.
    host('ins-two', 1, app);
    fed.feed({ eager: ['ins-two'], state: [1, [0, 1], ['2']] });
    await settle();
    expect(r.trace).toContain('h:ins-two#1:["2"]');
    fed.finish();
    await settle();
  });
});

describe('a form sent before what comes up at load is up (criterion 18)', () => {
  /** A document form with a submit button, its `requestSubmit` recorded. */
  function form(): { form: HTMLFormElement; button: HTMLButtonElement; resent: (HTMLElement | undefined)[] } {
    const f = document.createElement('form');
    const button = document.createElement('button');
    button.type = 'submit';
    f.appendChild(button);
    app.appendChild(f);
    const resent: (HTMLElement | undefined)[] = [];
    f.requestSubmit = (submitter?: HTMLElement | null): void => {
      resent.push(submitter ?? undefined);
    };
    return { form: f, button, resent };
  }

  function submit(target: HTMLFormElement, submitter: HTMLElement | null): Event {
    const event = new Event('submit', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'submitter', { value: submitter });
    target.dispatchEvent(event);
    return event;
  }

  it('before the rest is up a send waits for it and for its control, and goes again with its submitter', async () => {
    publish({ eager: ['ins-control'], state: [[0, 1], ['V']] });
    app = document.createElement('div');
    document.body.appendChild(app);
    host('ins-control', 0, app);
    const { form: f, button, resent } = form();
    let release!: () => void;
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { idle } = heldIdle();
    const r = run({ idle }, { tag: 'ins-control', until });

    const event = submit(f, button);
    expect(event.defaultPrevented).toBe(true);
    await r.started;
    await settle();
    expect(resent).toEqual([]);

    release();
    await settle();
    expect(r.trace).toEqual(['define:ins-control', 'h:ins-control#0:["V"]']);
    expect(resent).toEqual([button]);

    // Once it is up, a send goes through untouched.
    expect(submit(f, button).defaultPrevented).toBe(false);
  });

  it('a send before the rest is up, on a page with nothing to raise, goes again at once, with no submitter', async () => {
    const { form: f, resent } = form();
    const { idle } = heldIdle();
    const r = run({ idle });
    expect(submit(f, null).defaultPrevented).toBe(true);
    await r.started;
    await settle();
    expect(resent).toEqual([undefined]);
  });

  it('once the rest is up with nothing coming up, a send is not touched', async () => {
    const { form: f, button, resent } = form();
    const { idle, open } = heldIdle();
    const r = run({ idle });
    open();
    await r.started;
    await settle();
    expect(submit(f, button).defaultPrevented).toBe(false);
    expect(resent).toEqual([]);
  });

  it('once the rest is up, a send while the control is coming up waits for it', async () => {
    publish({ eager: ['ins-control'], state: [[0, 1], ['V']] });
    app = document.createElement('div');
    document.body.appendChild(app);
    host('ins-control', 0, app);
    const { form: f, button, resent } = form();
    let release!: () => void;
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { idle, open } = heldIdle();
    const r = run({ idle }, { tag: 'ins-control', until });
    open();
    await r.started;
    expect(submit(f, button).defaultPrevented).toBe(true);
    release();
    await settle();
    expect(resent).toEqual([button]);
  });

  it('a control that fails to come up still lets the form go, and its error is not swallowed', async () => {
    publish({ eager: ['ins-broken'], state: [[0, 1], ['X']] });
    app = document.createElement('div');
    document.body.appendChild(app);
    host('ins-broken', 0, app);
    const { form: f, button, resent } = form();
    // The rejection is the runtime's to report: caught here so it is asserted, not lost.
    const vitestListeners = process.listeners('unhandledRejection');
    process.removeAllListeners('unhandledRejection');
    const unhandled: unknown[] = [];
    process.on('unhandledRejection', (reason) => unhandled.push(reason));
    try {
      const { idle } = heldIdle();
      const r = run({
        idle,
        importModule: async () => {
          throw new Error('the chunk did not load');
        },
      });
      expect(submit(f, button).defaultPrevented).toBe(true);
      await r.started;
      await settle();
      expect(resent).toEqual([button]);
      expect(unhandled.map((e) => (e as Error).message)).toContain('the chunk did not load');
    } finally {
      process.removeAllListeners('unhandledRejection');
      for (const listener of vitestListeners) process.on('unhandledRejection', listener);
    }
  });
});

describe('an Enter before the button that sends the form is there', () => {
  /** A form of two fields whose button comes with the code of `ins-send`, which the test holds. */
  function form(parent: ParentNode): { field: HTMLInputElement; sent: () => number; arrive: () => void } {
    const f = document.createElement('form');
    f.innerHTML = '<input name="name"><input name="email">';
    let sent = 0;
    parent.appendChild(f);
    return {
      field: f.querySelector('input')!,
      sent: () => sent,
      arrive: () => {
        const button = document.createElement('button');
        button.type = 'submit';
        button.addEventListener('click', (event) => {
          event.preventDefault();
          sent += 1;
        });
        f.appendChild(button);
      },
    };
  }

  function held(): { readonly until: Promise<void>; readonly release: () => void } {
    let release!: () => void;
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { until, release };
  }

  function enter(field: HTMLInputElement): void {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, composed: true }));
  }

  it.each(['before', 'after'] as const)('in a form of the page, %s the rest is up', async (moment) => {
    publish({ eager: ['ins-send'], state: [[0, 1], ['V']] });
    app = document.createElement('div');
    document.body.appendChild(app);
    host('ins-send', 0, app);
    const { field, sent, arrive } = form(app);
    const { until, release } = held();
    const { idle, open } = heldIdle();
    const r = run({ idle }, { tag: 'ins-send', until });
    if (moment === 'after') {
      open();
      await r.started;
    }
    enter(field);
    await settle();
    expect(sent()).toBe(0);
    arrive();
    release();
    await settle();
    expect(sent()).toBe(1);
  });

  it('in a form inside a component', async () => {
    publish({ eager: ['ins-send'], state: [[0, 1, 2], ['F', 'V']], tree: { 'ins-form': ['ins-send'] } });
    app = document.createElement('div');
    document.body.appendChild(app);
    const owner = host('ins-form', 0, app);
    host('ins-send', 1, owner.shadowRoot!);
    const { field, sent, arrive } = form(owner.shadowRoot!);
    const { until, release } = held();
    const { idle } = heldIdle();
    run({ idle }, { tag: 'ins-send', until });
    enter(field);
    await settle();
    expect(sent()).toBe(0);
    arrive();
    release();
    await settle();
    expect(sent()).toBe(1);
  });
});

describe('the defaults', () => {
  it('the idle is requestIdleCallback with no timeout', async () => {
    const calls: unknown[][] = [];
    vi.stubGlobal('requestIdleCallback', (...args: unknown[]) => {
      calls.push(args);
      return 1;
    });
    const r = run({});
    expect(calls).toHaveLength(1);
    // No options: no timeout that would run it before the browser is idle.
    expect(calls[0]).toHaveLength(1);
    expect(r.starts).toBe(0);
    (calls[0]![0] as () => void)();
    await r.started;
    expect(r.ready).toBe(1);
  });

  it('the idle is a setTimeout of 0 where there is no requestIdleCallback', async () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    const r = run({});
    expect(r.starts).toBe(0);
    await r.started;
    expect(r.ready).toBe(1);
  });

  it('the rest is fetched with import(), as a piece of its own', async () => {
    const { idle, open } = heldIdle();
    const { started } = installHydration({
      root: app,
      document,
      registry: new TestRegistry(),
      resolveChunk: (tag) => tag,
      idle,
    });
    open();
    const { cells } = await started;
    expect(cells).toBeDefined();
  });
});

describe('a field used while the page loads', () => {
  /** A component that listens to its field, and what it heard. */
  function field(): { readonly input: HTMLInputElement; readonly heard: string[]; readonly importModule: (tag: string) => Promise<void>; readonly registry: TestRegistry } {
    const heard: string[] = [];
    const registry = new TestRegistry();
    const input = document.createElement('input');
    host('x-day', 1, app).shadowRoot!.append(input);
    return {
      input,
      heard,
      registry,
      importModule: async (tag) => {
        registry.define(
          tag,
          class extends HTMLElement {
            h(): void {
              for (const type of ['input', 'change']) input.addEventListener(type, () => heard.push(`${type} ${input.value}`));
            }
          },
        );
      },
    };
  }

  function type(input: HTMLInputElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  it('before the runtime arrives, is heard once its component is up', async () => {
    listenOn(app);
    const { input, heard, ...rest } = field();
    type(input, 'a');
    run(rest);
    await settle();
    expect(heard).toEqual(['input a', 'change a']);
  });

  it('while the second half is on its way, is heard once', async () => {
    const { input, heard, ...rest } = field();
    run({ ...rest, idle: () => undefined });
    type(input, 'b');
    await settle();
    expect(heard).toEqual(['input b', 'change b']);
    type(input, 'c');
    expect(heard).toEqual(['input b', 'change b', 'input c', 'change c']);
  });

  it('a change that comes later is the browser’s own', async () => {
    const { input, heard, ...rest } = field();
    run({ ...rest, idle: () => undefined });
    input.value = 'd';
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await settle();
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(heard).toEqual(['input d', 'change d']);
  });
});

it('a button pressed before the runtime arrives is pressed once, when its component is up', async () => {
  listenOn(app);
  publish({ state: [[0, 1], ['C']] });
  document.body.appendChild(app);
  const button = document.createElement('button');
  host('ins-early', 0, app).shadowRoot!.appendChild(button);
  expect(click(button).defaultPrevented).toBe(true);
  const { trace } = run();
  await settle();
  expect(trace.filter((line) => line === 'handler:ins-early')).toHaveLength(1);
});
