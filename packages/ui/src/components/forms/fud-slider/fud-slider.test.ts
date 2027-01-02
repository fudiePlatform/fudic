import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form } from '@fudic/forms/contract';
import cases from './fud-slider.fixture';
import * as FudSlider from './fud-slider.fud';

/** Leaves an end where the user does. */
const slide = (end: HTMLInputElement, value: number): void => {
  end.value = String(value);
  end.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
};

test('a label of the page reaches the slider through the host', async () => {
  const t = await mount(FudSlider, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('label')).toBeNull();
  expect(t.query('.high')).toHaveAttribute('hidden');
});

test('with a control, its value is a number', async () => {
  const ctrl = form({ distance: control<number | null>(20) }).distance;
  const t = await mount(FudSlider, { via: 'client', props: { ...cases.base, ctrl } });
  const field = t.query<HTMLInputElement>('.low')!;
  slide(field, 35);
  expect(ctrl()).toBe(35);
  ctrl.set(10);
  await expect.poll(() => field.value).toBe('10');
  expect(t.query('.value')).toHaveTextContent('10 km');
});

test('with a control and two ends, it is the list of both', async () => {
  const ctrl = form({ price: control<readonly number[]>([]) }).price;
  const t = await mount(FudSlider, { via: 'client', props: { ...cases.both, ctrl } });
  const [low, high] = [t.query<HTMLInputElement>('.low')!, t.query<HTMLInputElement>('.high')!];
  expect([low.value, high.value]).toEqual(['20', '80']);
  slide(high, 60);
  expect(ctrl()).toEqual([20, 60]);
  slide(low, 90);
  expect(ctrl()).toEqual([60, 60]);
  ctrl.set([5, 15]);
  await expect.poll(() => high.value).toBe('15');
  expect(t.query('.value')).toHaveTextContent('5 € – 15 €');
});

test('with a control, its form says what is wrong with it', async () => {
  const f = form({ distance: control<number | null>(20) });
  const t = await mount(FudSlider, { via: 'client', props: { ...cases.base, ctrl: f.distance } });
  f.$setErrors({ distance: { gone: true } });
  await expect.poll(() => t.query('.low')!.getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#said')).not.toBeEmptyDOMElement();
});
