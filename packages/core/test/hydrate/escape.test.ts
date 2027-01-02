/** An Escape pressed before the dialog it is for has opened. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapturer } from '../../src/hydrate/capture.js';
import { escapeOf } from '../../src/hydrate/escape.js';
import { replayer, withhold } from '../../src/hydrate/replay.js';
import { instanceState } from '../../src/hydrate/registry.js';
import { host, publish, TestRegistry } from './_page.js';

/** The layers that are open. The test DOM has no top layer, so what matches is said here. */
const open = new Set<Element>();
let capture: (event: Event) => void;
let arrive: () => void;

beforeEach(() => {
  publish();
  open.clear();
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    return selector.includes(':modal') ? open.has(this) : matches.call(this, selector);
  });
  capture = createCapturer({
    state: instanceState(),
    registry: new TestRegistry(),
    withhold,
    replayer,
    onCold: (_host, _id, replay) => {
      arrive = replay;
    },
    onShared: () => undefined,
  });
  for (const type of ['click', 'keydown']) document.addEventListener(type, capture, true);
});

afterEach(() => {
  for (const type of ['click', 'keydown']) document.removeEventListener(type, capture, true);
  vi.restoreAllMocks();
});

function press(target: EventTarget, key = 'Escape', init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true, ...init });
  target.dispatchEvent(event);
  return event;
}

const click = (target: EventTarget): boolean =>
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));

/** A component with a button that opens a dialog of its own, and says every time it is closed. */
function opener(id = 1) {
  const el = host('x-dialog', id);
  const button = document.createElement('button');
  const dialog = document.createElement('dialog');
  dialog.tabIndex = -1;
  el.shadowRoot!.append(button, dialog);
  const closed = vi.fn(() => open.delete(dialog));
  Object.assign(dialog, { requestClose: closed });
  button.addEventListener('click', () => open.add(dialog));
  return { el, button, dialog, closed };
}

describe('an Escape before the dialog has opened', () => {
  it('closes it once the press that opens it is repeated', () => {
    const { button, closed } = opener();
    click(button);
    press(button);
    expect(open.size).toBe(0);
    arrive();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(open.size).toBe(0);
  });

  it('does it too with the focus out of the component', () => {
    const { button, closed } = opener();
    click(button);
    const event = press(document.body);
    expect(event.defaultPrevented).toBe(false);
    arrive();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('or in a component that is already up', () => {
    const other = host('x-up', 2);
    press(other, 'a');
    arrive();
    const { button, closed } = opener();
    click(button);
    press(other);
    arrive();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('leaves it open when the page cancels the Escape', () => {
    const { el, button, closed } = opener();
    el.addEventListener('keydown', (event) => event.preventDefault());
    click(button);
    press(button);
    arrive();
    expect(closed).not.toHaveBeenCalled();
  });

  it('or cancels one pressed outside', () => {
    const { button, closed } = opener();
    const no = (event: Event): void => event.preventDefault();
    document.body.addEventListener('keydown', no);
    click(button);
    press(document.body);
    document.body.removeEventListener('keydown', no);
    arrive();
    expect(closed).not.toHaveBeenCalled();
  });

  it('any other key closes nothing, inside or outside', () => {
    const { button, closed } = opener();
    click(button);
    press(button, 'a');
    press(document.body, 'a');
    press(button, 'Escape', { isComposing: true });
    arrive();
    expect(closed).not.toHaveBeenCalled();
    expect(open.size).toBe(1);
  });

  it('with nothing on its way, the browser answers it alone', () => {
    const { dialog, closed } = opener();
    open.add(dialog);
    press(document.body);
    expect(closed).not.toHaveBeenCalled();
  });
});

describe('what an Escape closes', () => {
  /** The turn of an Escape; `held` as the capturer leaves one it has taken from the browser. */
  const escape = (held: boolean): (() => void) => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    if (held) event.preventDefault();
    return escapeOf(event)!;
  };

  it('one the browser has answered closes only what has opened since', () => {
    const before = opener(1);
    const after = opener(2);
    open.add(after.dialog);
    const turn = escape(false);
    open.add(before.dialog);
    turn();
    expect(before.closed).toHaveBeenCalledTimes(1);
    expect(after.closed).not.toHaveBeenCalled();
  });

  it('the one with the focus, among several', () => {
    const first = opener(1);
    const last = opener(2);
    open.add(first.dialog).add(last.dialog);
    first.dialog.focus();
    escape(true)();
    expect(first.closed).toHaveBeenCalledTimes(1);
    expect(last.closed).not.toHaveBeenCalled();
  });

  it('a popover too', () => {
    const popover = document.createElement('div');
    popover.hidePopover = vi.fn();
    document.body.append(popover);
    open.add(popover);
    escape(true)();
    expect(popover.hidePopover).toHaveBeenCalledTimes(1);
  });

  it('nothing, when nothing is open', () => {
    expect(escape(true)).not.toThrow();
  });

  it('where there is no requestClose, the page hears cancel and may say no', () => {
    const { dialog } = opener();
    Object.assign(dialog, { requestClose: undefined });
    dialog.close = vi.fn();
    open.add(dialog);
    const no = (event: Event): void => event.preventDefault();
    dialog.addEventListener('cancel', no);
    escape(true)();
    expect(dialog.close).not.toHaveBeenCalled();
    dialog.removeEventListener('cancel', no);
    escape(true)();
    expect(dialog.close).toHaveBeenCalledTimes(1);
  });
});
