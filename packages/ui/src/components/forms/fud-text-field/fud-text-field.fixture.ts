import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-text-field.fud';

const label = 'Email';

export default {
  base: { label, type: 'email', help: 'We never share it.', autocomplete: 'email' },
  value: { label, value: 'ana@example.com' },
  example: { label, type: 'email', placeholder: 'name@example.com' },
  required: { label, type: 'email', required: true },
  error: { label, help: 'We never share it.', error: 'Ana is already in.' },
  disabled: { label, value: 'ana@example.com', required: true, disabled: true },
  readonly: { label, value: 'ana@example.com', readonly: true },
  rules: { label: 'Code', minlength: 4, maxlength: 6, pattern: '[0-9]+', help: 'From 4 to 6 digits.' },
  digits: { label: 'Price', inputmode: 'numeric', help: 'A whole number.' },
  slots: { label: 'Price', $content: '<b slot="start">€</b><button slot="end" type="button">Clear</button>' },
  counted: { label, help: 'Up to 10.', counter: 10 },
  bare: { type: 'email' },
  long: { label: 'The address we write to when something of your account changes', help: 'We never share it with anybody, and you can change it whenever you want.' },
} satisfies Fixtures<$Props>;
