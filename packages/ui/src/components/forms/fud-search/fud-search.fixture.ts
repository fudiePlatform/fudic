import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-search.fud';

const label = 'Product';
const help = 'By its name or its reference.';

export default {
  base: { label, help },
  written: { label, value: 'shoes' },
  hidden: { label, hideLabel: true, help },
  required: { label, required: true },
  error: { label, help, error: 'There is nothing like that.' },
  example: { label, placeholder: 'Running shoes' },
  waits: { label, wait: 300 },
  waitsLong: { label, wait: 2500 },
  waiting: { label, $content: '<b slot="start" role="progressbar" aria-label="Searching">…</b>' },
  disabled: { label, value: 'shoes', disabled: true },
  spanish: { label, value: 'zapatos', clearLabel: 'Borrar' },
  site: { label, hideLabel: true, action: '/results' },
  siteNamed: { label, action: '/results', param: 'text', value: 'red shoes' },
  bare: {},
  long: { label: 'What you are looking for in the whole shop, by its name or by the reference on its box', help: 'With the reference you get to it at once, and with the name to all the ones that are called the same.', value: 'shoes' },
} satisfies Fixtures<$Props>;
