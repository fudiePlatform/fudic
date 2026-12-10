/**
 * `fudic g lib <nombre>` (SDD-44 §4.5): a library, generated to be CONSUMED.
 *
 * Not an app with things taken away, which is the obvious idea and the wrong one (§1.2). What
 * a library lacks is not a list of omissions: it is everything needed to SERVE an application,
 * and a library is not served. So there is no `vite.config.ts`, no `sw.json`, no `src/routes/`
 * and no layout — and no `id`, because it has no caches to name.
 *
 * What it has instead is the thing that defines it: a `package.json` whose `exports` and
 * `files` point at the **`.fud` sources**, not at a `dist` (SDD-43 §4.1). Generated as an app
 * minus some files, it would produce a package nobody can consume.
 *
 * And it is born able to test its components (BUG-50 §4.2): the same `vitest.config.ts`, test
 * dependencies and `test`/`spec` scripts as an app. The bench never reads a project's Vite
 * config, so serving nothing costs the library nothing there.
 *
 * It names `@fudic/core`, and it names it as a **peer**. Every component emits a client chunk
 * (SDD-15) and that chunk imports the runtime, resolved from the file that makes it — which
 * lives in the LIBRARY, so the library has to declare it or a consumer's build cannot resolve
 * it. But a plain dependency would let a published library bring its OWN copy of the runtime
 * alongside the app's, and the runtime is not copyable: two copies mean two custom-element
 * registrations of the same tag and two sets of signals that do not see each other. A peer
 * says *the app provides it, and there is one*, which is the only arrangement that survives
 * a suite of components installed from npm across several apps.
 *
 * The `devDependencies` copy is what lets the library be developed and typechecked on its
 * own; it is not what a consumer installs.
 */

import { CONFIG_FILE } from '@fudic/config';
import { COMPONENTS_DIR } from '@fudic/conventions';
import { LIBRARY_ERROR_FILE } from '@fudic/resolve';
import { GUIDE_DEPENDENCY, scaffoldChanges, testingFiles, tsconfigFor, type ScaffoldFile } from './scaffold.js';
import { absolute, dirname, joinPosix, relativeTo } from '../paths.js';
import { FUDIC_VERSION, VITE_VERSION, VITEST_VERSION } from '../project.js';
import { placeProject } from '../workspace/place.js';
import { libUses, packageOf, usesErrors } from '../workspace/uses.js';
import { mainApp } from '../workspace/bases.js';
import type { Project } from '../workspace/discover.js';
import { prefixField, renderTemplate } from '../templates.js';
import { nodeReadIo, type ReadIo } from '../io.js';
import { EMPTY_PLAN, type Plan, type LibOptions } from '../types.js';

/**
 * `src/components/` has to exist, and a directory is not a file.
 *
 * `.gitkeep` is how an empty directory survives a commit, and it is the whole content of this
 * one: the alternative — a sample component — is a file the author deletes before writing
 * anything, and a tag claimed in the global registry by nobody's decision.
 */
const KEEP = '.gitkeep';

export function planLib(
  name: string,
  opts: LibOptions,
  io: ReadIo = nodeReadIo(),
): Promise<Plan> {
  const placed = placeProject(name, opts, io);
  if (placed.placement === undefined) {
    return Promise.resolve({ ...EMPTY_PLAN, errors: placed.errors });
  }
  const { root, dir, up, scope, projects } = placed.placement;

  const errors = usesErrors(opts.uses, projects);
  if (errors.length > 0) return Promise.resolve({ ...EMPTY_PLAN, errors });

  // The placeholder that kept `libs/` in git goes with the first library that fills it.
  const keep = joinPosix(dirname(dir), KEEP);
  const deletions = io.exists(absolute(opts.cwd, keep)) ? { deletions: [keep] } : {};

  // Every style guide of the workspace comes with it — `@fudic/guide` when the workspace has no
  // copy of its own: a new library looks like the others.
  const files = libFiles({ dir, up, scope, name, prefix: opts.prefix, uses: withGuides(opts.uses, projects), guide: !hasOwnGuide(projects) });

  const built = scaffoldChanges(opts, files, io);
  return Promise.resolve({
    ...EMPTY_PLAN,
    changes: built.changes,
    ...deletions,
    errors: built.errors,
    // The install is the workspace's, from its root, as for `g app` (BUG-50 §4.6).
    commands: [{ command: 'pnpm', args: ['install'], dir: relativeTo(opts.cwd, root) || '.', quiet: true }],
    report: libReport(name, dir, opts.prefix, mainApp(projects, io) ?? 'web'),
  });
}

/** What `g lib` tells the user (BUG-50 §6.3). */
function libReport(name: string, dir: string, prefix: string, app: string): readonly string[] {
  const add = `fudic add ${name} --project ${app}`;
  const create = `fudic g app admin --uses ${name}`;
  const width = Math.max(add.length, create.length) + 10;
  return [
    '',
    `Created library ${name} in ${dir}`,
    '',
    `  tag prefix   ${`${prefix}-`.padEnd(9)}fudic g component button --project ${name}  →  <${prefix}-button>`,
    `  test         fudic test --project ${name}`,
    `  spec         fudic spec --project ${name}`,
    '',
    '  Installed dependencies (pnpm)',
    '',
    'Use it from an app',
    `  ${add.padEnd(width - 1)}an app you already have`,
    `  ${create.padEnd(width - 1)}a new app`,
  ];
}

/** Where a library goes and what it is called: what its files need to know. */
export interface LibSite {
  /** Its directory, relative to `cwd`. */
  readonly dir: string;
  /** From it up to the workspace root. */
  readonly up: string;
  /** The npm scope of the workspace. */
  readonly scope: string;
  readonly name: string;
  readonly prefix: string;
  readonly uses: readonly string[];
  /** Whether it depends on `@fudic/guide`: not in a workspace with a copy of its own. */
  readonly guide: boolean;
}

/** The files of a library: what `g lib` writes, and `new --workspace --uses` too. */
export function libFiles({ dir, up, scope, name, prefix, uses, guide }: LibSite): readonly ScaffoldFile[] {
  const pkgName = packageOf(scope, name);
  return [
    [
      joinPosix(dir, 'package.json'),
      renderTemplate('lib/package.json.tmpl', {
        name: pkgName,
        version: FUDIC_VERSION,
        viteVersion: VITE_VERSION,
        vitestVersion: VITEST_VERSION,
        uses: libUses(scope, uses, guide ? [GUIDE_DEPENDENCY] : []),
      }),
    ],
    [joinPosix(dir, 'README.md'), renderTemplate('lib/README.md.tmpl', { name: pkgName, project: name, prefix: prefix })],
    [joinPosix(dir, '.gitignore'), renderTemplate('gitignore.tmpl', {})],
    // No `id`: a library has no Service Worker and therefore no caches to namespace. The
    // prefix is the library's name unless `--prefix` says otherwise (BUG-50 §3.2): its tags
    // live in the registry of apps it does not control.
    [
      joinPosix(dir, CONFIG_FILE),
      renderTemplate('lib/fudic.json.tmpl', { prefix: prefixField(prefix) }),
    ],
    [joinPosix(dir, 'tsconfig.json'), tsconfigFor({ up })],
    ...testingFiles(dir),
    [joinPosix(dir, COMPONENTS_DIR, KEEP), ''],
  ];
}

/**
 * Whether a project of the workspace is a style guide of its own — a copy `fudic g guide` made,
 * whose `fudic.json` has `guide`. A new project depends on it, and not on `@fudic/guide`: a
 * project has one guide.
 */
export function hasOwnGuide(projects: readonly Project[]): boolean {
  return projects.some((project) => project.config.guide?.sheet !== undefined);
}

/**
 * `uses` and every style guide of the workspace — a project whose `fudic.json` has `guide`.
 * With `io`, a new app's: every library that offers an error page (`src/_error.fud`) too, so
 * the app paints its errors as the others do without anybody remembering (SDD-87 §3.6). A
 * library does not paint errors, so `g lib` passes none.
 */
export function withGuides(uses: readonly string[], projects: readonly Project[], io?: ReadIo): readonly string[] {
  const shared = projects
    .filter((project) => project.config.guide !== undefined || (io !== undefined && project.config.kind === 'lib' && io.exists(joinPosix(project.path, LIBRARY_ERROR_FILE))))
    .map((project) => project.name);
  return [...uses, ...shared.filter((name) => !uses.includes(name))];
}
