import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-error.fud';

export default {
  text: { $content: 'Write your email.' },
  none: { $content: '' },
  long: { $content: 'Write_your_email_with_its_domain_and_nothing_else_because_a_long_word_has_to_fit_too' },
} satisfies Fixtures<$Props>;
