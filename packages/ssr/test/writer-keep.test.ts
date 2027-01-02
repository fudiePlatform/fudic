/** The components a page leaves as they are painted: said once, asked by whoever renders them. */

import { expect, it } from 'vitest';
import { htmlWriter } from '../src/index.js';

it('every component comes up until the page says which ones stay', () => {
  const w = htmlWriter(() => {});
  expect(w.comesUp('x-button')).toBe(true);
  w.keep(['x-button', 'x-icon']);
  expect(w.comesUp('x-button')).toBe(false);
  expect(w.comesUp('x-dialog')).toBe(true);
});
