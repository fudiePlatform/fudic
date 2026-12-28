import { expect, test } from 'vitest';
import { createRoot, injectFrom } from '@fudic/di';
import { Cart } from './cart.service';

// Built by a container, as inject(Cart) builds it: an inject() in one of its fields finds one.
test('creates a Cart', () => {
  expect(injectFrom(createRoot(), Cart)).toBeInstanceOf(Cart);
});
