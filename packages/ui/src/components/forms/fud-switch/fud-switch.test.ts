import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import fixtures from './fud-switch.fixture';
import * as FudSwitch from './fud-switch.fud';

test('it is a switch named after its label', async () => {
  const t = await mount(FudSwitch, { props: fixtures.base });
  expect(t.getByRole('switch', { name: 'Email notifications' })).not.toBeChecked();
});

test('it starts on when told to', async () => {
  const t = await mount(FudSwitch, { props: { ...fixtures.base, ...fixtures.on } });
  expect(t.getByRole('switch', { name: 'Email notifications' })).toBeChecked();
});

test('disabled, it is out of use', async () => {
  const t = await mount(FudSwitch, { props: { ...fixtures.base, ...fixtures.disabled } });
  expect(t.getByRole('switch', { name: 'Email notifications' })).toBeDisabled();
});

test('each press announces the new state, and the name stays', async () => {
  const seen: unknown[] = [];
  const hear = (event: Event): void => void seen.push((event as CustomEvent).detail);
  document.addEventListener('switched', hear);
  try {
    const t = await mount(FudSwitch, { props: fixtures.base });
    await t.click(t.getByRole('switch', { name: 'Email notifications' }));
    await t.click(t.getByRole('switch', { name: 'Email notifications' }));
    expect(seen).toEqual([true, false]);
  } finally {
    document.removeEventListener('switched', hear);
  }
});
