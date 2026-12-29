/**
 * @vitest-environment happy-dom
 *
 * The browser's own reset of a bound form: a reset button, `form.reset()`.
 */

import { beforeEach, expect, it, vi } from 'vitest';
import { control, form, group, required } from '../../src/contract/index.js';
import { bindForm, bindText } from '../../src/dom/index.js';
import { fire, mount } from './_dom.js';

beforeEach(() => {
  document.body.innerHTML = '';
});

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

function bound() {
  const host = mount('<form><input id="a"><span id="ea"></span><input id="b"></form>');
  const el = host.querySelector('form')!;
  const a = host.querySelector<HTMLInputElement>('#a')!;
  const b = host.querySelector<HTMLInputElement>('#b')!;
  const slot = host.querySelector<HTMLElement>('#ea')!;
  const f = form({ a: control('', [required]), of: group({ b: control('') }) });
  const offs = [bindText(a, f.a, slot), bindText(b, f.of.b, null), bindForm(el, f, null)];
  return { el, a, b, slot, f, offs };
}

const type = (el: HTMLInputElement, value: string): void => {
  el.value = value;
  fire(el, 'input');
};

it('takes the values and the errors away, in the model too', async () => {
  const { el, a, b, slot, f } = bound();
  type(b, 'x');
  fire(el, 'submit');
  expect(slot.textContent).not.toBe('');
  expect(f.$submitted()).toBe(true);
  el.reset();
  await settled();
  expect([a.value, b.value, slot.textContent]).toEqual(['', '', '']);
  expect(f.$value()).toEqual({ a: '', of: { b: '' } });
  expect(a.hasAttribute('aria-invalid')).toBe(false);
  expect(f.$submitted()).toBe(false);
});

it('goes back to what was loaded, touched or not', async () => {
  const { el, a, b, f } = bound();
  f.$set({ a: 'Ana', of: { b: 'Madrid' } });
  type(a, 'Eva');
  el.reset();
  await settled();
  expect([a.value, b.value]).toEqual(['Ana', 'Madrid']);
  expect(f.$value()).toEqual({ a: 'Ana', of: { b: 'Madrid' } });
  expect(f.a.dirty()).toBe(false);
});

it('does nothing when the page cancels it', async () => {
  const { el, a, f } = bound();
  type(a, 'Eva');
  el.addEventListener('reset', (event) => event.preventDefault());
  el.dispatchEvent(new Event('reset', { cancelable: true }));
  await settled();
  expect(f.a()).toBe('Eva');
});

it('is not heard once the form is unbound', async () => {
  const { el, a, f, offs } = bound();
  type(a, 'Eva');
  for (const off of offs) off();
  const spy = vi.fn();
  el.addEventListener('reset', spy);
  el.reset();
  await settled();
  expect(spy).toHaveBeenCalledTimes(1);
  expect(f.a()).toBe('Eva');
});
