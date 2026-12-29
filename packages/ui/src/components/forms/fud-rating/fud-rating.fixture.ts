import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-rating.fud';

const label = 'The food';

export default {
  base: { label, value: 3, help: 'From one to five.' },
  plain: { label },
  required: { label, required: true },
  error: { label, value: 3, error: 'You have already given yours.' },
  disabled: { label, value: 3, disabled: true },
  shown: { label, value: 4.3, readonly: true, help: '212 opinions' },
  half: { value: 2.5, readonly: true },
  unrated: { readonly: true },
  ten: { label, max: 10, value: 7 },
  bare: {},
} satisfies Fixtures<$Props>;
