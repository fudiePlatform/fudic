import type { Fixtures } from '@fudic/terms';
import { signal } from '@fudic/core';
import type { $Props } from './myapp-display.fud';

export default {
  base: { value: signal(2) },
} satisfies Fixtures<$Props>;
