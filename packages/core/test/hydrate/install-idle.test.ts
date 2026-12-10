/**
 * SDD-93 §3.5 and §4.5: the runtime installs in two halves. When `main` runs it only listens;
 * everything else waits for the browser's idle, unless a gesture gets there first.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { browserDom } from '@fudic/dom';
import { installHydration, READY_EVENT, type HydrationOptions } from '../../src/hydrate/install.js';
import type { PartBlock } from '../../src/hydrate/maps.js';
import type { PartsOptions } from '../../src/hydrate/parts.js';
import { signal } from '../../src/signal.js';
import { host, publish, TestRegistry } from './_page.js';

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function click(target: EventTarget): void {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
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
  readonly ready: number;
}

/**
 * The runtime over the document as it stands, with a fake network that records what it was
 * asked for and a chunk per tag whose shadow listens to `click`, so a replay is observable.
 */
function run(options: Partial<HydrationOptions> = {}, hold?: { tag: string; until: Promise<void> }): Run {
  const trace: string[] = [];
  const asked: string[] = [];
  let ready = 0;
  document.addEventListener(READY_EVENT, () => {
    ready += 1;
  });
  const registry = new TestRegistry();
  installHydration({
    root: app,
    document,
    registry,
    importDeferred: async () => ({ dom: browserDom, signal }),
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
    get ready(): number {
      return ready;
    },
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
  it('criterion 15: before the idle no block is read, no chunk asked for and nothing observed', async () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor() {
          throw new Error('nothing is observed before the idle');
        }
      },
    );
    const { idle } = heldIdle();
    // The blocks are published AFTER install: had it read them, it would have read nothing.
    const r = run({ idle, warm: { warm: () => undefined } });
    publish({ eager: ['ins-eager'], state: [[0, 1], ['E']] });
    app = document.body;
    host('ins-eager', 0, app);
    await settle();

    expect(r.asked).toEqual([]);
    expect(r.trace).toEqual([]);
    expect(r.ready).toBe(0);
  });

  it('at the idle it reads the blocks, raises what comes up at load and announces itself', async () => {
    const { idle, open } = heldIdle();
    const r = run({ idle });
    // Published after install and before the idle: the second half is the one that reads them.
    publish({ eager: ['ins-eager'], state: [[0, 1], ['E']] });
    host('ins-eager', 0);
    await settle();
    expect(r.trace).toEqual([]);

    open();
    await settle();
    expect(r.ready).toBe(1);
    expect(r.trace).toEqual(['define:ins-eager', 'h:ins-eager#0:["E"]']);
  });

  it('the viewport observer starts at the idle and not before', () => {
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
    run({ idle, warm: { warm: () => undefined } });
    expect(observers).toBe(0);
    open();
    expect(observers).toBe(1);
  });
});

describe('a gesture before the idle', () => {
  it('criterion 16: runs the second half at once, hydrates the component and replays the click once', async () => {
    publish({ state: [[0, 1], ['C']] });
    app = document.createElement('div');
    document.body.appendChild(app);
    const el = host('ins-cold', 0, app);
    const button = document.createElement('button');
    el.shadowRoot!.appendChild(button);
    const { idle, open } = heldIdle();
    const r = run({ idle });

    click(button);
    await settle();
    expect(r.ready).toBe(1);
    expect(r.trace).toEqual(['define:ins-cold', 'h:ins-cold#0:["C"]', 'handler:ins-cold']);

    // The idle that comes later finds the work done: it does not start a second time.
    open();
    await settle();
    expect(r.ready).toBe(1);
    expect(r.trace.filter((t) => t.startsWith('handler:'))).toHaveLength(1);
  });

  it('reading the cells starts the second half too', () => {
    publish({ state: [[0, 1], ['C']] });
    const { idle } = heldIdle();
    let ready = 0;
    document.addEventListener(READY_EVENT, () => {
      ready += 1;
    });
    const hydration = installHydration({ root: app, document, registry: new TestRegistry(), resolveChunk: (t) => t, idle });
    expect(ready).toBe(0);
    expect(hydration.cells).toBeDefined();
    expect(ready).toBe(1);
    // And again, the same cells, not a second start.
    expect(hydration.cells).toBe(hydration.cells);
    expect(ready).toBe(1);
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
    const event = new Event('submit', { bubbles: true, cancelable: true }) as Event & { submitter: HTMLElement | null };
    Object.defineProperty(event, 'submitter', { value: submitter });
    target.dispatchEvent(event);
    return event;
  }

  it('waits for the control, and goes again with its submitter once it is up', async () => {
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

    // Before the idle: the send starts the runtime, and is held.
    const event = submit(f, button);
    expect(event.defaultPrevented).toBe(true);
    expect(resent).toEqual([]);

    release();
    await settle();
    expect(r.trace).toEqual(['define:ins-control', 'h:ins-control#0:["V"]']);
    expect(resent).toEqual([button]);

    // Once it is up, a send goes through untouched.
    expect(submit(f, button).defaultPrevented).toBe(false);
  });

  it('a send with no submitter goes again with none', async () => {
    publish({ eager: ['ins-control'], state: [[0, 1], ['V']] });
    app = document.createElement('div');
    document.body.appendChild(app);
    host('ins-control', 0, app);
    const { form: f, resent } = form();
    const { idle } = heldIdle();
    run({ idle });
    expect(submit(f, null).defaultPrevented).toBe(true);
    await settle();
    expect(resent).toEqual([undefined]);
  });

  it('with nothing coming up at load, a send is not touched', () => {
    const { form: f, button, resent } = form();
    const { idle } = heldIdle();
    run({ idle });
    expect(submit(f, button).defaultPrevented).toBe(false);
    expect(resent).toEqual([]);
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
      run({
        idle,
        importModule: async () => {
          throw new Error('the chunk did not load');
        },
      });
      expect(submit(f, button).defaultPrevented).toBe(true);
      await settle();
      expect(resent).toEqual([button]);
      expect(unhandled.map((e) => (e as Error).message)).toContain('the chunk did not load');
    } finally {
      process.removeAllListeners('unhandledRejection');
      for (const listener of vitestListeners) process.on('unhandledRejection', listener);
    }
  });
});

describe('the default idle', () => {
  it('is requestIdleCallback with no timeout', async () => {
    const calls: unknown[][] = [];
    vi.stubGlobal('requestIdleCallback', (...args: unknown[]) => {
      calls.push(args);
      return 1;
    });
    const r = run();
    expect(calls).toHaveLength(1);
    // No options: no timeout that would run it before the browser is idle.
    expect(calls[0]).toHaveLength(1);
    expect(r.ready).toBe(0);
    (calls[0]![0] as () => void)();
    expect(r.ready).toBe(1);
  });

  it('is a setTimeout of 0 where there is no requestIdleCallback', async () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    const r = run();
    expect(r.ready).toBe(0);
    await settle();
    expect(r.ready).toBe(1);
  });
});
