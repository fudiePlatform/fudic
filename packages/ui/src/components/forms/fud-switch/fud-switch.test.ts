import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form } from '@fudic/forms/contract';
import cases from './fud-switch.fixture';
import * as FudSwitch from './fud-switch.fud';

test('a label of the page reaches the switch through the host', async () => {
  const t = await mount(FudSwitch, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('label')).toBeNull();
});

test('with a control, it is what its form says, and the form what it says', async () => {
  const ctrl = form({ news: control(true) }).news;
  const t = await mount(FudSwitch, { via: 'client', props: { ...cases.plain, ctrl } });
  const field = t.getByRole('switch', { name: 'Email notifications' });
  expect(field).toBeChecked();
  await t.click(field);
  expect(ctrl()).toBe(false);
});

test('with a control, its form says what is wrong with it', async () => {
  const settings = form({ news: control(true) });
  const t = await mount(FudSwitch, { via: 'client', props: { ...cases.plain, ctrl: settings.news } });
  settings.$setErrors({ news: { team: true } });
  await expect.poll(() => t.getByRole('switch', { name: 'Email notifications' }).getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#wrong')).not.toBeEmptyDOMElement();
});
