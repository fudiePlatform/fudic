import type { Fixtures } from '@fudic/terms';
import type { $Props } from './myapp-product.fud';

export default {
  base: { name: 'Keyboard', price: 49, badge: 'Sale' },
} satisfies Fixtures<$Props>;
