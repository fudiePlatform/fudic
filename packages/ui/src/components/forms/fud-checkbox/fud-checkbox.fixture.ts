import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-checkbox.fud';

const label = 'Weekly summary';

export default {
  base: { label, help: 'Every Monday, by email.' },
  on: { label, checked: true },
  some: { label, indeterminate: true },
  value: { label, value: 'weekly' },
  required: { label, required: true },
  error: { label, checked: true, help: 'Every Monday, by email.', error: 'Your plan does not have it.' },
  disabled: { label, checked: true, required: true, disabled: true },
  plain: { label },
  bare: {},
  link: { $content: '<label for="ok">I accept the <a href="#terms">terms</a></label>' },
  long: { label: 'I have read how you use my data, with whom you share it and how long you keep it, and I agree', help: 'You can change your mind whenever you want, and we will delete everything you have given us.' },
} satisfies Fixtures<$Props>;
