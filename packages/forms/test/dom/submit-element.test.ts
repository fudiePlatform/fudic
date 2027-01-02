/**
 * @vitest-environment happy-dom
 *
 * A component that sends its form (`formassociated="submit"`): the form gets a native button.
 */

import { beforeEach, expect, it, vi } from 'vitest';
import type { Controller } from '@fudic/core';
import { FudicSubmitElement } from '../../src/submit-element.js';

HTMLElement.prototype.attachInternals = () => ({ labels: [] }) as unknown as ElementInternals;

customElements.define(
  'x-send',
  class extends FudicSubmitElement {
    static c($props: readonly unknown[]): Controller {
      const shadow = $props[1] as ShadowRoot;
      return {
        c: () => {
          shadow.innerHTML = '<b>Send</b>';
        },
        h: () => {},
        u: () => {},
        r: () => {},
      };
    }
  } as unknown as CustomElementConstructor,
);

type Host = FudicSubmitElement & { h(props: readonly unknown[]): void; c(props: readonly unknown[]): void };
const make = (): Host => document.createElement('x-send') as Host;
const native = (host: Element): HTMLButtonElement | null => host.querySelector('button');
const press = (host: Element): void => {
  host.shadowRoot!.querySelector('b')!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
};

beforeEach(() => {
  document.body.innerHTML = '';
});

it('gives its form one native button nobody sees, and takes it away when it leaves', () => {
  const host = make();
  host.c([]);
  // In no page yet: there is no form to give it to.
  expect(native(host)).toBeNull();
  document.body.append(host);
  host.u([]);
  expect(host.querySelectorAll('button')).toHaveLength(1);
  expect(native(host)).toMatchObject({ type: 'submit', hidden: true, slot: 'native' });
  host.remove();
  expect(native(host)).toBeNull();
  document.body.append(host);
  expect(native(host)).not.toBeNull();
});

it('a press on it presses the native one, once, and the page hears only its own', () => {
  const host = make();
  document.body.append(host);
  host.c([]);
  const [pressed, heard] = [vi.fn(), vi.fn()];
  native(host)!.addEventListener('click', pressed);
  document.body.addEventListener('click', heard, { once: true });
  host.addEventListener('click', heard);
  press(host);
  expect(pressed).toHaveBeenCalledTimes(1);
  expect(heard).toHaveBeenCalledTimes(2);
});

it('off, the native one sends nothing, with an Enter either', () => {
  const host = make();
  document.body.append(host);
  host.h([]);
  const enter = (): boolean => native(host)!.dispatchEvent(new MouseEvent('click', { cancelable: true }));
  expect(enter()).toBe(true);
  host.setAttribute('data-off', '');
  expect(enter()).toBe(false);
});

it('sends the form it names, and the one around it when it names none', () => {
  const host = make();
  host.setAttribute('form', 'share');
  document.body.append(host);
  host.c([]);
  expect(native(host)!.getAttribute('form')).toBe('share');
  host.removeAttribute('form');
  host.u([]);
  expect(native(host)!.hasAttribute('form')).toBe(false);
});
