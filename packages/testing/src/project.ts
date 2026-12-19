/**
 * The project under test as `vite dev` sees it: its root, its `base`, its routes and its
 * `_error.fud`, discovered once per test file with the plugin's own routing (§4.9), and the
 * locale a module is compiled for when the app has `locales` (SDD-58 §4.6).
 */

import { dirname, resolve } from 'node:path';
import {
  ApiProject,
  discoverRoutes,
  nodeConfigIo,
  readProject,
  resolveOptions,
  withLocale,
  type FudicOptions,
  type RouteBuild,
} from '@fudic/vite/harness';
import { DEFAULT_LOCALE } from '@fudic/conventions';
import { inject } from 'vitest';
import { OPTIONS_KEY, ROOT_KEY } from './constants.js';

declare module 'vitest' {
  export interface ProvidedContext {
    fudicOptions: FudicOptions & { readonly base: string };
  }
}

export interface Project {
  readonly root: string;
  readonly base: string;
  readonly routes: readonly RouteBuild[];
  /** `_error.fud`, when the project has one. */
  readonly errorPage: RouteBuild | undefined;
  /** Whether the app declares a `.fudapi` of its own: only then is there a server root (SDD-60 §4.4). */
  readonly api: boolean;
  /**
   * The app's first locale, when it has two or more: what a component is mounted in, by its tag.
   * With one it is absent and nothing is tagged, as in `vite dev`: the plugin compiles the
   * untagged module for that locale (SDD-71).
   */
  readonly locale: string | undefined;
  /** The language of its documents: its first locale, `DEFAULT_LOCALE` when it declares none (SDD-71). */
  readonly lang: string;
  /** Its locales, as `fudic.json` declares them; empty when it declares none. */
  readonly locales: readonly string[];
  /** Whether its first locale carries its prefix too (`prefixFirstLocale`); else it is at the root. */
  readonly prefixFirst: boolean;
}

let project: Project | undefined;

/** The project of this test run. */
export function projectOf(): Project {
  if (project === undefined) {
    const root = inject(ROOT_KEY);
    const { base, ...options } = inject(OPTIONS_KEY);
    const config = readProject(root, false, nodeConfigIo()).config;
    const locales = config?.locales;
    const prefixFirst = config?.prefixFirstLocale === true;
    // What each route's `.fudapi` declares, as the plugin reads it: `load`, `paths`, `layout`.
    const contracts = new ApiProject(root);
    const found = discoverRoutes(
      root,
      resolveOptions(options, base).options,
      locales,
      (fud) => (href) => contracts.page(resolve(dirname(fud), href)),
      undefined,
      prefixFirst,
    );
    // A `.fudapi` of only pipes needs no root (SDD-71 §3.3), the plugin's own rule.
    const api = contracts.hasRoot();
    // One locale tags nothing (SDD-71): the plugin compiles the untagged module for it.
    const locale = locales === undefined || locales.length < 2 ? undefined : locales[0];
    project = { root, base, routes: found.routes, errorPage: found.errorPage, api, locale, lang: locales?.[0] ?? DEFAULT_LOCALE, locales: locales ?? [], prefixFirst };
  }
  return project;
}

/** `id` as the module compiled for `locale` — the project's, unless named — or as it is for none. */
export function localized(id: string, locale = projectOf().locale): string {
  return locale === undefined ? id : withLocale(id, locale);
}
