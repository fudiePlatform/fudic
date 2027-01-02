/**
 * @vitest-environment happy-dom
 *
 * SDD-56 §3.5, §4.7 and criterion 26, the binding's part: `form:="@save"` hands `bindForm` the
 * server function. A valid submit is SENT, never navigated with; the result is announced on the
 * `<form>` as `fudic:result`, a 422 goes into the form like a client error, and anything else
 * is `fudic:error`.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effect } from '@fudic/core';
import { DEFAULT_CATCHES } from '../../src/index.js';
import { control, form, required } from '../../src/contract/index.js';
import { bindForm, bindText } from '../../src/dom/index.js';
import type { AnyForm } from '../../src/types.js';
import { mount } from './_dom.js';

beforeEach(() => {
  document.body.innerHTML = '';
});

function setup(
  send?: (f: AnyForm) => Promise<unknown>,
  links: Record<string, string> | null = null,
  catches?: readonly number[],
) {
  const host = mount(
    '<form>' +
      '<input id="a" type="text" aria-describedby="ea"><span id="ea"></span>' +
      '<input id="b" type="text" aria-describedby="eb"><span id="eb"></span>' +
      '</form><p id="sum" tabindex="-1" aria-live="polite"></p>',
  );
  const el = host.querySelector('form') as HTMLFormElement;
  const summary = host.querySelector('#sum') as HTMLElement;
  const schema = { a: control('', [required]), b: control('') };
  const f = catches === undefined ? form(schema) : form(schema, { catches });
  const offs = [
    bindText(host.querySelector('#a') as HTMLInputElement, f.a, host.querySelector('#ea') as HTMLElement),
    bindText(host.querySelector('#b') as HTMLInputElement, f.b, host.querySelector('#eb') as HTMLElement),
    bindForm(el, f as unknown as AnyForm, summary, links, send),
  ];
  const events: { type: string; detail: unknown }[] = [];
  for (const type of ['fudic:result', 'fudic:error']) {
    // On the document: the events bubble, so a listener above the form hears them too.
    document.addEventListener(type, (e) => events.push({ type, detail: (e as CustomEvent).detail }));
  }
  const submit = (): Event => {
    const event = new Event('submit', { bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event;
  };
  return { el, summary, f, offs, events, submit };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/**
 * The shape `@fudic/http`'s `HttpError` has where `bindForm` looks: an `Error` with a numeric
 * `status`. Forms does not depend on http, so the test spells it out.
 */
class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${String(status)}`);
  }
}

describe('bindForm with a server function', () => {
  it('SDD-81 criterion 24: $progress() follows the bytes of the send, and is null once it moves no more', async () => {
    const seen: unknown[] = [];
    let finish!: () => void;
    const send = vi.fn((f: AnyForm, options?: { onProgress: (p: unknown) => void }) => {
      options!.onProgress({ loaded: 5, total: 10, phase: 'up' });
      seen.push(f.$progress());
      options!.onProgress({ loaded: 2, total: null, phase: 'down' });
      seen.push(f.$progress());
      return new Promise<unknown>((resolve) => {
        finish = () => {
          options!.onProgress(null);
          resolve(1);
        };
      });
    });
    const { f, submit } = setup(send as never);
    f.a.set('Pedro');
    submit();
    expect(seen).toEqual([
      { loaded: 5, total: 10, phase: 'up' },
      { loaded: 2, total: null, phase: 'down' },
    ]);
    finish();
    await flush();
    expect(f.$progress()).toBeNull();
  });

  it('a valid submit is prevented, sends the form, and emits fudic:result with the value', async () => {
    const send = vi.fn(async () => ({ id: 7 }));
    const { f, events, submit } = setup(send);
    f.a.set('Pedro');
    const event = submit();
    expect(event.defaultPrevented).toBe(true);
    expect(send).toHaveBeenCalledWith(f, { onProgress: expect.any(Function), signal: expect.any(AbortSignal) });
    await flush();
    expect(events).toEqual([{ type: 'fudic:result', detail: { id: 7 } }]);
  });

  it('an invalid submit is stopped as always, and nothing is sent', async () => {
    const send = vi.fn(async () => 1);
    const { events, submit } = setup(send);
    const event = submit();
    expect(event.defaultPrevented).toBe(true);
    expect(send).not.toHaveBeenCalled();
    expect((document.activeElement as HTMLElement).id).toBe('a');
    await flush();
    expect(events).toEqual([]);
  });

  it('a 422 paints the server errors on their fields and on the summary, and focuses as a client error', async () => {
    const rejection = { status: 422, errors: { b: { taken: true } }, summary: { mismatch: true } };
    const { f, events, submit, summary } = setup(async () => {
      throw rejection;
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(f.b.errors()).toEqual({ taken: true });
    expect(f.$summary()).toEqual({ mismatch: true });
    expect(f.b.touched()).toBe(true);
    expect((document.activeElement as HTMLElement).id).toBe('b');
    expect(summary.textContent).not.toBe('');
    // A 422 is the form's: it emits nothing.
    expect(events).toEqual([]);
  });

  it('a 422 with a summary that links its fields focuses the summary', async () => {
    const { f, submit, summary } = setup(
      async () => {
        throw { status: 422, errors: { b: { taken: true } }, summary: null };
      },
      { b: 'b' },
    );
    f.a.set('Pedro');
    submit();
    await flush();
    expect(document.activeElement).toBe(summary);
  });

  it('an HttpError the form does not keep is fudic:error with that same error (SDD-72 criterion 7)', async () => {
    const boom = new HttpError(500);
    const { f, events, submit } = setup(async () => {
      throw boom;
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('fudic:error');
    expect(events[0]!.detail).toBe(boom);
  });

  it('finding 144: a fudic:error nobody cancels goes to the send’s unhandled, the error page', async () => {
    const boom = new HttpError(500);
    const unhandled = vi.fn();
    const { f, submit } = setup(Object.assign(async () => Promise.reject(boom), { unhandled }));
    f.a.set('Pedro');
    submit();
    await flush();
    expect(unhandled).toHaveBeenCalledExactlyOnceWith(boom);
  });

  it('finding 144: a handler that cancels fudic:error takes it, and the page stays', async () => {
    const unhandled = vi.fn();
    const { el, f, events, submit } = setup(Object.assign(async () => Promise.reject(new HttpError(500)), { unhandled }));
    el.addEventListener('fudic:error', (e) => e.preventDefault());
    f.a.set('Pedro');
    submit();
    await flush();
    expect(events).toHaveLength(1);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('a network TypeError is fudic:error with that same TypeError (SDD-72 criterion 7)', async () => {
    const offline = new TypeError('failed to fetch');
    const { f, events, submit } = setup(async () => {
      throw offline;
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(events.map((e) => e.detail)).toEqual([offline]);
    expect(events[0]!.detail).toBe(offline);
  });

  it('a rejection that is not an Error travels as the cause of one (SDD-72 criterion 8)', async () => {
    const boom = { status: 500 };
    const { f, events, submit } = setup(async () => {
      throw boom;
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('fudic:error');
    const detail = events[0]!.detail as Error;
    expect(detail).toBeInstanceOf(Error);
    expect(detail.message).toBe('fudic:error: the call was rejected with a non-Error value');
    expect(detail.cause).toBe(boom);
  });

  it('a cancelled call is no failure: an AbortError announces nothing (SDD-72 criterion 9)', async () => {
    const { f, events, submit } = setup(async () => {
      throw new DOMException('', 'AbortError');
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(events).toEqual([]);
  });

  it('SDD-81: $cancel() aborts every send in flight; a second submit goes out beside the first', async () => {
    const signals: AbortSignal[] = [];
    const send = vi.fn((_f: AnyForm, options?: { signal: AbortSignal }) => {
      signals.push(options!.signal);
      return new Promise<unknown>((_resolve, reject) => {
        options!.signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
      });
    });
    const { f, events, submit } = setup(send as never);
    f.$cancel(); // nothing in flight: nothing happens
    f.a.set('Pedro');
    submit();
    submit();
    expect(signals.map((s) => s.aborted)).toEqual([false, false]);
    f.$cancel();
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);
    await flush();
    expect(events).toEqual([]);
    // After a cancel, the next send is not born cancelled.
    submit();
    expect(signals[2]!.aborted).toBe(false);
  });

  it('another DOMException is a failure like any Error, announced as itself', async () => {
    const other = new DOMException('quota', 'QuotaExceededError');
    const { f, events, submit } = setup(async () => {
      throw other;
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(events.map((e) => e.detail)).toEqual([other]);
  });

  it('a 422 without errors stays in the form: its problem is the summary, under `server` (BUG-51)', async () => {
    const problem = { status: 422, title: 'Unprocessable Content', detail: 'revisa los datos' };
    const { f, events, submit, summary } = setup(async () => {
      throw { status: 422, problem };
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(f.$summary()).toEqual({ server: problem });
    expect(summary.textContent).toContain('revisa los datos');
    expect(f.a.touched()).toBe(true);
    expect(events).toEqual([]);
  });

  it('a 409 with a detail stays in the form, and the summary says the detail (BUG-51)', async () => {
    const problem = { status: 409, title: 'Conflict', detail: 'ese email ya existe' };
    const { f, events, submit, summary } = setup(async () => {
      throw { status: 409, problem };
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(f.$summary()).toEqual({ server: problem });
    expect(summary.textContent).toContain('ese email ya existe');
    expect(events).toEqual([]);
  });

  it('a kept status with no problem gets one made of its status (BUG-51)', async () => {
    const { f, events, submit, summary } = setup(async () => {
      throw { status: 400 };
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(f.$summary()).toEqual({ server: { status: 400, title: '400' } });
    expect(summary.textContent).toContain('400');
    expect(events).toEqual([]);
  });

  it('a 422 with null errors is a summary of its problem too, not the errors of nothing', async () => {
    const problem = { status: 422, title: 'Unprocessable Content' };
    const { f, submit } = setup(async () => {
      throw { status: 422, errors: null, summary: null, problem };
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(f.$summary()).toEqual({ server: problem });
  });

  it('a 422 with null errors but a summary keeps the server’s summary', async () => {
    const { f, events, submit } = setup(async () => {
      throw { status: 422, errors: null, summary: { mismatch: true }, problem: { status: 422, title: 'Unprocessable Content' } };
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(f.$summary()).toEqual({ mismatch: true });
    expect(events).toEqual([]);
  });

  it('a 409 the form does not keep (`catches: [422]`) is fudic:error (BUG-51)', async () => {
    const refusal = { status: 409, problem: { status: 409, title: 'Conflict' } };
    const { f, events, submit } = setup(
      async () => {
        throw refusal;
      },
      null,
      [422],
    );
    f.a.set('Pedro');
    submit();
    await flush();
    expect(f.$summary()).toBeNull();
    // A plain refusal is not an `Error`: it arrives as the cause of one (SDD-72 §4.3).
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('fudic:error');
    expect((events[0]!.detail as Error).cause).toBe(refusal);
  });

  it('a status the form adds (`catches: [...DEFAULT_CATCHES, 403]`) stays in it', async () => {
    const { f, events, submit } = setup(
      async () => {
        throw { status: 403, problem: { status: 403, title: 'Forbidden' } };
      },
      null,
      [...DEFAULT_CATCHES, 403],
    );
    f.a.set('Pedro');
    submit();
    await flush();
    expect(f.$summary()).toEqual({ server: { status: 403, title: 'Forbidden' } });
    expect(events).toEqual([]);
  });

  it.each([
    ['an Error', new Error('x')],
    ['a TypeError, which has no status', new TypeError('failed to fetch')],
  ])('%s is not a rejection of the form: fudic:error with it as detail', async (_, error) => {
    const { f, events, submit } = setup(async () => {
      throw error;
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.detail).toBe(error);
  });

  it.each([
    ['null', null],
    ['a string', 'nope'],
    ['a status that is not a number', { status: '409' }],
  ])('%s is not a rejection of the form: fudic:error with it as cause', async (_, error) => {
    const { f, events, submit } = setup(async () => {
      throw error;
    });
    f.a.set('Pedro');
    submit();
    await flush();
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('fudic:error');
    expect(events[0]!.detail).toBeInstanceOf(Error);
    expect((events[0]!.detail as Error).cause).toBe(error);
  });

  it('without a server function, a valid submit is not prevented, as before', () => {
    const { f, submit } = setup();
    f.a.set('Pedro');
    expect(submit().defaultPrevented).toBe(false);
  });
});

describe('the events reach the hosts outside (SDD-80 §3.7, criteria 29, 30)', () => {
  /** A `<form>` inside the shadow of `<x-inner>`, which is inside the shadow of `<x-outer>`. */
  function nested(send: (f: AnyForm) => Promise<unknown>) {
    const outer = document.createElement('x-outer');
    document.body.append(outer);
    const inner = document.createElement('x-inner');
    outer.attachShadow({ mode: 'open' }).append(inner);
    const shadow = inner.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<form><input id="a"></form>';
    const el = shadow.querySelector('form') as HTMLFormElement;
    const f = form({ a: control('x') });
    bindForm(el, f as unknown as AnyForm, null, null, send);
    const heard: string[] = [];
    for (const [name, host] of [['inner', inner], ['outer', outer]] as const) {
      for (const type of ['fudic:result', 'fudic:error']) {
        host.addEventListener(type, (e) => heard.push(`${name} ${type} ${String((e as CustomEvent).detail)}`));
      }
    }
    el.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return heard;
  }

  it('fudic:result crosses both shadow roots: each host hears the datum', async () => {
    const heard = nested(() => Promise.resolve('persona'));
    await flush();
    expect(heard).toEqual(['inner fudic:result persona', 'outer fudic:result persona']);
  });

  it('and so does fudic:error, with the error', async () => {
    const heard = nested(() => Promise.reject(new HttpError(500)));
    await flush();
    expect(heard).toEqual(['inner fudic:error Error: HTTP 500', 'outer fudic:error Error: HTTP 500']);
  });
});

describe('$sent: the last send went well, and nothing has changed since', () => {
  it('is true once it is answered, and before the page hears it', async () => {
    const { f, el, submit } = setup(() => Promise.resolve('ok'));
    f.a.set('x');
    let heard: boolean | undefined;
    el.addEventListener('fudic:result', () => (heard = f.$sent()));
    expect(f.$sent()).toBe(false);
    submit();
    expect(f.$sent()).toBe(false);
    await flush();
    expect(heard).toBe(true);
    expect(f.$sent()).toBe(true);
  });

  it('is over with a change, also one that goes back, and an effect sees it', async () => {
    const { f, submit } = setup(() => Promise.resolve());
    f.a.set('x');
    submit();
    await flush();
    const seen: boolean[] = [];
    effect(() => {
      seen.push(f.$sent());
    });
    f.b.set('y');
    f.b.set('');
    expect(f.$sent()).toBe(false);
    await flush();
    expect(seen[0]).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });

  it('is over while it is sent again, and stays so when the server refuses it', async () => {
    let fails = false;
    const { f, submit } = setup(() => (fails ? Promise.reject(new HttpError(409)) : Promise.resolve()));
    f.a.set('x');
    submit();
    await flush();
    fails = true;
    submit();
    expect(f.$sent()).toBe(false);
    await flush();
    f.a.set('z');
    await f.a.validate();
    expect(f.$errors()).toBeNull();
    expect(f.$sent()).toBe(false);
  });

  it('says nothing of what was changed while it was on its way, nor after a reset of the user or a load', async () => {
    const { f, el, submit } = setup(() => Promise.resolve());
    f.a.set('x');
    submit();
    f.a.set('later');
    await flush();
    expect(f.$sent()).toBe(false);
    for (const back of [() => el.reset(), () => f.$set({ a: 'x', b: '' })]) {
      f.a.set('x');
      submit();
      await flush();
      expect(f.$sent()).toBe(true);
      back();
      await flush();
      expect(f.$sent()).toBe(false);
    }
  });

  it('stays when the page empties the form on hearing it, until something is written', async () => {
    const { f, el, submit } = setup(() => Promise.resolve());
    el.addEventListener('fudic:result', () => f.$reset());
    f.a.set('x');
    submit();
    await flush();
    expect(f.a()).toBe('');
    expect(f.$sent()).toBe(true);
    f.a.set('y');
    expect(f.$sent()).toBe(false);
    f.$reset();
    expect(f.$sent()).toBe(false);
  });
});
