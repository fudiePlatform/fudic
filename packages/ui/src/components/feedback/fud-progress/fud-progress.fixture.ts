import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-progress.fud';

const label = 'Uploading invoice.pdf';

export default {
  base: { label, value: 30, max: 120 },
  unknown: { label },
  noTotal: { label, value: 30, max: null },
  over: { label, value: 150, max: 100 },
  below: { label, value: -5, max: 100 },
  empty: { label, value: 0, max: 0 },
  almost: { label, value: 999, max: 1000 },
  bare: { label, value: 50, max: 100, bare: true },
  small: { label, value: 50, max: 100, bare: true, size: 'sm' },
  long: { label: 'Uploading photographs-of-the-kitchen-after-the-water-came-in-through-the-ceiling-2026-12-30.jpeg', value: 50, max: 100 },
} satisfies Fixtures<$Props>;
