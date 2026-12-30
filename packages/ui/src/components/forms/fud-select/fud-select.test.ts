import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form } from '@fudic/forms/contract';
import cases from './fud-select.fixture';
import * as FudSelect from './fud-select.fud';

test('a label of the page reaches the list through the host', async () => {
  const t = await mount(FudSelect, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('label')).toBeNull();
});

test('with a control, it is what its form says, and the form what it says', async () => {
  const ctrl = form({ one: control('pt') }).one;
  const t = await mount(FudSelect, { via: 'client', props: { ...cases.empty, ctrl } });
  const list = t.getByRole<HTMLSelectElement>('combobox', { name: 'Country' });
  expect(list.value).toBe('pt');
  list.value = 'fr';
  list.dispatchEvent(new Event('change', { bubbles: true }));
  expect(ctrl()).toBe('fr');
  ctrl.set('es');
  await expect.poll(() => list.value).toBe('es');
});

test('with a control, its form says what is wrong with it', async () => {
  const f = form({ one: control('pt') });
  const t = await mount(FudSelect, { via: 'client', props: { ...cases.plain, ctrl: f.one } });
  f.$setErrors({ one: { gone: true } });
  await expect.poll(() => t.getByRole('combobox').getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#said')).not.toBeEmptyDOMElement();
});

test('the server paints the one chosen, also inside a group', async () => {
  const t = await mount(FudSelect, { props: { ...cases.groups, value: 'mx' } });
  expect([...t.host.shadowRoot!.querySelectorAll('option[selected]')].map((option) => option.getAttribute('value'))).toEqual(['mx']);
});
