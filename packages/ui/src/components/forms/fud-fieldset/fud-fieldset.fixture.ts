import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-fieldset.fud';

const label = 'Address';
const help = 'Where we take it.';

export default {
  base: { label, help, $content: '<label>Street <input></label>' },
  plain: { label },
  error: { label, help, error: 'We do not go there yet.' },
  long: { label: 'The address where you want us to take everything you have bought', help: 'Donaudampfschifffahrtsgesellschaftskapitän, and the rest of it.' },
} satisfies Fixtures<$Props>;
