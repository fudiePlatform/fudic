import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-submit.fud';

export default {
  text: { $content: 'Send' },
  disabled: { disabled: true, $content: 'Send' },
  loading: { loading: true, loadingLabel: 'Sending', $content: '<i slot="start" aria-hidden="true">…</i>Send' },
  start: { $content: '<i slot="start" aria-hidden="true">+</i>Send' },
  round: { round: true, label: 'Send', $content: '+' },
  block: { block: true, $content: 'Send' },
} satisfies Fixtures<$Props>;
