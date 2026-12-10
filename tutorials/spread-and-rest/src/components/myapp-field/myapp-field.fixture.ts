import type { Fixtures } from '@fudic/terms';
import type { $Props } from './myapp-field.fud';

export default {
  base: { label: 'Name', placeholder: 'Ana', required: true, maxlength: 20 },
} satisfies Fixtures<$Props>;
