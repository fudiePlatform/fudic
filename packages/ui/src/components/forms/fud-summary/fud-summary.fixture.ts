import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-summary.fud';

const email = { path: 'email', message: 'Write your email.', href: '#email' };
const closed = { path: '', message: 'Sign-ups are closed today.' };

export default {
  none: { label: 'Check these fields:' },
  one: { issues: [email] },
  several: { label: 'Check these fields:', issues: [closed, email, { path: 'day', message: 'Choose a day.', href: '#day' }] },
  form: { issues: [closed] },
  long: {
    label: 'Check these fields before you send it again:',
    issues: [{ path: 'email', message: 'Write_your_email_with_its_domain_and_nothing_else_because_a_long_word_has_to_fit_too', href: '#email' }],
  },
} satisfies Fixtures<$Props>;
