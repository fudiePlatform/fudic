import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './fud-reset.fixture';
import * as FudReset from './fud-reset.fud';

test('outside a form it does nothing', async () => {
  const t = await mount(FudReset, { via: 'client', props: cases.text });
  await t.click(t.getByRole('button', { name: 'Clear' }));
  expect(t.host).toBeInTheDocument();
});

test('it does not compete with the button that sends: it is secondary', async () => {
  const t = await mount(FudReset, { props: cases.text });
  expect(t.query('fud-button')?.shadowRoot?.querySelector('button')).toHaveClass('secondary');
});
