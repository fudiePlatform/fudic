/**
 * `fudic g app <nombre>` (SDD-44 §3.1, BUG-50 §4.5): another app in the workspace.
 *
 * The same tree `fudic new` writes, placed under `apps/` and pointed at the root's
 * `tsconfig.base.json` and `fudic-globals.d.ts` (§4.6). It registers the app nowhere, because
 * there is nowhere to register it: `pnpm-workspace.yaml` uses patterns, not a list, so a new
 * project under `apps/` is already inside.
 *
 * It is served at a base URL of its own — `/<name>/` unless `--base`, `/` when it is the first
 * app — so that `fudic dev` can put every app on one port, and it installs when it is done:
 * an app nobody can run without a second command is the bug this replaces.
 */

import { BROWSER_DIR, DEFAULT_LOCALE, PIPES_DIR, SERVER_DIR } from '@fudic/conventions';
import { FUD0449, FUD0452 } from '@fudic/diagnostics';
import { DEFAULT_BASELINE } from '@fudic/config';
import { appFiles, scaffoldChanges, scaffoldRefusal } from './scaffold.js';
import { duplicateIds } from '../project.js';
import { absolute, dirname, joinPosix, relativeTo } from '../paths.js';
import { DEV_PORT, normalizeBase, servedApps, type ServedApp } from '../workspace/bases.js';
import { placeProject } from '../workspace/place.js';
import type { Project } from '../workspace/discover.js';
import { appUses, packageOf, usesErrors } from '../workspace/uses.js';
import { hasOwnGuide, withGuides } from './lib.js';
import { brandPackageHref } from './brand.js';
import { nodeReadIo, type ReadIo } from '../io.js';
import { EMPTY_PLAN, type AppLayout, type AppOptions, type CliError, type NewOptions, type Plan } from '../types.js';
import { isLayout } from '../layout.js';
import { workspaceFile } from '../workspace/link.js';

/** What keeps an empty `apps/` in git; the first app makes it pointless. */
const KEEP = '.gitkeep';

/**
 * What the app tree needs beyond what `fudic g app` is given.
 *
 * A workspace is a pnpm workspace by definition — its root file says so — and the layout name
 * and the deploy target are the defaults `fudic new` uses. `install` and `git` are false here because
 * the install is the WORKSPACE's, run from its root by this plan, and the repository already
 * exists.
 */
function asNewOptions(opts: AppOptions): NewOptions {
  return {
    cwd: opts.cwd,
    force: opts.force,
    id: opts.id,
    prefix: opts.prefix,
    pm: 'pnpm',
    install: false,
    git: false,
    sw: opts.sw,
    layout: opts.layout,
    target: 'static',
    ...(opts.locale === undefined ? {} : { locale: opts.locale }),
  };
}

/**
 * The library a `--layout <specifier>` is in, which the app then uses whether or not `--uses`
 * named it: a page cannot render inside a layout of a package the app does not depend on.
 */
function layoutLibrary(layout: AppLayout, cwd: string, io: ReadIo): { readonly library?: string; readonly error?: CliError } {
  if (!('href' in layout)) return {};
  const found = workspaceFile(layout.href, cwd, io);
  if (found === undefined || !io.exists(absolute(cwd, found.file))) return { error: FUD0449({ file: layout.href, missing: true }) };
  if (!isLayout(cwd, found.file, io)) return { error: FUD0449({ file: layout.href }) };
  return { library: found.project };
}

export function planApp(name: string, opts: AppOptions, io: ReadIo = nodeReadIo()): Promise<Plan> {
  const placed = placeProject(name, opts, io);
  if (placed.placement === undefined) {
    return Promise.resolve({ ...EMPTY_PLAN, errors: placed.errors });
  }
  const { root, dir, up, scope, projects } = placed.placement;

  const asNew = asNewOptions(opts);
  // The same field checks `fudic new` runs: this command refuses to write a `fudic.json` its
  // own reader would reject. The directory guard inside it never fires here — `placeProject`
  // already answered that question, and better.
  const refused = scaffoldRefusal(dir, asNew, io);
  if (refused !== null) return Promise.resolve({ ...EMPTY_PLAN, errors: [refused] });

  // The id is written because it was given, never derived from the directory or the npm name
  // (§4.4). Two projects claiming one id is FUD0724, and this is one of the two commands that
  // can see it coming: a build sees a single root and could never know.
  const clashing = duplicateIds([
    // The project being replaced does not collide with itself: under `--force` its id is the
    // one going away, and counting it would make overwriting an app impossible.
    ...projects
      .filter((project) => project.name !== name)
      .map((project) => ({ dir: project.name, config: project.config })),
    { dir: name, config: { id: opts.id, kind: 'app', prefix: opts.prefix, globalStyles: [], styles: [], locales: [DEFAULT_LOCALE], server: SERVER_DIR, browser: BROWSER_DIR, pipes: PIPES_DIR, earlyHints: true, css: 'inline', diagnostics: { codes: new Map() }, baseline: DEFAULT_BASELINE } },
  ]);

  // The other apps, and where they are: one base per app, and a dev port nobody else has.
  const others = servedApps(projects.filter((project) => project.name !== name), io);
  const base = normalizeBase(opts.base ?? (others.length === 0 ? '/' : name));
  const port = Math.max(DEV_PORT - 1, ...others.map((app) => app.port)) + 1;
  const taken = others.find((app) => app.base === base);
  const frame = layoutLibrary(opts.layout, opts.cwd, io);
  const asked = frame.library === undefined || opts.uses.includes(frame.library) ? opts.uses : [...opts.uses, frame.library];
  // Every style guide and every error page of the workspace come with it — `@fudic/guide` when the
  // workspace has no copy of its own: a new app looks like the others.
  const uses = withGuides(asked, projects, io);

  const errors = [
    ...(frame.error === undefined ? [] : [frame.error]),
    ...usesErrors(uses, projects),
    ...clashing,
    ...(taken === undefined ? [] : [FUD0452({ base, app: taken.name })]),
  ];
  if (errors.length > 0) return Promise.resolve({ ...EMPTY_PLAN, errors });

  const built = scaffoldChanges(
    opts,
    appFiles({ dir, pkgName: packageOf(scope, name), up, uses: appUses(scope, uses, (lib) => declaredName(projects.find((project) => project.name === lib)!, io) ?? packageOf(scope, lib)), guide: !hasOwnGuide(projects), serve: { base, port }, ...brandOf(projects, io) }, asNew),
    io,
  );

  // The placeholder that kept `apps/` in git goes with the first app that fills it.
  const keep = joinPosix(dirname(dir), KEEP);
  const deletions = io.exists(absolute(opts.cwd, keep)) ? { deletions: [keep] } : {};

  return Promise.resolve({
    ...EMPTY_PLAN,
    changes: built.changes,
    ...deletions,
    errors: built.errors,
    commands: [{ command: 'pnpm', args: ['install'], dir: relativeTo(opts.cwd, root) || '.', quiet: true }],
    report: appReport({ name, dir, base, port, uses, layout: opts.layout, others }),
  });
}

interface AppReport {
  readonly name: string;
  readonly dir: string;
  readonly base: string;
  readonly port: number;
  readonly uses: readonly string[];
  readonly layout: AppLayout;
  readonly others: readonly ServedApp[];
}

/** What `g app` tells the user (BUG-50 §6.4). */
function appReport(r: AppReport): readonly string[] {
  const elsewhere = [...r.others]
    .sort((a, b) => a.base.length - b.base.length || a.name.localeCompare(b.name))
    .map((app) => `${app.name} is at ${app.base}`)
    .join(', ');
  const bases = [...r.others.map((app) => app.base), r.base].sort((a, b) => a.length - b.length || a.localeCompare(b));
  const [first = '/', ...rest] = bases;
  const every = [`http://localhost:${DEV_PORT}${first}`, ...rest].join('  ·  ');
  const only = `fudic dev --project ${r.name}`;
  return [
    '',
    `Created app ${r.name} in ${r.dir}`,
    '',
    `  base URL   ${r.base.padEnd(12)}${elsewhere === '' ? '' : `${elsewhere}. `}Change it with --base`,
    ...(r.uses.length === 0 ? [] : [`  uses       ${r.uses.join(', ')}`]),
    ...layoutLine(r.layout),
    '',
    '  Installed dependencies (pnpm)',
    '',
    'Next',
    `  ${'fudic dev'.padEnd(Math.max(28, only.length + 2))}every app:  ${every}`,
    `  ${only.padEnd(Math.max(28, only.length + 2))}only ${r.name}: http://localhost:${r.port}${r.base}`,
  ];
}

/** The report's line about the frame of its pages, when it is not a layout of its own. */
function layoutLine(layout: AppLayout): readonly string[] {
  return 'href' in layout ? [`  layout     ${layout.href}`] : [];
}

/**
 * Where a new app's layout links the workspace's brand from (SDD-89 §3.2): the library that
 * declares `guide.pieces`, by package name. None in a workspace made before it.
 */
function brandOf(projects: readonly Project[], io: ReadIo): { readonly brand?: string } {
  const lib = projects.find((project) => project.config.kind === 'lib' && project.config.guide?.pieces !== undefined);
  const name = lib === undefined ? undefined : declaredName(lib, io);
  return name === undefined ? {} : { brand: brandPackageHref(name) };
}

/**
 * The `name` a library's `package.json` declares: what an app depends on it by, whatever the
 * workspace's scope (SDD-66 §4.2 — `examples/workspace` calls its `ui` `@fudic/example-ui`).
 */
function declaredName(library: Project, io: ReadIo): string | undefined {
  const file = joinPosix(library.path, 'package.json');
  if (!io.exists(file)) return undefined;
  const name = (JSON.parse(io.read(file)) as { name?: unknown }).name;
  return typeof name === 'string' && name !== '' ? name : undefined;
}
