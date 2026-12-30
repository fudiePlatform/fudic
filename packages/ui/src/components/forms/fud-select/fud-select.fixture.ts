import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-select.fud';

const label = 'Country';
const help = 'Where we send it.';
const placeholder = 'Choose a country';
const options = [
  { value: 'es', label: 'Spain' },
  { value: 'pt', label: 'Portugal' },
  { value: 'fr', label: 'France' },
];

export default {
  base: { label, options, help, value: 'pt' },
  plain: { label, options },
  empty: { label, options, placeholder },
  required: { label, options, placeholder, required: true },
  error: { label, options, help, value: 'pt', error: 'We do not go there.' },
  off: { label, options: [{ value: 'es', label: 'Spain', disabled: true }, ...options.slice(1)] },
  disabled: { label, options, value: 'es', disabled: true },
  groups: {
    label,
    placeholder,
    options: [{ value: 'any', label: 'Anywhere' }],
    groups: [
      { label: 'Europe', options },
      { label: 'America', options: [{ value: 'ar', label: 'Argentina' }, { value: 'mx', label: 'Mexico' }] },
    ],
  },
  bare: { options },
  long: {
    label: 'The country where you are going to be when it comes, if it is not the one where you live',
    help: 'You can change it until we go out with it.',
    options: [{ value: 'a', label: 'The United Kingdom of Great Britain and Northern Ireland, with its islands' }],
  },
} satisfies Fixtures<$Props>;
