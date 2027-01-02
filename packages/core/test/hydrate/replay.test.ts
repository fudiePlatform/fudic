import { describe, it, expect } from 'vitest';
import { replayer } from '../../src/hydrate/replay.js';

describe('replaying the gesture that had nobody to handle it', () => {
  it('rebuilds the event with its own constructor and dispatches it on the real target', () => {
    document.body.innerHTML = '<button id="go">go</button>';
    const target = document.getElementById('go')!;
    const seen: Event[] = [];
    document.addEventListener('click', (e) => seen.push(e));

    const original = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
    replayer(original, target)();

    expect(seen).toHaveLength(1);
    expect(seen[0]).toBeInstanceOf(MouseEvent);
    expect(seen[0]?.type).toBe('click');
    expect(seen[0]).not.toBe(original); // a fresh event, not a re-dispatch of a used one
    expect(seen[0]?.composed).toBe(true);
  });

  it('falls back to `Event` when the original constructor refuses `(type, init)`', () => {
    const target = new EventTarget();
    const seen: Event[] = [];
    target.addEventListener('legacy', (e) => seen.push(e));

    // An event whose interface cannot be constructed — what `document.createEvent` and the
    // legacy interfaces leave behind. The gesture is worth more than its exact class.
    const hostile = {
      type: 'legacy',
      composed: false,
      constructor: function Hostile(): never {
        throw new TypeError('Illegal constructor');
      },
    } as unknown as Event;

    replayer(hostile, target)();

    expect(seen).toHaveLength(1);
    expect(seen[0]?.type).toBe('legacy');
  });
});

describe('a click on the text of a label', () => {
  /** `html`, a click repeated on `#text`, and how many clicks its field heard. */
  function pressed(html: string, { deaf = false, refused = false } = {}) {
    document.body.innerHTML = html;
    const field = document.querySelector('input')!;
    const text = document.querySelector('#text')!;
    let clicks = 0;
    field.addEventListener('click', () => (clicks += 1));
    // Firefox, after a real press that was held: the label presses nothing.
    if (deaf) Object.defineProperty(text, 'dispatchEvent', { value: () => true });
    if (refused) text.addEventListener('click', (event) => event.preventDefault());
    const allowed = replayer(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }), text)();
    return { clicks, checked: field.checked, allowed };
  }

  it('presses its field once', () => {
    expect(pressed('<label><input type="checkbox"><span id="text">Yes</span></label>')).toEqual({ clicks: 1, checked: true, allowed: true });
  });

  it('where the browser does not, the field is pressed all the same', () => {
    expect(pressed('<label><input type="checkbox"><span id="text">Yes</span></label>', { deaf: true })).toEqual({ clicks: 1, checked: true, allowed: true });
    expect(pressed('<label for="f" id="text">Yes</label><input type="checkbox" id="f">', { deaf: true }).checked).toBe(true);
  });

  it('one the page cancels presses nothing', () => {
    expect(pressed('<label><input type="checkbox"><span id="text">Yes</span></label>', { refused: true })).toEqual({ clicks: 0, checked: false, allowed: false });
  });

  it('a button inside the label is pressed by itself', () => {
    expect(pressed('<label><input type="checkbox"><button type="button" id="text">?</button></label>', { deaf: true }).clicks).toBe(0);
  });
});

describe('SDD-47 §4.3 — what the handler reads travels with the replay', () => {
  /** Replay `original` on a fresh target and hand back what a listener received. */
  function replayed<E extends Event>(original: E): E {
    const target = new EventTarget();
    let seen: Event | undefined;
    target.addEventListener(original.type, (e) => (seen = e));
    replayer(original, target)();
    return seen as E;
  }

  it('a keydown keeps its key, its code and its modifiers', () => {
    const e = replayed(
      new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', shiftKey: true, repeat: true }),
    );
    expect(e).toBeInstanceOf(KeyboardEvent);
    expect(e.key).toBe('Enter');
    expect(e.code).toBe('Enter');
    expect(e.shiftKey).toBe(true);
    expect(e.repeat).toBe(true);
  });

  it('an input keeps its inputType and its data', () => {
    const e = replayed(new InputEvent('input', { inputType: 'insertText', data: 'a' }));
    expect(e.inputType).toBe('insertText');
    expect(e.data).toBe('a');
  });

  it('a click keeps its coordinates, its button and its detail', () => {
    const e = replayed(
      new MouseEvent('click', { clientX: 12, clientY: 34, button: 1, detail: 2, ctrlKey: true }),
    );
    expect(e.clientX).toBe(12);
    expect(e.clientY).toBe(34);
    expect(e.button).toBe(1);
    expect(e.detail).toBe(2);
    expect(e.ctrlKey).toBe(true);
  });

  it('a focusout keeps where the focus went', () => {
    const next = document.createElement('button');
    const e = replayed(new FocusEvent('focusout', { relatedTarget: next }));
    expect(e.relatedTarget).toBe(next);
  });

  it('invents nothing the original does not carry', () => {
    const e = replayed(new Event('custom-thing', { composed: true }));
    expect('key' in e).toBe(false);
    expect('clientX' in e).toBe(false);
    expect(e.composed).toBe(true);
    // Always replayable by the component's own listener on the bubble, and cancellable.
    expect(e.bubbles).toBe(true);
    expect(e.cancelable).toBe(true);
  });
});

describe('a file input (SDD-81)', () => {
  it('a keydown keeps its class: only a click would open a second dialog', () => {
    const el = document.createElement('input');
    el.type = 'file';
    const heard: Event[] = [];
    el.addEventListener('keydown', (e) => heard.push(e));
    replayer(new KeyboardEvent('keydown', { key: 'Enter' }), el)();
    expect(heard[0]).toBeInstanceOf(KeyboardEvent);
    expect((heard[0] as KeyboardEvent).key).toBe('Enter');
  });
});
