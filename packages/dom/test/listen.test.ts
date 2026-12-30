/** The one listener of a page that hydrates: what it keeps until the runtime asks, and what it leaves alone. */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GESTURE_LISTENER, listen, type TakeGesture } from '../src/index.js';
import { listenerText } from '../scripts/minify-listener.mjs';

let root: HTMLElement;
let taken: { type: string; target: EventTarget; ours: boolean; event: Event }[];

/** The runtime arrives; `keeps`, when the rest of it is still on its way. */
function arrive(keeps = false): void {
  const detail: TakeGesture = (event, target, ours) => {
    taken.push({ type: event.type, target, ours, event });
    return keeps;
  };
  root.dispatchEvent(new CustomEvent('fud:listen', { detail }));
}
const types = (): string[] => taken.map((one) => one.type);

/** A page with `html` in it, and a component around it unless told otherwise. */
function page(html: string, inside = true): HTMLElement {
  root.innerHTML = '<x-host></x-host>';
  const host = root.firstElementChild!;
  if (inside) host.setAttribute('data-fud-id', '0');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = html;
  return shadow.querySelector<HTMLElement>('#f')!;
}

function fire(target: EventTarget, type: string, init: EventInit & { key?: string } = {}): Event {
  const event = new (init.key === undefined ? Event : KeyboardEvent)(type, { bubbles: true, cancelable: true, composed: true, ...init });
  target.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  document.body.innerHTML = '<main></main>';
  root = document.querySelector('main')!;
  taken = [];
  listen(root);
});

describe('before the runtime', () => {
  it('keeps the gestures on a component, in order, and nobody else hears them', () => {
    const button = page('<button id="f" type="button">x</button>');
    const heard = vi.fn();
    button.addEventListener('click', heard);
    const click = fire(button, 'click');
    fire(button, 'keydown', { key: 'Escape' });
    expect(heard).not.toHaveBeenCalled();
    expect(click.defaultPrevented).toBe(true);
    arrive();
    expect(types()).toEqual(['click', 'keydown']);
    expect(taken.every((one) => one.target === button && one.ours)).toBe(true);
  });

  it('leaves alone what is on no component', () => {
    const button = page('<button id="f" type="button">x</button>', false);
    const heard = vi.fn();
    button.addEventListener('click', heard);
    expect(fire(button, 'click').defaultPrevented).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    arrive();
    expect(taken).toEqual([]);
  });

  it.each([
    ['a link', '<a id="f" href="/x">x</a>'],
    ['what is inside a link', '<a href="/x"><b id="f">x</b></a>'],
    ['the button that sends a form', '<form><button id="f">x</button></form>'],
    ['the image that sends a form', '<form><input id="f" type="image" alt="x"></form>'],
  ])('leaves %s to the browser', (_, html) => {
    const el = page(html);
    // The test's page goes nowhere; what is asked is whether the listener cancelled it first.
    let cancelled = true;
    el.addEventListener('click', (event) => {
      cancelled = event.defaultPrevented;
      event.preventDefault();
    });
    fire(el, 'click');
    expect(cancelled).toBe(false);
    arrive();
    expect(taken).toEqual([]);
  });

  it('a button that would send, with no form, is kept', () => {
    const button = page('<button id="f">x</button>');
    expect(fire(button, 'click').defaultPrevented).toBe(true);
    arrive();
    expect(types()).toEqual(['click']);
  });

  it.each([
    ['<input id="f" type="checkbox">', true],
    ['<input id="f" type="radio">', true],
    ['<input id="f">', false],
    ['<input id="f" type="date">', false],
    ['<input id="f" type="file">', false],
    ['<select id="f"></select>', false],
    ['<textarea id="f"></textarea>', false],
  ])('a click on %s, cancelled: %s', (html, cancelled) => {
    expect(fire(page(html), 'click').defaultPrevented).toBe(cancelled);
    arrive();
    expect(types()).toEqual(['click']);
  });

  it('what is written is never cancelled, and the change behind it is kept too', () => {
    const field = page('<input id="f">');
    expect(fire(field, 'beforeinput').defaultPrevented).toBe(false);
    expect(fire(field, 'input').defaultPrevented).toBe(false);
    fire(field, 'input');
    fire(field, 'change', { composed: false });
    arrive();
    expect(types()).toEqual(['beforeinput', 'input', 'input', 'change']);
  });

  it('an Enter is kept anywhere', () => {
    const field = page('<input id="f">', false);
    fire(field, 'keydown', { key: 'Enter' });
    fire(field, 'keydown', { key: 'a' });
    arrive();
    expect(types()).toEqual(['keydown']);
  });

  it('where the focus came from is still there afterwards', () => {
    const field = page('<input id="f"><input id="g">');
    const from = field.nextElementSibling;
    const event = new FocusEvent('focusin', { bubbles: true, composed: true, relatedTarget: from });
    field.dispatchEvent(event);
    expect(Object.hasOwn(event, 'relatedTarget')).toBe(true);
    arrive();
    expect((taken[0]!.event as FocusEvent).relatedTarget).toBe(from);
  });
});

describe('a form that is sent', () => {
  const send = (html: string): Event => {
    root.innerHTML = html;
    return fire(root.querySelector('form')!, 'submit', { composed: false });
  };

  it('with a component inside waits for it', () => {
    expect(send('<form><x-field data-fud-id="1"></x-field></form>').defaultPrevented).toBe(true);
    arrive();
    expect(types()).toEqual(['submit']);
  });

  it('with a component of its own elsewhere, also', () => {
    expect(send('<form id="a"></form><x-field data-fud-id="1" form="a"></x-field>').defaultPrevented).toBe(true);
  });

  it('with none goes as any other', () => {
    expect(send('<form><input name="a"></form>').defaultPrevented).toBe(false);
    arrive();
    expect(taken).toEqual([]);
  });
});

describe('once the runtime is there', () => {
  it('is given every gesture, told whether it is on a component, and nothing is cancelled here', () => {
    arrive();
    const inside = page('<button id="f" type="button">x</button>');
    expect(fire(inside, 'click').defaultPrevented).toBe(false);
    fire(page('<b id="f">x</b>', false), 'click');
    fire(root.appendChild(document.createElement('form')), 'submit');
    expect(taken.map((one) => [one.type, one.ours])).toEqual([['click', true], ['click', false], ['submit', false]]);
  });

  it('adds nothing to a field that is written', () => {
    arrive();
    const field = page('<input id="f">');
    const adds = vi.spyOn(field, 'addEventListener');
    fire(field, 'input');
    fire(field, 'change', { composed: false });
    expect(adds).not.toHaveBeenCalled();
    expect(types()).toEqual(['input']);
  });

  it('while it still keeps them, the change of a field too', () => {
    arrive(true);
    const field = page('<input id="f">');
    fire(field, 'input');
    fire(field, 'change', { composed: false });
    expect(types()).toEqual(['input', 'change']);
  });
});

it('listens, in the capture phase, to the ten gestures, the submit and the runtime, and to nothing else', () => {
  const heard: [string, unknown][] = [];
  listen({ addEventListener: (type: string, _: unknown, how: unknown) => heard.push([type, how]) } as unknown as EventTarget);
  expect(heard).toEqual([
    ...['click', 'dblclick', 'auxclick', 'contextmenu', 'keydown', 'keyup', 'beforeinput', 'input', 'focusin', 'focusout', 'submit'].map((type) => [type, true]),
    ['fud:listen', { once: true }],
  ]);
});

describe('what the page carries', () => {
  it('is this very function, minified, and it is not stale', async () => {
    // Edit `listen.ts`, forget `node scripts/minify-listener.mjs`, and this fails.
    expect(GESTURE_LISTENER).toBe(await listenerText());
  });

  it('is light, and closes no script', () => {
    expect(GESTURE_LISTENER.length).toBeLessThan(1200);
    expect(GESTURE_LISTENER).not.toContain('</');
  });
});
