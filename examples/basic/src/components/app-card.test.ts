import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import fixtures from './app-card.fixture';
import * as AppCard from './app-card.fud';

// A component with no JavaScript (N1): the server's HTML and nothing else.

/** The heading the page gave the card, through its `heading` slot. */
function heading(t: Awaited<ReturnType<typeof mount>>): readonly string[] {
  const slot = t.query('slot[name="heading"]') as HTMLSlotElement;
  return slot.assignedElements().map((e) => `${e.tagName.toLowerCase()} ${e.textContent}`);
}

test('the featured card, from the fixture of its .fudspec', async () => {
  const t = await mount(AppCard, { props: fixtures.featured });
  expect(t.root).toBe(t.host.shadowRoot);
  expect(t.query('a')).toHaveAttribute('href', '/blog/featured');
  expect(t.query('article')).toHaveClass('card', 'highlight');
  expect(heading(t)).toEqual(['h2 Featured']);
});

test('without a variant, the default one', async () => {
  const t = await mount(AppCard, { props: fixtures.minimal });
  expect(heading(t)).toEqual(['h2 A']);
  expect(t.query('article')).not.toHaveClass('highlight');
});
