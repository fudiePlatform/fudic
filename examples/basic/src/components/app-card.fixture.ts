import type { Fixtures } from '@fudic/terms';
import type { $Props } from './app-card.fud';

// The props each criterion of app-card.fudspec mounts the card with (`props <name>`); the heading
// is the page's, so it comes as `$content`, in the card's `heading` slot.
export default {
  'long-title': {
    href: '/blog/long',
    $content: '<h2 slot="heading">A title long enough that it has to wrap onto a second line inside the card</h2>',
  },
  featured: { href: '/blog/featured', variant: 'highlight', $content: '<h2 slot="heading">Featured</h2>' },
  minimal: { href: '/', $content: '<h2 slot="heading">A</h2>' },
} satisfies Fixtures<$Props>;
