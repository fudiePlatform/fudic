import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './fud-spinner.fixture';
import * as FudSpinner from './fud-spinner.fud';

test('without a label the whole component is out of what a screen reader reads', async () => {
  const t = await mount(FudSpinner, { props: cases.plain });
  expect(t.host).toHaveAttribute('aria-hidden', 'true');
});

test('with a label it is a wait nobody knows the length of: a progress bar with no value', async () => {
  const t = await mount(FudSpinner, { props: cases.labelled });
  expect(t.host).not.toHaveAttribute('aria-hidden');
  expect(t.getByRole('progressbar', { name: 'Loading' })).not.toHaveAttribute('aria-valuenow');
});

test('its size is the one of fud-icon', async () => {
  const t = await mount(FudSpinner, { props: cases.large });
  expect(t.query('fud-icon')?.shadowRoot?.querySelector('.box')).toHaveClass('lg');
});
