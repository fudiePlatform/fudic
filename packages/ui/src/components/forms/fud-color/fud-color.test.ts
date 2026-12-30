import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { form, str } from '@fudic/forms/contract';
import cases from './fud-color.fixture';
import * as FudColor from './fud-color.fud';

test('a label of the page reaches the input through the host', async () => {
  const t = await mount(FudColor, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('label')).toBeNull();
});

test('with a control, the code and the palette are its value', async () => {
  const ctrl = form({ accent: str('#a9472a') }).accent;
  const t = await mount(FudColor, { via: 'client', props: { ...cases.empty, ctrl } });
  const field = t.query<HTMLInputElement>('#field')!;
  const palette = t.query<HTMLInputElement>('.palette')!;
  expect([field.value, palette.value]).toEqual(['#a9472a', '#a9472a']);
  palette.value = '#00ff88';
  palette.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  expect(ctrl()).toBe('#00ff88');
  ctrl.set('');
  await expect.poll(() => palette.dataset['empty']).toBe('true');
});

test('a code that is not finished is left as it is', async () => {
  const t = await mount(FudColor, { via: 'client', props: cases.empty });
  const field = t.query<HTMLInputElement>('#field')!;
  await t.type(field, '#a94');
  field.dispatchEvent(new Event('change', { bubbles: true }));
  expect(field.value).toBe('#aa9944');
  await t.clear(field);
  await t.type(field, '#a9');
  field.dispatchEvent(new Event('change', { bubbles: true }));
  expect(field.value).toBe('#a9');
});

test('with a control, its form says what is wrong with it', async () => {
  const f = form({ accent: str('#a9472a') });
  const t = await mount(FudColor, { via: 'client', props: { ...cases.empty, ctrl: f.accent } });
  f.$setErrors({ accent: { gone: true } });
  await expect.poll(() => t.query('#field')!.getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#said')).not.toBeEmptyDOMElement();
});
