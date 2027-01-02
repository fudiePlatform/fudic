import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-spinner.fud';

export default {
  plain: {},
  labelled: { label: 'Loading' },
  'empty-label': { label: '' },
  small: { size: 'sm' },
  medium: { size: 'md' },
  large: { size: 'lg' },
} satisfies Fixtures<$Props>;
