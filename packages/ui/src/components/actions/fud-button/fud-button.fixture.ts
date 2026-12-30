import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-button.fud';

const ICON = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const AT_START = ICON.replace('<svg', '<svg slot="start"');
const AT_END = ICON.replace('<svg', '<svg slot="end"');

export default {
  text: { $content: 'Save' },
  secondary: { variant: 'secondary', $content: 'Save' },
  ghost: { variant: 'ghost', $content: 'Save' },
  danger: { variant: 'danger', $content: 'Delete' },
  small: { size: 'sm', $content: 'Save' },
  medium: { size: 'md', $content: 'Save' },
  large: { size: 'lg', $content: 'Save' },
  disabled: { disabled: true, $content: 'Save' },
  loading: { loading: true, $content: `<i slot="start" aria-hidden="true">…</i>Save` },
  'loading-in-spanish': { loading: true, loadingLabel: 'Guardando', $content: 'Guardar' },
  start: { $content: `${AT_START}Add` },
  end: { $content: `Next${AT_END}` },
  'icon-alone': { label: 'Add', $content: ICON },
  'small-icon-alone': { size: 'sm', label: 'Add', $content: ICON },
  round: { round: true, label: 'Add', $content: ICON },
  block: { block: true, $content: 'Save' },
} satisfies Fixtures<$Props>;
