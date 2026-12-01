/**
 * `data` of `visit` is typed by the route's `load` (finding 103): the `.d.ts` fudic writes for a
 * route's `.fudapi` adds its line to `FudicRouteData`. The tests of `test/app` cannot say so, for
 * the reason `respond-types.test.ts` gives; these lines are written by hand, so `tsc` holds them.
 *
 * The visits live in a function nobody runs: what is asserted is what compiles.
 */

import { expect, expectTypeOf, test } from 'vitest';
import { visit, type DataOf } from '../src/index.js';

declare global {
  interface FudicRouteData {
    '/types/books': { readonly books: readonly { readonly title: string }[] };
    '/types/books/:id': { readonly title: string; readonly price: Promise<number> };
  }
}

test('a literal URL takes the data of the route it fits, a later field as a value or a promise', () => {
  expectTypeOf<DataOf<'/types/books'>>().toEqualTypeOf<{ readonly books: readonly { readonly title: string }[] }>();
  expectTypeOf<DataOf<'/types/books/7?tab=2'>>().toEqualTypeOf<{ readonly title: string; readonly price: number | Promise<number> }>();
  // With a locale's prefix in front, and with a trailing slash.
  expectTypeOf<DataOf<'/es/types/books/'>>().toEqualTypeOf<DataOf<'/types/books'>>();
});

test('a URL that fits no route with load, or is no literal, takes anything', () => {
  expectTypeOf<DataOf<'/nowhere'>>().toBeUnknown();
  expectTypeOf<DataOf<string>>().toBeUnknown();
});

test('what does not fit the route is a type error', () => {
  const compiles = (): unknown[] => [
    visit('/types/books', { data: { books: [{ title: 'Dune' }] } }),
    visit('/types/books/1', { data: { title: 'Dune', price: Promise.resolve(9) } }),
    // @ts-expect-error — `bookz` is no field of the route's data.
    visit('/types/books', { data: { bookz: [] } }),
    // @ts-expect-error — the price is a number.
    visit('/types/books/1', { data: { title: 'Dune', price: 'nine' } }),
  ];
  expect(compiles).toBeTypeOf('function');
});
