import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-segmented.fud';

const label = 'View';
const help = 'You can change it later.';
const options = [
  { value: 'a', label: 'Day' },
  { value: 'b', label: 'Week' },
  { value: 'c', label: 'Month' },
];
const [first, second, third] = options as [(typeof options)[0], (typeof options)[0], (typeof options)[0]];

export default {
  base: { label, options, help, value: 'a' },
  plain: { label, options },
  on: { label, options, value: 'a' },
  required: { label, options, required: true },
  error: { label, options, help, value: 'a', error: 'We do not have it.' },
  off: { label, options: [first, { ...second, disabled: true }, third], value: 'a' },
  disabled: { label, options, value: 'a', disabled: true },
  full: { label, options, full: true, value: 'b' },
  bare: { options },
  long: {
    label: 'How would you like it, and where are you going to be when we come?',
    help: 'You can change your mind until we go out with it.',
    options: [{ value: 'a', label: 'Appointments' }, { value: 'b', label: 'Reservations' }, { value: 'c', label: 'Cancellations' }],
    value: 'a',
  },
} satisfies Fixtures<$Props>;
