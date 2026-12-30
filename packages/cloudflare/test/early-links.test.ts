/** What a page announces on Cloudflare: first what its `103` takes, and the same for as many pages as can be. */

import { describe, expect, it } from 'vitest';
import type { BuiltApp } from '@fudic/deploy';
import { withEarlyLinks } from '../src/connector/early-links.js';

const FONT = '</assets/inter.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin';
const module = (path: string): string => `<${path}>; rel=modulepreload`;
const later = (path: string): string => `${module(path)}; fetchpriority=low`;
const preload = (path: string): string => `<${path}>; rel=preload; as=script; crossorigin`;

const early = (...links: string[][]): readonly (readonly string[])[] => withEarlyLinks({ links } as unknown as BuiltApp).links;

describe('withEarlyLinks', () => {
  it('what every page starts with goes first, as preload, and then the rest they share; what is of one page stays in its <head>', () => {
    expect(
      early(
        [FONT, module('/main-a.js'), module('/hydrate.js'), later('/signal.js'), module('/urls.js'), later('/en/nav.js')],
        [FONT, module('/main-b.js'), module('/hydrate.js'), module('/warm.js'), module('/urls.js'), later('/signal.js'), later('/es/nav.js')],
      ),
    ).toEqual([
      [FONT, preload('/hydrate.js'), preload('/urls.js'), later('/signal.js')],
      [FONT, preload('/hydrate.js'), preload('/urls.js'), later('/signal.js')],
    ]);
  });

  it('a page without JavaScript announces none, and takes none from the others', () => {
    expect(early([FONT], [FONT, module('/hydrate.js')], [])).toEqual([[FONT], [FONT, preload('/hydrate.js')], []]);
  });

  it('an app that announces nothing stays so', () => {
    expect(early()).toEqual([]);
    expect(early([])).toEqual([[]]);
  });
});
