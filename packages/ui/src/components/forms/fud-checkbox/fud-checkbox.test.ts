import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form } from '@fudic/forms/contract';
import cases from './fud-checkbox.fixture';
import * as FudCheckbox from './fud-checkbox.fud';

test('a label of the page reaches the checkbox through the host', async () => {
  const t = await mount(FudCheckbox, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('label')).toHaveTextContent('');
});

test('with a control, it is what its form says, and the form what it says', async () => {
  const ctrl = form({ news: control(true) }).news;
  const t = await mount(FudCheckbox, { via: 'client', props: { ...cases.plain, ctrl } });
  const field = t.getByRole('checkbox', { name: 'Weekly summary' });
  expect(field).toBeChecked();
  await t.click(field);
  expect(ctrl()).toBe(false);
});

test('with a control, its form says what is wrong with it', async () => {
  const settings = form({ news: control(true) });
  const t = await mount(FudCheckbox, { via: 'client', props: { ...cases.plain, ctrl: settings.news } });
  settings.$setErrors({ news: { team: true } });
  await expect.poll(() => t.getByRole('checkbox', { name: 'Weekly summary' }).getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#wrong')).not.toBeEmptyDOMElement();
});
