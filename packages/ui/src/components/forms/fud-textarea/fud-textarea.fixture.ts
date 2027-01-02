import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-textarea.fud';

const label = 'Message';
const value = 'The door is broken';

export default {
  base: { label, help: 'A person reads it.' },
  value: { label, value },
  example: { label, placeholder: 'The lift has been out since Monday' },
  required: { label, required: true },
  error: { label, help: 'A person reads it.', error: 'We need the date.' },
  disabled: { label, value, required: true, disabled: true },
  readonly: { label, value, readonly: true },
  rules: { label, minlength: 10, maxlength: 200, help: 'From 10 to 200 characters.' },
  one: { label, rows: 1 },
  six: { label, rows: 6 },
  counted: { label, help: 'Up to 10.', counter: 10 },
  bare: {},
  long: { label: 'What happened, where it happened and who was there when it did', help: 'Write as much as you need: the box grows with the text, and nobody but us is going to read it.' },
} satisfies Fixtures<$Props>;
