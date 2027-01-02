import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './fud-link-button.fixture';
import * as FudLinkButton from './fud-link-button.fud';

test('an empty label is no label: it does not hide the text', async () => {
  const t = await mount(FudLinkButton, { props: { href: '/docs', label: '' } });
  expect(t.query('a')).not.toHaveAttribute('aria-label');
});

test.each(['secondary', 'ghost'] as const)('%s is drawn with its own class, and no other', async (variant) => {
  const t = await mount(FudLinkButton, { props: cases[variant] });
  expect([...t.query('a')!.classList]).toEqual(['press', variant]);
});
