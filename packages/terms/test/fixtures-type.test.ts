/**
 * `Fixtures<P>`, the type a component's fixture satisfies (finding 70). Now that the typecheck holds
 * a fixture to its `.fud`, a component with no props — `$Props = never` — has to take `{}`.
 * What is asserted is what compiles.
 */

import { expect, expectTypeOf, test } from 'vitest';
import type { Fixtures } from '../src/index.js';

test('a component with no props takes fixtures that give none', () => {
  const none = { base: {} } satisfies Fixtures<never>;
  expectTypeOf(none.base).toEqualTypeOf<{}>();
  expect(none).toEqual({ base: {} });
});

test('one with a required prop takes only fixtures that give it', () => {
  const given = { base: { text: 'Saved.' }, children: { text: 'Hi', $content: '<b>x</b>' } } satisfies Fixtures<{ text: string }>;
  // @ts-expect-error — `text` is required.
  const missing = { base: {} } satisfies Fixtures<{ text: string }>;
  expect([given, missing]).toHaveLength(2);
});
