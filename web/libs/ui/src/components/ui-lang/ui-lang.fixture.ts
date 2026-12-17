import type { Fixtures } from '@fudic/terms';
import type { $Props } from './ui-lang.fud';

export default {
  base: {
    $content:
      '<a href="/en/" hreflang="en" lang="en" translate="no">English</a> <a href="/es/" hreflang="es" lang="es" translate="no">Español</a>',
  },
} satisfies Fixtures<$Props>;
