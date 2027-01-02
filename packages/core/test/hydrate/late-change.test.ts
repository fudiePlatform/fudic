/** A field that changes before the code of its component has come. */

import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import { createCapturer } from '../../src/hydrate/capture.js';
import { replayer, withhold } from '../../src/hydrate/replay.js';
import { instanceState } from '../../src/hydrate/registry.js';
import { host, publish, TestRegistry } from './_page.js';

const TYPES = ['focusin', 'input', 'click'];
let capture: (event: Event) => void;
let arrive: () => void;
let field: HTMLInputElement;
let heard: Mock<(event: Event) => void>;

beforeEach(() => {
  publish();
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
  for (const type of TYPES) document.addEventListener(type, capture, true);
  field = document.createElement('input');
  host('x-field', 1).shadowRoot!.append(field);
  heard = vi.fn<(event: Event) => void>();
});

afterEach(() => {
  for (const type of TYPES) document.removeEventListener(type, capture, true);
});

const fire = (type: string, composed: boolean): boolean => field.dispatchEvent(new Event(type, { bubbles: true, composed, cancelable: true }));

it('is told of it once, when the component is up', () => {
  fire('focusin', true);
  fire('input', true);
  fire('change', false);
  // The component's own listener is there only now.
  field.addEventListener('change', heard);
  expect(heard).not.toHaveBeenCalled();
  arrive();
  expect(heard).toHaveBeenCalledTimes(1);
});

it('and from then on hears its own', () => {
  fire('input', true);
  field.addEventListener('change', heard);
  arrive();
  fire('change', false);
  expect(heard).toHaveBeenCalledTimes(1);
});

it('a click asks for none', () => {
  const listen = vi.spyOn(field, 'addEventListener');
  fire('click', true);
  arrive();
  expect(listen).not.toHaveBeenCalled();
});
