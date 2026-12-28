import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-button.fud';

export default {
  base: {},
  secondary: { variant: 'secondary' },
  ghost: { variant: 'ghost' },
  danger: { variant: 'danger' },
  disabled: { disabled: true },
} satisfies Fixtures<$Props>;
