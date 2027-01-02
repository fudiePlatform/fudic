import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-file.fud';

const label = 'Photos';

export default {
  base: { label, help: 'Up to 5 MB each.' },
  many: { label, multiple: true },
  bare: {},
  required: { label, required: true },
  disabled: { label, required: true, disabled: true },
  error: { label, error: 'The photo is blurred.' },
  images: { label, multiple: true, accept: 'image/*,.pdf' },
  light: { label, maxSize: '5kb' },
  three: { label, multiple: true, max: 2 },
  half: { label, multiple: true, progress: { loaded: 1024 + 1024 + 512, total: 1024 * 3, phase: 'up' } },
  long: { label: 'Photographs of the kitchen after the water came in through the ceiling', multiple: true, help: 'Any picture will do, taken with a phone or with a camera, whatever its size.' },
} satisfies Fixtures<$Props>;
