import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-number.fud';

const label = 'Guests';
const help = 'From 1 to 10.';

export default {
  base: { label, help, min: 1, max: 10, value: 2 },
  empty: { label, min: 1, max: 10 },
  required: { label, min: 1, max: 10, required: true },
  example: { label, placeholder: '2' },
  error: { label, help, value: 2, error: 'There is no room for two.' },
  last: { label, min: 1, max: 10, value: 10 },
  cents: { label: 'Price', min: 0, step: 0.05, value: 1, $content: '<span slot="end">€</span>' },
  disabled: { label, value: 2, disabled: true },
  readonly: { label, value: 2, readonly: true },
  stepper: { label, help, variant: 'stepper', min: 1, max: 4, value: 2 },
  stepperEmpty: { label, variant: 'stepper', min: 1, max: 4 },
  stepperDisabled: { label, variant: 'stepper', value: 2, disabled: true },
  bare: {},
  long: { label: 'How many of you are coming, counting the children who need a chair of their own', help: 'You can change it until the day before, and there is nothing to pay if fewer of you come.', value: 2 },
} satisfies Fixtures<$Props>;
