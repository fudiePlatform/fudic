import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-combobox.fud';

const label = 'Country';
const help = 'Where we send it.';
const options = [
  { value: 'es', label: 'Spain' },
  { value: 'pt', label: 'Portugal' },
  { value: 'pe', label: 'Perú', detail: 'America' },
  { value: 'fr', label: 'France' },
];
const groups = [
  { label: 'Europe', options: [{ value: 'es', label: 'Spain' }, { value: 'fr', label: 'France' }] },
  { label: 'America', options: [{ value: 'mx', label: 'Mexico' }, { value: 'pe', label: 'Perú' }] },
];

export default {
  base: { label, help, options, value: 'pt' },
  plain: { label, options },
  empty: { label, options, placeholder: 'Choose a country' },
  required: { label, options, required: true },
  error: { label, help, options, value: 'pt', error: 'We do not go there.' },
  off: { label, options: options.map((one) => (one.value === 'pt' ? { ...one, disabled: true } : one)) },
  disabled: { label, options, value: 'pt', disabled: true },
  groups: { label, groups },
  waits: { label, options, value: 'pt', wait: 300 },
  loading: { label, options: [], wait: 0, loading: true },
  none: { label, options: [], wait: 0 },
  free: { label: 'Tags', options, multiple: true, free: true },
  freeOne: { label: 'Tag', options, free: true },
  freeStarted: { label: 'Tags', options, multiple: true, free: true, values: ['es', 'quiet'] },
  many: { label, help, options, multiple: true, values: ['es', 'pt'] },
  manyEmpty: { label, options, multiple: true },
  manyMost: { label, options, multiple: true, values: ['es'], max: 2 },
  manyRequired: { label, options, multiple: true, required: true },
  manyDisabled: { label, options, multiple: true, values: ['es'], disabled: true },
  bare: { options },
  lots: { label, options: Array.from({ length: 300 }, (_, at) => ({ value: String(at), label: `Town ${at}` })) },
  long: {
    label: 'The country where you want us to send you all of what you have bought',
    help: 'You can change it until we go out with it, and then you have to call us.',
    options: [{ value: 'a', label: 'Donaudampfschifffahrtsgesellschaftskapitänswitwe and the rest of them' }],
    multiple: true,
    values: ['a'],
  },
} satisfies Fixtures<$Props>;
