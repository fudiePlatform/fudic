import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-color.fud';

const label = 'Accent';
const help = 'For the links and the buttons.';

export default {
  base: { label, help, value: '#a9472a' },
  empty: { label },
  example: { label, placeholder: '#a9472a' },
  required: { label, required: true },
  error: { label, help, value: '#fafafa', error: 'It is not seen on white.' },
  disabled: { label, value: '#a9472a', disabled: true },
  readonly: { label, value: '#a9472a', readonly: true },
  bare: {},
  long: { label: 'The colour of the links and the buttons of every page of your restaurant', help: 'It has to be seen on white and on black, and you can change it whenever you want.', value: '#a9472a' },
} satisfies Fixtures<$Props>;
