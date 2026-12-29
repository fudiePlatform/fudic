import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-radio.fud';

const label = 'Shipping';
const help = 'You can change it later.';
const options = [
  { value: 'a', label: 'At home' },
  { value: 'b', label: 'At the shop' },
  { value: 'c', label: 'By post' },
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
  hints: { label, options: [{ value: 'a', label: 'At home', help: 'In two days.' }, { value: 'b', label: 'At the shop', help: 'From tomorrow, from 10 to 20.' }], value: 'a' },
  inline: { label, options, inline: true, value: 'a' },
  bare: { options },
  long: {
    label: 'How would you like it, and where are you going to be when we come?',
    help: 'You can change your mind until we go out with it.',
    options: [{ value: 'a', label: 'At the door of your house, or with a neighbour if you are not in', help: 'We call you half an hour before we come, so that somebody can open the door.' }, { value: 'b', label: 'Donaudampfschifffahrtsgesellschaftskapitän' }],
    value: 'a',
  },
} satisfies Fixtures<$Props>;
