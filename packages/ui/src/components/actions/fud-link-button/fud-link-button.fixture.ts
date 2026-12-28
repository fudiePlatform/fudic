import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-link-button.fud';

const ICON = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

export default {
  text: { href: '/docs', $content: 'Read more' },
  secondary: { href: '/docs', variant: 'secondary', $content: 'Read more' },
  ghost: { href: '/docs', variant: 'ghost', $content: 'Read more' },
  small: { href: '/docs', size: 'sm', $content: 'Read more' },
  large: { href: '/docs', size: 'lg', $content: 'Read more' },
  end: { href: '/docs', $content: `Next${ICON.replace('<svg', '<svg slot="end"')}` },
  'small-icon-alone': { href: '/docs', size: 'sm', label: 'Docs', $content: ICON },
  round: { href: '/docs', round: true, label: 'Docs', $content: ICON },
  block: { href: '/docs', block: true, $content: 'Read more' },
} satisfies Fixtures<$Props>;
