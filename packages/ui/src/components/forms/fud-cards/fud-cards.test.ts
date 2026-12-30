import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form } from '@fudic/forms/contract';
import cases from './fud-cards.fixture';
import * as FudCards from './fud-cards.fud';

test('without a title it paints none, and the page names the group on the tag', async () => {
  const t = await mount(FudCards, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('legend')).toBeNull();
});

test('with a control, it is what its form says, and the form what it says', async () => {
  const ctrl = form({ one: control('b') }).one;
  const t = await mount(FudCards, { via: 'client', props: { ...cases.plain, ctrl } });
  expect(t.getByRole('radio', { name: 'Pro' })).toBeChecked();
  await t.click(t.getByRole('radio', { name: 'Company' }));
  expect(ctrl()).toBe('c');
  ctrl.set('a');
  await expect.poll(() => t.getByRole<HTMLInputElement>('radio', { name: 'Basic' }).checked).toBe(true);
});

test('with a control, its form says what is wrong with it', async () => {
  const f = form({ one: control('b') });
  const t = await mount(FudCards, { via: 'client', props: { ...cases.plain, ctrl: f.one } });
  f.$setErrors({ one: { gone: true } });
  await expect.poll(() => t.getByRole('radiogroup').getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#said')).not.toBeEmptyDOMElement();
});

test('the server paints the one chosen, before any code runs', async () => {
  const t = await mount(FudCards, { props: { ...cases.plain, value: 'b' } });
  expect([...t.host.shadowRoot!.querySelectorAll('input[checked]')].map((radio) => radio.getAttribute('value'))).toEqual(['b']);
});

test('several, with a control, are a list', async () => {
  const ctrl = form({ extras: control<readonly string[]>(['b']) }).extras;
  const t = await mount(FudCards, { via: 'client', props: { ...cases.many, ctrl } });
  expect(t.getByRole('checkbox', { name: 'Pro' })).toBeChecked();
  await t.click(t.getByRole('checkbox', { name: 'Basic' }));
  expect(ctrl()).toEqual(['a', 'b']);
  expect(t.getByRole('checkbox', { name: 'Company' })).toBeDisabled();
  ctrl.set(['c']);
  await expect.poll(() => t.getByRole<HTMLInputElement>('checkbox', { name: 'Company' }).checked).toBe(true);
  expect(t.getByRole('checkbox', { name: 'Basic' })).not.toBeDisabled();
});

test('the server paints the ones chosen', async () => {
  const t = await mount(FudCards, { props: { ...cases.many, values: ['a', 'c'] } });
  expect([...t.host.shadowRoot!.querySelectorAll('input[checked]')].map((box) => box.getAttribute('value'))).toEqual(['a', 'c']);
});
