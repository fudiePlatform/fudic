import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-icon.fud';

const PASTED = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="teal"/></svg>';

export default {
  named: { name: 'close' },
  labelled: { name: 'close', label: 'Close' },
  'empty-label': { name: 'close', label: '' },
  small: { name: 'close', size: 'sm' },
  medium: { name: 'close', size: 'md' },
  large: { name: 'close', size: 'lg' },
  pasted: { $content: PASTED },
  'pasted-labelled': { label: 'In stock', $content: PASTED },
  'pasted-large': { size: 'lg', $content: PASTED },
} satisfies Fixtures<$Props>;
