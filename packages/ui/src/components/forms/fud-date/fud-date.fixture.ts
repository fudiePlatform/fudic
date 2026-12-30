import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-date.fud';

const label = 'Day of the visit';
const help = 'In January.';

export default {
  base: { label, help, value: '2027-01-15' },
  empty: { label },
  example: { label, placeholder: 'Choose a day' },
  started: { label, placeholder: 'Choose a day', value: '2027-01-15' },
  required: { label, required: true },
  limits: { label, help, min: '2027-01-01', max: '2027-01-31' },
  hour: { label: 'Hour', type: 'time', value: '18:30', step: 900 },
  both: { label: 'Start', type: 'datetime-local', value: '2027-01-15T18:30' },
  month: { label: 'Month', type: 'month', value: '2027-01' },
  error: { label, help, value: '2027-01-15', error: 'We are closed that day.' },
  disabled: { label, value: '2027-01-15', disabled: true },
  readonly: { label, value: '2027-01-15', readonly: true },
  bare: {},
  long: { label: 'The day you would like us to come, if it is not the same one we came last year', help: 'We come from Monday to Friday, and on Saturdays in the morning, all year but in August.' },
} satisfies Fixtures<$Props>;
