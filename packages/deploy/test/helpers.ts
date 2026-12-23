/** What the tests of `@fudic/deploy` build apps and folders with. */

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { DeployConfig } from '@fudic/config';
import type { BuiltApp, BuiltPage, DeployUnit } from '../src/index.js';

/** A page as a test writes it: with its own list of `Link` values. */
export type ListedPage = Omit<BuiltPage, 'link'> & { readonly link: readonly string[] };

/** What a test says of an app: any field, and its pages with their lists. */
export type AppOver = Omit<Partial<BuiltApp>, 'pages' | 'links'> & { readonly pages?: readonly ListedPage[] };

/**
 * A built app with nothing in it but what `over` says. Its pages carry their lists, and the app
 * holds each list once, as the build writes `deploy.json` (`links`, a page naming its by index).
 */
export function app(over: AppOver = {}): BuiltApp {
  const links: (readonly string[])[] = [];
  const indexOf = (list: readonly string[]): number => {
    const at = links.findIndex((known) => known.join('\n') === list.join('\n'));
    return at === -1 ? links.push(list) - 1 : at;
  };
  const { pages = [], ...rest } = over;
  return {
    id: 'site',
    root: '/apps/site',
    base: '/',
    dist: '/apps/site/dist',
    server: '/apps/site/.fudic/edge/server.mjs',
    runtimePrefix: '/_fudic/',
    pageHeaders: {},
    assetsHeaders: [],
    ownFiles: { manifest: '/fudic-routes.json' },
    uploads: false,
    maxUpload: 0,
    ...rest,
    pages: pages.map((page) => ({ ...page, link: indexOf(page.link) })),
    links,
  };
}

/** `deploy` of `fudic.json`, resolved. */
export const deploy = (group: string, target = 'cloudflare', options: Record<string, unknown> = {}): DeployConfig => ({ target, group, options });

/** A unit of `apps`, carrying the runtime of `runtime` (the same apps by default). */
export const unit = (apps: readonly BuiltApp[], runtime: readonly BuiltApp[] = apps, name = 'g'): DeployUnit => ({ name, apps, runtime });

/** A fresh folder of this run. */
export const tempDir = (prefix: string): string => mkdtempSync(join(tmpdir(), `fudic-deploy-${prefix}-`));

/** Writes `files` (relative path → text) under `root`. */
export function write(root: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}
