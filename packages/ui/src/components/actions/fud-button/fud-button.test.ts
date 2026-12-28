import { describe, expect, test } from 'vitest';
import { mount, outline, shadowOf } from '@fudic/testing';
import fixtures from './fud-button.fixture';
import * as FudButton from './fud-button.fud';

describe.each(['ssr', 'client'] as const)('via %s', (via) => {
  test('the host hands its focus to the button', async () => {
    const t = await mount(FudButton, { via, props: fixtures.base });
    expect(shadowOf(t.host).delegatesFocus).toBe(true);
  });

  test('disabled, a screen reader is told so', async () => {
    const t = await mount(FudButton, { via, props: { label: 'Save', disabled: true } });
    expect(outline(t.root)).toBe('- button "Save" [disabled]');
  });
});

test('without a label, no empty aria-label hides its text', async () => {
  const t = await mount(FudButton, { props: fixtures.base });
  expect(t.query('button')).not.toHaveAttribute('aria-label');
});

test.each(['secondary', 'ghost', 'danger'] as const)('%s is drawn with its own class, and no other', async (variant) => {
  const t = await mount(FudButton, { props: fixtures[variant] });
  expect([...t.query('button')!.classList]).toEqual([variant]);
});
