import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-slider.fud';

const label = 'Distance';
const help = 'From where you are.';

export default {
  base: { label, help, value: 20, max: 50, unit: 'km' },
  both: { label: 'Price', range: true, value: 20, end: 80, unit: '€' },
  together: { label: 'Price', range: true, value: 100, end: 100 },
  error: { label, help, value: 20, error: 'There is nothing that near.' },
  disabled: { label, value: 20, disabled: true },
  bothDisabled: { label: 'Price', range: true, disabled: true },
  bare: {},
  long: { label: 'How far you would go for a table with a view, counting the way back home', help, value: 20000, max: 50000, range: true, end: 40000, unit: 'kilometres' },
} satisfies Fixtures<$Props>;
