import { describe, expect, test } from 'vitest';
import { mount } from '../../src/index.js';
import { Cart, SHELF } from './src/services/cart';
import * as XProduct from './src/components/x-product.fud';
import * as XAisle from './src/components/x-aisle.fud';

const cart = [{ provide: Cart, use: () => new Cart() }];
const shelf = { provide: SHELF, use: () => 'Tea' };

// Finding 86: a component that injects what only an ancestor provides cannot be mounted alone,
// and the error says who injects it and how the test gives it.
describe('a provided service the test does not give', () => {
  test('names the component that injects it and the providers that give it, on both roads', async () => {
    for (const via of ['ssr', 'client'] as const) {
      await expect(mount(XProduct, { via })).rejects.toThrow(
        'mount(<x-product>): <x-product> injects Cart and nothing registers it: in the app an ancestor provides it, ' +
          'so the test gives it: mount(XProduct, { providers: [{ provide: Cart, use: () => new Cart() }] })',
      );
    }
  });

  test('names a component inside the one mounted', async () => {
    await expect(mount(XAisle, { providers: [shelf] })).rejects.toThrow(
      'mount(<x-aisle>): <x-product> injects Cart and nothing registers it: in the app an ancestor provides it, ' +
        'so the test gives it: mount(XAisle, { providers: [{ provide: Cart, use: () => new Cart() }] })',
    );
  });

  test('a token, whose name is not its import, gets the hint with no constructor', async () => {
    await expect(mount(XAisle)).rejects.toThrow(
      'mount(<x-aisle>): <x-aisle> or a component inside it injects shelf and nothing registers it: in the app an ' +
        'ancestor provides it, so the test gives it: mount(XAisle, { providers: [{ provide: shelf, use: () => … }] })',
    );
  });

  test('an error of another kind goes through as it is', async () => {
    const broken = {
      provide: SHELF,
      use: (): string => {
        throw new Error('broken shelf');
      },
    };
    await expect(mount(XAisle, { providers: [broken, ...cart] })).rejects.toThrow(/^broken shelf$/u);
  });

  test('given, it mounts', async () => {
    const t = await mount(XProduct, { providers: cart });
    expect(t.query('p')).toHaveTextContent('Items: 0');
    const aisle = await mount(XAisle, { providers: [shelf, ...cart] });
    expect(aisle.query('strong')).toHaveTextContent('Tea');
  });
});
