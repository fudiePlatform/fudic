/**
 * What search engines and agents read about the whole website: `sitemap.xml`, `llms.txt` and the
 * ARD catalogue, in the `dist` of the app at `/`.
 *
 * The map needs the pages of every app and each app has a build of its own, in any order. So all
 * of them use this plugin: each build, when it ends, writes the map if every app is there.
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ardOf } from './ard';
import { llmsOf } from './llms';
import { distOf, readPages, type AppName, type Params } from './pages';
import { sitemapOf } from './sitemap';

/** The two paths a consumer of ARD reads: the same document. */
const ARD_PATHS = ['.well-known/ard.json', '.well-known/ai-catalog.json'];

/** The routes with a parameter, and every value it takes. */
async function paramsOf(): Promise<Params> {
  const catalogue = new URL('../../packages/diagnostics/dist/src/index.js', import.meta.url).href;
  const { liveCodes } = (await import(catalogue)) as { liveCodes(): readonly { readonly code: string }[] };
  return { '/docs/reference/diagnostics/:code': liveCodes().map(({ code }) => code) };
}

interface BuildContext {
  emitFile(file: { type: 'asset'; fileName: string; source: string }): string;
  info(message: string): void;
}

export function discovery(app: AppName) {
  return {
    name: 'web:discovery',
    apply: 'build' as const,
    buildStart(this: BuildContext): void {
      if (app !== 'site') return;
      const source = ardOf();
      for (const fileName of ARD_PATHS) this.emitFile({ type: 'asset', fileName, source });
    },
    closeBundle: {
      order: 'post' as const,
      sequential: true,
      async handler(this: BuildContext): Promise<void> {
        const pages = readPages(await paramsOf());
        if (pages === undefined) {
          this.info('sitemap.xml and llms.txt wait for the build of the other apps');
          return;
        }
        writeFileSync(join(distOf('site'), 'sitemap.xml'), sitemapOf(pages));
        writeFileSync(join(distOf('site'), 'llms.txt'), llmsOf(pages));
      },
    },
  };
}
