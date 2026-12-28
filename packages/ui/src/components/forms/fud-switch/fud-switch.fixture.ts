import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-switch.fud';

export default {
  base: { label: 'Email notifications' },
  on: { label: 'Email notifications', checked: true },
  disabled: { label: 'Email notifications', disabled: true },
} satisfies Fixtures<$Props>;
