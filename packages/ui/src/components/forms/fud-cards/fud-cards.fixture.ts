import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-cards.fud';

const label = 'Plan';
const help = 'You can change it later.';
const options = [
  { value: 'a', label: 'Basic' },
  { value: 'b', label: 'Pro' },
  { value: 'c', label: 'Company' },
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
  full: {
    label,
    value: 'b',
    options: [
      { value: 'a', label: 'Basic', detail: '5 € a month', help: 'For one person.' },
      { value: 'b', label: 'Pro', detail: '15 € a month', help: 'For a team of up to ten people, with its history.' },
      { value: 'c', label: 'Company', detail: 'Ask us', help: 'As many as you are.' },
    ],
  },
  many: { label: 'Extras', help: 'Up to two.', options, multiple: true, values: ['a'], max: 2 },
  manyRequired: { label: 'Extras', options, multiple: true, required: true },
  manyError: { label: 'Extras', options, multiple: true, values: ['a'], error: 'There is none left.' },
  manyDisabled: { label: 'Extras', options, multiple: true, values: ['a'], disabled: true },
  two: { label, options, columns: 2, value: 'a' },
  bare: { options },
  long: {
    label: 'How would you like it, and where are you going to be when we come?',
    help: 'You can change your mind until we go out with it.',
    options: [{ value: 'a', label: 'At the door of your house, or with a neighbour if you are not in', help: 'We call you half an hour before we come, so that somebody can open the door.' }, { value: 'b', label: 'Donaudampfschifffahrtsgesellschaftskapitän' }],
    value: 'a',
  },
} satisfies Fixtures<$Props>;
