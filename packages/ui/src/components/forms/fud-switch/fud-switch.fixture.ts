import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-switch.fud';

const label = 'Email notifications';

export default {
  base: { label, help: 'Once a day at most.' },
  on: { label, checked: true },
  value: { label, value: 'daily' },
  error: { label, checked: true, help: 'Once a day at most.', error: 'Your team needs them on.' },
  disabled: { label, checked: true, disabled: true },
  plain: { label },
  bare: {},
  long: { label: 'Tell me when somebody answers something I wrote, also in the groups I have left', help: 'You can change it whenever you want, and it does not change what the others receive.' },
} satisfies Fixtures<$Props>;
