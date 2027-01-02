import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './fud-progress.fixture';
import * as FudProgress from './fud-progress.fud';

const bar = { name: 'Uploading invoice.pdf' };

test('the bar and the percentage go on with the value', async () => {
  const t = await mount(FudProgress, { via: 'client', props: cases.base });
  expect(t.getByRole('progressbar', bar)).toHaveAttribute('value', '0.25');
  await t.props({ value: 90 });
  expect(t.getByRole('progressbar', bar)).toHaveAttribute('value', '0.75');
  expect(t.query('.value')).toHaveTextContent('75%');
  expect(t.query<HTMLElement>('.fill')!.style.getPropertyValue('--done')).toBe('0.75');
});

test('when the total comes, its percentage does too, in the room it had', async () => {
  const t = await mount(FudProgress, { via: 'client', props: cases.noTotal });
  expect(t.getByRole('progressbar', bar)).not.toHaveAttribute('value');
  expect(t.query('.value')).toHaveTextContent(/^$/u);
  await t.props({ max: 60 });
  expect(t.getByRole('progressbar', bar)).toHaveAttribute('value', '0.5');
  expect(t.query('.value')).toHaveTextContent('50%');
  expect(t.query('.fill')).not.toHaveClass('unknown');
});

test('a screen reader asks for it, and is not told each percentage', async () => {
  const t = await mount(FudProgress, { props: cases.base });
  expect(t.query('.value')).toHaveAttribute('aria-hidden', 'true');
  expect(t.query('[aria-live], [role="status"], [role="alert"]')).toBeNull();
});
