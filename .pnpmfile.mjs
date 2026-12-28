/**
 * What every published package says of itself in the same words: the Node it needs, which is the one of
 * this repo, the website and what Fudic is. Written here once, over what each `package.json` has. pnpm
 * calls it as it packs, for a release and for the local registry alike.
 */

import { readFileSync } from 'node:fs';

const { engines } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));

export const hooks = {
  beforePacking: (manifest) => ({
    ...manifest,
    engines: { node: engines.node, ...manifest.engines },
    homepage: 'https://fudic.dev',
    keywords: [...new Set([...(manifest.keywords ?? []), 'bff', 'backend-for-frontend'])],
  }),
};
