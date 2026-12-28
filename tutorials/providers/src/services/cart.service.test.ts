import { expect, test } from 'vitest';
import { createRoot, injectFrom, provideIn } from '@fudic/di';
import { Cart } from './cart.service';

// Provided as a component provides it: an inject() in one of its fields finds the container.
test('creates a Cart', () => {
  const root = createRoot();
  provideIn(root, Cart, () => new Cart());
  expect(injectFrom(root, Cart)).toBeInstanceOf(Cart);
});
