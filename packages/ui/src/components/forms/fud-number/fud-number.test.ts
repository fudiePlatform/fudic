import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form } from '@fudic/forms/contract';
import cases from './fud-number.fixture';
import * as FudNumber from './fud-number.fud';

test('a label of the page reaches the input through the host', async () => {
  const t = await mount(FudNumber, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('label')).toBeNull();
});

test('with a control, its value is a number, and empty it is nothing and not 0', async () => {
  const ctrl = form({ guests: control<number | null>(2) }).guests;
  const t = await mount(FudNumber, { via: 'client', props: { ...cases.empty, ctrl } });
  const field = t.getByRole<HTMLInputElement>('spinbutton', { name: 'Guests' });
  expect(field.value).toBe('2');
  await t.clear(field);
  expect(ctrl()).toBeNull();
  await t.type(field, '7');
  expect(ctrl()).toBe(7);
});

test('with a control, its form says what is wrong with it', async () => {
  const f = form({ guests: control<number | null>(2) });
  const t = await mount(FudNumber, { via: 'client', props: { ...cases.empty, ctrl: f.guests } });
  f.$setErrors({ guests: { gone: true } });
  await expect.poll(() => t.getByRole('spinbutton').getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#said')).not.toBeEmptyDOMElement();
});

test('a press goes to the next step on that side, from a number that is in none', async () => {
  const t = await mount(FudNumber, { via: 'client', props: { label: 'Price', min: 1, max: 9, step: 2.5, value: 4 } });
  const field = t.getByRole<HTMLInputElement>('spinbutton');
  const more = t.getByRole('button', { name: 'More: Price' });
  const less = t.getByRole('button', { name: 'Less: Price' });
  await t.click(more);
  expect(field.value).toBe('6.0');
  await t.click(more);
  expect(field.value).toBe('8.5');
  await t.click(more);
  expect(field.value).toBe('8.5');
  for (let i = 0; i < 5; i += 1) await t.click(less);
  expect(field.value).toBe('1.0');
});

test('with no limits it goes below zero, and from empty it starts at the first step', async () => {
  const t = await mount(FudNumber, { via: 'client', props: { label: 'Floor' } });
  await t.click(t.getByRole('button', { name: 'Less: Floor' }));
  expect(t.getByRole<HTMLInputElement>('spinbutton').value).toBe('-1');
});

test('as a stepper with a control, it holds its least when the form brings none', async () => {
  const ctrl = form({ guests: control<number | null>(null) }).guests;
  const t = await mount(FudNumber, { via: 'client', props: { ...cases.stepperEmpty, ctrl } });
  expect(t.getByRole<HTMLInputElement>('spinbutton').value).toBe('1');
  expect(ctrl()).toBe(1);
  const off = () => t.queryAll('[inert] fud-button').length;
  expect(off()).toBe(1);
  ctrl.set(3);
  await expect.poll(off).toBe(0);
});

test('as a stepper, the server paints which button is off', async () => {
  const t = await mount(FudNumber, { props: { ...cases.stepper, value: 4 } });
  expect([...t.host.shadowRoot!.querySelectorAll('.step')].map((step) => step.hasAttribute('inert'))).toEqual([false, true]);
});
