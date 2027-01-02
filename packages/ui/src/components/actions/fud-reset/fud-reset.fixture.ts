import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-reset.fud';

export default {
  text: { $content: 'Clear' },
  disabled: { disabled: true, $content: 'Clear' },
  start: { $content: '<i slot="start" aria-hidden="true">+</i>Clear' },
  round: { round: true, label: 'Clear', $content: '+' },
  block: { block: true, $content: 'Clear' },
} satisfies Fixtures<$Props>;
