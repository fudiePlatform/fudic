/**
 * What every scaffolding command shares: the guard rails it refuses on, and the tree of an
 * app (SDD-22 §6.1, SDD-44 §4.2).
 *
 * It exists so that `fudic new` and `fudic new --workspace` write the SAME app from the same
 * code. Two builders producing "the same" tree is two trees the day one of them gains a file,
 * and criterion 2 — the standalone project unchanged, byte for byte — would then be a test of
 * a copy rather than of the thing it copies.
 */

import { CONFIG_FILE, HEADERS_FILES, HEADERS_TEMPLATES, ID_PATTERN, PAGE_HEADERS_WITHOUT_SW, PREFIX_PATTERN, assetsHeadersTemplate } from '@fudic/config';
import { AVAILABLE_TARGETS as DEPLOY_TARGETS } from '@fudic/deploy/host';
import { FUD0443, FUD0447, FUD0725 } from '@fudic/diagnostics';
import { API_TYPES_DIR, BROWSER_DIR, COMPONENTS_DIR, DEFAULT_LOCALE, LAYOUTS_DIR, ROUTES_DIR, SERVER_DIR } from '@fudic/conventions';
import { GLOBALS_DTS, GLOBALS_FILE_NAME } from '@fudic/language-core';
import { absolute, hrefBetween, joinPosix } from '../paths.js';
import { FUDIC_VERSION, targetChange, TYPESCRIPT_VERSION, VITE_VERSION, VITEST_VERSION } from '../project.js';
import { componentTest, layoutTest, localesField, pageTest, prefixField, renderSectionBlocks, renderTemplate, viteSettings } from '../templates.js';
import { ENV_DECLARATION, ENV_FILE } from './spec.js';
import { GUIDE_PACKAGE } from './guide-files.js';
import { BRAND_DIR, BRAND_LIB, brandFiles, brandHead } from './brand.js';
import { suggestTag } from '../tag.js';
import { LIBS_DIR } from '../workspace/place.js';
import type { ReadIo } from '../io.js';
import type { AppLayout, BaseOptions, CliError, FileChange, NewOptions } from '../types.js';

/** `static`, and every target fudic publishes a connector for. Anything else is rejected, never ignored (§4.6). */
export const AVAILABLE_TARGETS: readonly string[] = DEPLOY_TARGETS;

/** One file of a scaffold: where it goes, and what is in it — text, or bytes copied as they are. */
export type ScaffoldFile = readonly [string, string | Uint8Array];

/** Where a project tree hangs, and what it is called once it is there. */
export interface ProjectSite {
  /** The directory the tree hangs from, relative to `cwd`. */
  readonly dir: string;
  /** The npm name written into its `package.json`. */
  readonly pkgName: string;
  /**
   * The relative path from `dir` up to the workspace root, or `null` for a standalone
   * project.
   *
   * It decides the two files §4.6 keeps in exactly one place: the ambient declarations and
   * the strict TypeScript config. N copies of a generated file is N places that diverge the
   * day `GLOBALS_DTS` changes version, and the "do not edit" banner does not protect against
   * that.
   */
  readonly up: string | null;
  /**
   * The extra `dependencies` entries `--uses` asked for, already rendered (§4.7). `''` for a
   * project that uses nothing, which leaves the `package.json` exactly as it was.
   */
  readonly uses: string;
  /**
   * Whether it depends on `@fudic/guide`, the style guide fudic.dev uses. `false` in a workspace
   * with a copy of its own (`fudic g guide`): the project depends on that one instead.
   */
  readonly guide: boolean;
  /**
   * Where a workspace app is served and the port it takes on its own (BUG-50 §4.5). Absent for
   * a standalone app and for the first app of a workspace: `/` on Vite's port.
   */
  readonly serve?: { readonly base: string; readonly port: number };
  /**
   * Where its layout links the brand from in a workspace (SDD-89 §3.2): `@@scope/brand`. A
   * standalone app has its own, in `src/brand/`; absent in a workspace with no brand library.
   */
  readonly brand?: string;
  /**
   * Whether its home is the welcome page (CLI-33): the first app `fudic new` creates, unless
   * `--bare`. Absent for the apps `fudic g app` adds, whose home is a bare `<h1>`: a welcome page
   * in each would be one more page and one more component to delete every time.
   */
  readonly welcome?: boolean;
}

/**
 * `--locale` as `fudic.json` keeps it (SDD-71 §3.6): canonical BCP 47, `es-es` → `es-ES`, read
 * the way the config reader reads `locales`. `undefined` when it is not a tag.
 */
export function canonicalLocale(tag: string): string | undefined {
  try {
    return Intl.getCanonicalLocales(tag)[0];
  } catch {
    return undefined;
  }
}

/** `null` when the field is usable. An empty `prefix` is the field being absent, not a value. */
function invalidField(field: string, value: string, pattern: RegExp): CliError | null {
  if (field === 'prefix' && value === '') return null;
  if (pattern.test(value)) return null;
  return FUD0725({ file: CONFIG_FILE, problem: 'flag', field, value, pattern: pattern.source });
}

/**
 * The single error that makes a scaffold refuse to run, or `null`.
 *
 * The config fields are checked BEFORE anything is written, because the command refuses to
 * write a `fudic.json` its own reader would reject: a project whose id does not match is one
 * whose build fails on its first run, with a diagnostic about a file the user never opened.
 */
export function scaffoldRefusal(
  name: string,
  opts: NewOptions,
  io: ReadIo,
): CliError | null {
  if (!AVAILABLE_TARGETS.includes(opts.target)) {
    return FUD0447({ target: opts.target, available: [...AVAILABLE_TARGETS] });
  }

  const badField =
    invalidField('id', opts.id, ID_PATTERN) ?? invalidField('prefix', opts.prefix, PREFIX_PATTERN);
  if (badField !== null) return badField;
  if (opts.locale !== undefined && canonicalLocale(opts.locale) === undefined) {
    return FUD0725({ file: CONFIG_FILE, problem: 'flag', field: 'locale', value: opts.locale, pattern: 'a BCP 47 tag, like es or en-US' });
  }

  const root = absolute(opts.cwd, name);
  if (io.exists(root) && io.list(root).length > 0 && !opts.force) {
    return FUD0443({ file: name, target: 'directory' });
  }
  return null;
}

/**
 * The `.d.ts` the plugin generates from each `.fudapi` (SDD-60 §3.11). Named in the `include`
 * because `**` never walks into a dot folder: without it the handlers in `src/server` cannot
 * see `fudic:<id>`.
 */
const API_TYPES_GLOB = `${API_TYPES_DIR}/**/*.d.ts`;

/** What keeps an empty folder in git. */
const KEEP = '.gitkeep';

/** The `tsconfig.json` of a project: its own, or the workspace base plus an `include`. */
export function tsconfigFor(site: Pick<ProjectSite, 'up'>): string {
  if (site.up === null) return renderTemplate('tsconfig.json.tmpl', { apiTypes: API_TYPES_GLOB });
  return renderTemplate('workspace/tsconfig.project.json.tmpl', {
    apiTypes: API_TYPES_GLOB,
    base: `${site.up}/tsconfig.base.json`,
    globals: `${site.up}/${GLOBALS_FILE_NAME}`,
  });
}

/**
 * The tree of an app: the tooling files in its root, the layout, and a root route wired to
 * it with `<link rel="layout">`.
 *
 * The Service Worker itself is NOT among them: the plugin emits `fudic-sw.js`, and the
 * project only declares the policy (SDD-20 §4.7).
 */
export function appFiles(site: ProjectSite, opts: NewOptions): readonly ScaffoldFile[] {
  const indexFile = joinPosix(site.dir, ROUTES_DIR, 'index.fud');
  const frame = frameOf(site.dir, opts.layout, indexFile);
  // `scaffoldRefusal` already refused one that is not a tag.
  const locale = opts.locale === undefined ? undefined : canonicalLocale(opts.locale);
  const lang = locale ?? DEFAULT_LOCALE;
  // The brand: its own in a standalone app, the workspace's library otherwise.
  const brand = site.up === null ? '../brand' : site.brand;

  return [
    [
      joinPosix(site.dir, 'package.json'),
      renderTemplate('package.json.tmpl', {
        name: site.pkgName,
        version: FUDIC_VERSION,
        viteVersion: VITE_VERSION,
        vitestVersion: VITEST_VERSION,
        tsVersion: TYPESCRIPT_VERSION,
        uses: site.uses,
        guide: site.guide ? `\n    ${GUIDE_DEPENDENCY},` : '',
        // The MCP server where the repository is: the workspace carries its own.
        mcp: site.up === null ? `\n    "@fudic/mcp": "${FUDIC_VERSION}",` : '',
      }),
    ],
    [
      joinPosix(site.dir, 'vite.config.ts'),
      renderTemplate('vite.config.ts.tmpl', {
        routesDir: ROUTES_DIR,
        settings: site.serve === undefined ? '' : viteSettings(site.serve.base, site.serve.port),
      }),
    ],
    ...testingFiles(site.dir),
    [
      joinPosix(site.dir, 'README.md'),
      renderTemplate('README.md.tmpl', {
        name: site.pkgName,
        project: projectFlag(site),
        prefix: opts.prefix,
        frame: frameLine(frame),
        guide: guideLine(site),
        routesDir: ROUTES_DIR,
        componentsDir: COMPONENTS_DIR,
        ...readmeSwLines(opts.sw),
      }),
    ],
    [joinPosix(site.dir, '.gitignore'), renderTemplate('gitignore.tmpl', {})],
    [
      joinPosix(site.dir, CONFIG_FILE),
      renderTemplate('fudic.json.tmpl', {
        id: opts.id,
        prefix: prefixField(opts.prefix),
        locales: localesField(locale),
        server: SERVER_DIR,
        browser: BROWSER_DIR,
      }),
    ],
    [joinPosix(site.dir, 'tsconfig.json'), tsconfigFor(site)],
    // The ambient declarations the templates are typed against, written from the same
    // constant the language server mounts in memory (SDD-23 §3.3), so the editor and `tsc`
    // can never disagree about what `props<T>()` or `$text` mean. Inside a workspace they
    // are at the root instead, once (§4.6).
    // So is the `.gitattributes`: it is the repository's.
    ...(site.up === null
      ? ([
          [joinPosix(site.dir, GLOBALS_FILE_NAME), GLOBALS_DTS],
          [joinPosix(site.dir, '.gitattributes'), renderTemplate('gitattributes.tmpl', {})],
          ...agentFiles(site.dir),
        ] as const)
      : []),
    ...(opts.sw ? swFiles(site.dir) : []),
    // The headers of its pages and of its static files (SDD-84 §3.5): the text a missing file
    // reads as, so what the app serves is in front of its author. The assets block is Vite's
    // `assetsDir`, which the scaffolded config leaves at its default.
    [joinPosix(site.dir, HEADERS_FILES.page), opts.sw ? HEADERS_TEMPLATES.page : PAGE_HEADERS_WITHOUT_SW],
    [joinPosix(site.dir, HEADERS_FILES.assets), assetsHeadersTemplate(opts.sw)],
    ...(frame.own === null
      ? []
      : ([
          [
            joinPosix(site.dir, LAYOUTS_DIR, `${frame.own}.fud`),
            renderTemplate('layout.fud', {
              lang,
              brand: brandHead(brand),
              renderHead: '    @RenderHead()\n',
              sections: renderSectionBlocks([]),
            }),
          ],
          [joinPosix(site.dir, LAYOUTS_DIR, `${frame.own}.test.ts`), layoutTest(`${frame.own}.fud`)],
        ] as const)),
    ...(site.welcome === true
      ? welcomeFiles(site, opts, frame)
      : ([[indexFile, renderTemplate('route.fud', { layoutHref: frame.href, code: '', title: 'Home', sections: '' })]] as const)),
    [joinPosix(site.dir, ROUTES_DIR, 'index.test.ts'), pageTest('/')],
    // Where the handlers of the `.fudapi` go, and the halves that run in the browser
    // (SDD-60 §3.15): empty, and named in `fudic.json` so moving them is one line.
    [joinPosix(site.dir, SERVER_DIR, KEEP), ''],
    [joinPosix(site.dir, BROWSER_DIR, KEEP), ''],
    ...(site.up === null ? brandFiles(joinPosix(site.dir, BRAND_DIR)) : []),
  ];
}

/** What the policy of a Service Worker is: the files `fudic new --sw` and `fudic g sw` write. */
export const SW_FILES = ['sw.json', HEADERS_FILES.sw] as const;

/**
 * The Service Worker of an app (SDD-20 §4.7, SDD-84 §3.5): what it caches and the headers of
 * `/fudic-sw.js`. Only its policy: the plugin emits the worker itself. `fudic new --sw`,
 * `fudic g app --sw` and `fudic g sw` all write it from here, so the three are the same two files.
 */
export function swFiles(dir: string): readonly ScaffoldFile[] {
  return [
    [joinPosix(dir, SW_FILES[0]), renderTemplate('sw.json.tmpl', {})],
    [joinPosix(dir, SW_FILES[1]), HEADERS_TEMPLATES.sw],
  ];
}

/** The README's lines about the Service Worker: its files, or how to add it. */
function readmeSwLines(sw: boolean): { readonly sw: string; readonly headers: string } {
  if (sw) {
    return {
      sw: '- `sw.json`: what the Service Worker caches; delete it and `sw.headers` for no Service Worker.',
      headers: '- `page.headers`, `sw.headers` and `assets.headers`: the headers of its pages (the CSP among them), of its Service Worker and of its static files. What is in them is what is sent.',
    };
  }
  return {
    sw: '- No Service Worker: `fudic g sw` adds one, with its `sw.json` and `sw.headers`.',
    headers: '- `page.headers` and `assets.headers`: the headers of its pages (the CSP among them) and of its static files. What is in them is what is sent.',
  };
}

/**
 * The welcome page (CLI-33): the home, and the one component it shows working, in its folder with
 * its unit test. The page names the app's own files, so what it lists is what is there.
 */
function welcomeFiles(site: ProjectSite, opts: NewOptions, frame: Frame): readonly ScaffoldFile[] {
  const name = site.dir.slice(site.dir.lastIndexOf('/') + 1);
  const tag = suggestTag(opts.prefix, name, 'counter');
  const indexFile = `${ROUTES_DIR}/index.fud`;
  const counterDir = `${COMPONENTS_DIR}/${tag}`;
  const counterFile = `${counterDir}/${tag}.fud`;
  const spans = (command: string): string => command.split(' ').map((word) => `<span>${word}</span>`).join(' ');
  const standalone = site.up === null;
  const files: readonly (readonly [string, string])[] = [
    [indexFile, 'This page, at /'],
    [`${ROUTES_DIR}/index.test.ts`, 'Its unit test'],
    [`${counterDir}/`, 'The counter above. Every component gets a folder of its own'],
    frame.own === null
      ? [frame.href, "The layout every page is written into; it is not this app's"]
      : [`${LAYOUTS_DIR}/${frame.own}.fud`, 'The &lt;html&gt; around every page'],
    standalone ? [`${BRAND_DIR}/`, 'The favicon and the font'] : [`../../${LIBS_DIR}/${BRAND_LIB}/`, 'The favicon and the font, shared by the workspace'],
    [CONFIG_FILE, opts.prefix === '' ? "The app's id" : `The app's id, and the prefix of its tags: ${opts.prefix}-`],
    [HEADERS_FILES.page, 'The CSP and the headers of every page'],
    [HEADERS_FILES.assets, 'The cache of the static files'],
    ...(opts.sw ? ([[SW_FILES.join(', '), 'What the Service Worker caches, and its headers']] as const) : []),
    standalone ? ['AGENTS.md, .mcp.json', 'For your coding agent'] : ['AGENTS.md, .mcp.json', 'At the root of the workspace, for your coding agent'],
  ];
  return [
    [
      joinPosix(site.dir, indexFile),
      renderTemplate('welcome/index.fud', {
        layoutHref: frame.href,
        counterHref: hrefBetween(joinPosix(site.dir, indexFile), joinPosix(site.dir, counterFile)),
        counterDir,
        counterFile,
        indexFile,
        routesDir: `${ROUTES_DIR}/`,
        name,
        tag,
        test: spans(`fudic test${projectFlag(site)}`),
        spec: `fudic spec${projectFlag(site)}`,
        // The description on a line of its own: short whatever the path, as `fudic fmt` leaves it.
        // The item is a grid, so the line break shows nowhere.
        files: files.map(([file, what]) => `        <li><code>${file}</code>\n          ${what}</li>`).join('\n'),
      }),
    ],
    [joinPosix(site.dir, counterFile), renderTemplate('welcome/counter.fud', { tag })],
    [joinPosix(site.dir, counterDir, `${tag}.test.ts`), componentTest(tag, false)],
  ];
}

/** What frames an app's pages: the name of its own layout, if any, and the href its home links. */
interface Frame {
  readonly own: string | null;
  readonly href: string;
}

function frameOf(dir: string, layout: AppLayout, indexFile: string): Frame {
  if ('href' in layout) return { own: null, href: layout.href };
  return { own: layout.own, href: hrefBetween(indexFile, joinPosix(dir, LAYOUTS_DIR, `${layout.own}.fud`)) };
}

/** `"@fudic/guide": "<version>"`, an entry of a `dependencies` block, already quoted for JSON. */
export const GUIDE_DEPENDENCY = `${JSON.stringify(GUIDE_PACKAGE)}: ${JSON.stringify(FUDIC_VERSION)}`;

/** The README's line about the style guide: `@fudic/guide`, or the workspace's copy of it. */
function guideLine(site: ProjectSite): string {
  const adopt = 'a component adopts its pieces by name, `shadowrootadoptedstylesheets="button"`';
  return site.guide
    ? `- The style guide is \`${GUIDE_PACKAGE}\`, the one fudic.dev uses: every page receives it; ${adopt}. \`fudic guide list\` shows its pieces and \`fudic guide eject <piece>\` makes one your own.`
    : `- The style guide is the workspace's own copy of \`${GUIDE_PACKAGE}\`: every page links it; ${adopt}.`;
}

/** The README's line about the frame of the pages. */
function frameLine(frame: Frame): string {
  if (frame.own !== null) {
    return `- \`${LAYOUTS_DIR}/${frame.own}.fud\`: the frame every page is written into, and \`${frame.own}.test.ts\` its unit test.`;
  }
  return `- \`${frame.href}\`: the layout every page is written into; it is not this app's.`;
}

/**
 * What lets a project — an app or a library — run its unit tests and its `.fudspec` criteria
 * from the first minute (BUG-50 §4.2): the vitest config, and the declaration that lets a test
 * or a fixture import a `.fud`.
 */
/**
 * What lets an agent work on the project with fudic (SDD-77 §3.7): the MCP server configured for
 * Claude Code, and the three lines that tell any agent to use it. At the root of the repository:
 * the app's, or the workspace's.
 */
export function agentFiles(dir: string): readonly ScaffoldFile[] {
  return [
    [joinPosix(dir, '.mcp.json'), renderTemplate('agent/mcp.json.tmpl', {})],
    [joinPosix(dir, 'AGENTS.md'), renderTemplate('agent/AGENTS.md.tmpl', {})],
    [joinPosix(dir, 'CLAUDE.md'), renderTemplate('agent/CLAUDE.md.tmpl', {})],
  ];
}

export function testingFiles(dir: string): readonly ScaffoldFile[] {
  return [
    [joinPosix(dir, 'vitest.config.ts'), renderTemplate('vitest.config.ts.tmpl', {})],
    [joinPosix(dir, ENV_FILE), ENV_DECLARATION],
  ];
}

/**
 * What the README adds to a `fudic` command to run it on this app (CLI-4): nothing on its own; in
 * a workspace, `--project`, so the command works from the root too. The CLI's own commands, not
 * the package manager's scripts: they are the same with every one, and npm has no `npm dev`.
 */
function projectFlag(site: ProjectSite): string {
  return site.up === null ? '' : ` --project ${site.dir.slice(site.dir.lastIndexOf('/') + 1)}`;
}

export interface ScaffoldChanges {
  readonly changes: readonly FileChange[];
  readonly errors: readonly CliError[];
}

/**
 * Every file of a scaffold, turned into a change.
 *
 * Collisions are COLLECTED rather than thrown on the first one: a plan with errors is never
 * applied, so reporting one file at a time would make the user rerun the command once per
 * file to discover what is in the way.
 */
export function scaffoldChanges(
  opts: BaseOptions,
  files: readonly ScaffoldFile[],
  io: ReadIo,
): ScaffoldChanges {
  const changes: FileChange[] = [];
  const errors: CliError[] = [];
  for (const [file, contents] of files) {
    if (typeof contents !== 'string') {
      // Bytes are copied, never diffed: with `--force` an existing file is simply replaced.
      if (io.exists(absolute(opts.cwd, file)) && !opts.force) errors.push(FUD0443({ file, target: 'file' }));
      else changes.push({ kind: 'create', path: file, bytes: contents });
      continue;
    }
    const target = targetChange(opts.cwd, file, contents, opts.force, io);
    if (target.error !== undefined) errors.push(target.error);
    if (target.change !== undefined) changes.push(target.change);
  }
  return { changes, errors };
}
