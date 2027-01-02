import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import { control, form } from '@fudic/forms/contract';
import cases from './fud-code.fixture';
import * as FudCode from './fud-code.fud';

const boxes = (host: Element): HTMLInputElement[] => [...host.shadowRoot!.querySelectorAll('input')];
const written = (host: Element): string[] => boxes(host).map((box) => box.value);

/** A text that comes whole in a box, as when it is pasted. */
function put(box: HTMLInputElement, text: string): void {
  box.focus();
  box.value = text;
  box.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

test('the server paints each box with its character, and the tabulator stops in one', async () => {
  const t = await mount(FudCode, { props: cases.half });
  const painted = [...t.host.shadowRoot!.querySelectorAll('input')];
  expect(painted.map((box) => box.getAttribute('value') ?? '')).toEqual(['1', '2', '3', '', '', '']);
  expect(painted.map((box) => box.tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
});

test('with a control, its form holds the whole code, before the page is told', async () => {
  const ctrl = form({ code: control('') }).code;
  const t = await mount(FudCode, { via: 'client', props: { ...cases.base, ctrl } });
  const heard: unknown[] = [];
  t.host.addEventListener('complete', (event) => heard.push([(event as CustomEvent).detail, ctrl()]));
  put(boxes(t.host)[0]!, '47 11-00');
  expect(ctrl()).toBe('471100');
  await expect.poll(() => heard).toEqual([['471100', '471100']]);
  ctrl.set('12');
  await expect.poll(() => written(t.host)).toEqual(['1', '2', '', '', '', '']);
});

test('with a control, its form says what is wrong with it', async () => {
  const f = form({ code: control('') });
  const t = await mount(FudCode, { via: 'client', props: { ...cases.base, ctrl: f.code } });
  f.$setErrors({ code: { gone: true } });
  await expect.poll(() => t.getByRole('group').getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#said')).not.toBeEmptyDOMElement();
});

test('one that is longer than its boxes is cut, and put right it is said again', async () => {
  const t = await mount(FudCode, { via: 'client', props: cases.written });
  const heard: unknown[] = [];
  t.host.addEventListener('complete', (event) => heard.push((event as CustomEvent).detail));
  put(boxes(t.host)[2]!, '98765432');
  expect(written(t.host).join('')).toBe('987654');
  await expect.poll(() => heard).toEqual(['987654']);
  put(boxes(t.host)[5]!, '0');
  await expect.poll(() => heard).toEqual(['987654', '987650']);
});
