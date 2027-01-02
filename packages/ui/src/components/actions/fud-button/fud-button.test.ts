import { describe, expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import cases from './fud-button.fixture';
import * as FudButton from './fud-button.fud';

describe.each(['ssr', 'client'] as const)('via %s', (via) => {
  test('the host hands its focus to the button', async () => {
    const t = await mount(FudButton, { via, props: cases.text });
    expect(shadowOf(t.host).delegatesFocus).toBe(true);
  });
});

test('it draws a native button, which sends no form', async () => {
  const t = await mount(FudButton, { props: cases.text });
  expect(t.query('button')).toHaveAttribute('type', 'button');
});

test('an empty label is no label: it does not hide the text', async () => {
  const t = await mount(FudButton, { props: { label: '' } });
  expect(t.query('button')).not.toHaveAttribute('aria-label');
});

test('loading is not disabled, and nothing is told when it is not loading', async () => {
  const loading = await mount(FudButton, { props: cases.loading });
  expect(loading.query('button')).not.toHaveAttribute('disabled');
  const still = await mount(FudButton, { props: cases.text });
  expect(still.query('button')).not.toHaveAttribute('aria-disabled');
  expect(still.query('[role="status"]')).toBeEmptyDOMElement();
});

test.each(['secondary', 'ghost', 'danger'] as const)('%s is drawn with its own class, and no other', async (variant) => {
  const t = await mount(FudButton, { props: cases[variant] });
  expect([...t.query('button')!.classList]).toEqual(['press', variant]);
});
