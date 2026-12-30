import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-code.fud';

const label = 'Code';
const help = 'We have sent it to your phone.';

export default {
  base: { label, help },
  written: { label, value: '123456' },
  half: { label, value: '123' },
  letters: { label, letters: true, length: 5 },
  required: { label, required: true },
  error: { label, help, value: '123456', error: 'That is not the code.' },
  disabled: { label, value: '123456', disabled: true },
  bare: {},
  long: { label: 'The code we have sent to the phone that you gave us when you signed up', help: 'It may take a minute. If it does not come, ask for another one.', length: 8 },
} satisfies Fixtures<$Props>;
