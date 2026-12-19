/**
 * `fudic add <module>` (BUG-50 §4.6): something a project did not have when it was created.
 *
 * An optional module of fudic — `di`, `forms`, `http`, `i18n` — at the version this CLI pins,
 * or a library of the workspace as `workspace:*`; then the install. `add http` also writes the
 * chain every server function goes through, and `add i18n --locales` the app's languages.
 * Adding what is already there changes nothing, and says so.
 */

import { HTTP_FILE, LAYOUTS_DIR } from '@fudic/conventions';
import { FUD0448, FUD0455 } from '@fudic/diagnostics';
import { joinPosix } from '../paths.js';
import { parseFud } from '../parse.js';
import { targetChange } from '../project.js';
import { renderTemplate } from '../templates.js';
import { configChange, readConfigObject } from '../workspace/config-edit.js';
import { findProjects, workspaceRoot, type Project } from '../workspace/discover.js';
import { librarySpecifier } from '../workspace/link.js';
import { MODULES, dependOn, dependOnModules, fudicVersionOf, installFor, projectName, withoutDependency } from '../workspace/modules.js';
import { GUIDE_PACKAGE } from './guide-files.js';
import { planAgent } from './agent.js';
import { planAddTarget } from './target.js';
import { AVAILABLE_TARGETS, connectorFor } from '@fudic/deploy/host';
import { resolveTarget, type Target } from '../workspace/target.js';
import { nodeReadIo, walkFiles, walkFud, type ReadIo } from '../io.js';
import { EMPTY_PLAN, type AddOptions, type FileChange, type Plan } from '../types.js';

export function planAdd(module: string, opts: AddOptions, io: ReadIo = nodeReadIo()): Promise<Plan> {
  // Not a module: the file where a coding agent finds the MCP server (CLI-20).
  if (module === 'agent') return planAgent(opts.agent, opts, io);
  // Not a module either: where the app is deployed (SDD-92 §3.6).
  if (AVAILABLE_TARGETS.includes(module)) return planAddTarget(module, opts, io);
  const resolved = resolveTarget(opts, io);
  if (resolved.target === undefined) return Promise.resolve({ ...EMPTY_PLAN, errors: resolved.errors });
  const target = resolved.target;
  const pkg = MODULES[module];
  if (pkg !== undefined) return Promise.resolve(addModule(module, pkg, target, opts, io));
  return addOther(module, target, opts, io);
}

/** A connector someone else wrote, installed in the project and named by its package; else a library. */
async function addOther(module: string, target: Target, opts: AddOptions, io: ReadIo): Promise<Plan> {
  const found = await connectorFor(module, target.path);
  // A connector, or one for another contract: `add` says which (FUD1630).
  if ('connector' in found || found.otherContract) return planAddTarget(module, opts, io);
  if (opts.group !== undefined) {
    return { ...EMPTY_PLAN, errors: [FUD0448({ problem: 'unknown-flag', name: 'group' })] };
  }
  return addLibrary(module, target, opts, io);
}

function addModule(module: string, pkg: string, target: Target, opts: AddOptions, io: ReadIo): Plan {
  const name = projectName(target);
  const changes: FileChange[] = [];
  const lines: string[] = [];

  // A form calls its server through @fudic/http: `add forms` brings both (CLI-26). @fudic/forms
  // cannot depend on it, because @fudic/http already depends on @fudic/forms.
  const { change: dependency, added } = dependOnModules(target, module === 'forms' ? [pkg, MODULES['http']!] : [pkg], io);
  if (dependency !== undefined) changes.push(dependency);

  // A `src/http.fudapi` that is already there — written by an earlier `add http`, or by hand — is
  // the user's chain: kept, not a collision. `--force` writes it again.
  if (module === 'http' && (opts.force || !io.exists(joinPosix(target.path, HTTP_FILE)))) {
    // Absent, or `--force`: `targetChange` has a change for either.
    changes.push(targetChange(opts.cwd, joinPosix(target.dir, HTTP_FILE), renderTemplate('http.fudapi.tmpl', {}), true, io).change as FileChange);
    lines.push(`  ${HTTP_FILE}: the chain every server function goes through`);
  }
  if (module === 'i18n' && opts.locales.length > 0) {
    const config = readConfigObject(target, io);
    // The build writes the alternate links of each page with it, and stops without it (FUD1027):
    // written now, so the app builds from the start (CLI-30).
    const site = opts.site ?? (typeof config['site'] === 'string' ? undefined : EXAMPLE_SITE);
    // The <meta> of a shared link, which HTML does not know to translate: the project's to say,
    // written as a start it changes. One it already wrote is kept.
    const meta = config['i18nMeta'] === undefined ? { i18nMeta: SHARED_LINK_META } : {};
    changes.push(configChange(target, { ...config, locales: opts.locales, ...(site === undefined ? {} : { site }), ...meta }, io));
    lines.push(`  locales ${opts.locales.join(', ')} in fudic.json: fudic translate writes their catalogs`);
    if (site !== undefined) lines.push(`  site ${site} in fudic.json${opts.site === undefined ? ': change it to your domain before you deploy' : ''}`);
    if (config['i18nMeta'] === undefined) lines.push('  i18nMeta in fudic.json: the Open Graph and Twitter <meta> translated, og:url with the language');
    // The page's locale is the `lang` of its <html>; one the layout writes would win (CLI-29).
    for (const layout of langLayouts(target, opts.cwd, io)) {
      changes.push(layout.change);
      lines.push(`  ${layout.file}: no lang on <html>, fudic writes the locale of each page`);
    }
    // From one language to two with `prefixFirstLocale`: every page gains its prefix, and a test
    // that visits it without one would only be told it redirects (finding 88). Without it the
    // first language stays at the root, and every visit still goes to its page.
    const before = Array.isArray(config['locales']) ? config['locales'].length : 0;
    if (before < 2 && opts.locales.length >= 2 && config['prefixFirstLocale'] === true) {
      const moved = prefixedVisits(target, opts.locales, opts.cwd, io);
      changes.push(...moved.changes);
      lines.push(...moved.lines);
    }
  }

  if (changes.length === 0) return { ...EMPTY_PLAN, report: ['', `${name} already has ${pkg}`] };
  return {
    ...EMPTY_PLAN,
    changes,
    commands: dependency === undefined ? [] : [installFor(target, opts.cwd, io)],
    report: [
      '',
      ...(added.length === 0 ? [`Updated ${name}`] : added.map((one) => `Added ${one} ${fudicVersionOf(target, io)} to ${name}`)),
      ...(dependency === undefined ? [] : ['  Installed dependencies (pnpm)']),
      ...lines,
    ],
  };
}

/** The origin `add i18n` writes when it is given none. */
const EXAMPLE_SITE = 'https://example.com';

/** The `i18nMeta` `add i18n` writes: what Open Graph and Twitter show of a shared link. */
const SHARED_LINK_META = {
  text: ['og:title', 'og:description', 'og:image:alt', 'twitter:title', 'twitter:description', 'twitter:image:alt'],
  url: ['og:url'],
};

/** A `lang` on the `<html>` of a layout. */
const HTML_LANG = /(<html\b[^>]*?)\s+lang\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/u;

/** The layouts of `target` whose `<html>` has a `lang`, each without it. */
function langLayouts(target: Target, cwd: string, io: ReadIo): readonly { readonly file: string; readonly change: FileChange }[] {
  const found: { file: string; change: FileChange }[] = [];
  for (const file of walkFiles(joinPosix(target.path, LAYOUTS_DIR), io, '.fud')) {
    const path = joinPosix(target.dir, LAYOUTS_DIR, file);
    const text = io.read(joinPosix(target.path, LAYOUTS_DIR, file));
    if (!HTML_LANG.test(text)) continue;
    found.push({ file: joinPosix(LAYOUTS_DIR, file), change: targetChange(cwd, path, text.replace(HTML_LANG, '$1'), true, io).change as FileChange });
  }
  return found;
}

/** `visit('/about')` with its path written as a literal: what a generated test asks for. */
const VISIT = /\bvisit\((['"`])(\/[^'"`]*)\1/gu;

/** The name of a test, `test('answers /about'` or `it(…`, written as a literal. */
const TITLE = /\b(?:test|it)\((['"`])([^'"`]*)\1/gu;

/**
 * The tests of `target` with every literal `visit` of a path without a locale prefix sent to the
 * same page in the first locale — where the dev server redirects it, with no `Accept-Language` —
 * and a line for each file that changed.
 */
function prefixedVisits(
  target: Target,
  locales: readonly string[],
  cwd: string,
  io: ReadIo,
): { readonly changes: readonly FileChange[]; readonly lines: readonly string[] } {
  const first = locales[0]!;
  // Its first segment is a locale: `/en`, `/en/`, `/en/about`, `/en?x`.
  const prefixed = (path: string): boolean => locales.includes(path.slice(1).split(/[/?#]/u)[0]!);
  // The home of the first locale is `/en`, without a trailing slash (finding 171).
  const inFirst = (path: string): string => (path === '/' ? `/${first}` : `/${first}${path}`);
  const changes: FileChange[] = [];
  const lines: string[] = [];
  for (const file of walkFiles(target.path, io, '.test.ts')) {
    const text = io.read(joinPosix(target.path, file));
    const moved = new Set<string>();
    const visits = text.replace(VISIT, (call: string, quote: string, path: string) => {
      if (prefixed(path)) return call;
      moved.add(path);
      return `visit(${quote}${inFirst(path)}${quote}`;
    });
    // A test named after the path it visits keeps saying it: `answers /` becomes `answers /en`.
    const next = visits.replace(TITLE, (call: string, quote: string, title: string) => {
      const named = title
        .split(' ')
        .map((word) => (moved.has(word) ? inFirst(word) : word))
        .join(' ');
      return call.replace(`${quote}${title}${quote}`, `${quote}${named}${quote}`);
    });
    if (next === text) continue;
    changes.push(targetChange(cwd, joinPosix(target.dir, file), next, true, io).change as FileChange);
    lines.push(`  ${file}: its visits go to /${first}, the first locale`);
  }
  return { changes, lines };
}

function addLibrary(module: string, target: Target, opts: AddOptions, io: ReadIo): Plan {
  const root = workspaceRoot(target.path, io);
  const projects = root === null ? [] : findProjects(root, io);
  const libraries = projects.filter((project) => project.config.kind === 'lib' && project.path !== target.path);
  const library = libraries.find((project) => project.name === module);
  if (library === undefined) {
    return { ...EMPTY_PLAN, errors: [FUD0455({ module, libraries: libraries.map((project) => project.name) })] };
  }

  const name = projectName(target);
  const dependency = dependOn(target, packageNameOf(library, io), 'workspace:*', io);
  if (dependency === undefined) return { ...EMPTY_PLAN, report: ['', `${name} already uses ${module}`] };
  // A style guide of its own replaces `@fudic/guide`: a project has one guide, and two would claim
  // the same pieces. Taken out of the text `dependOn` already edited.
  const dropped = library.config.guide === undefined ? undefined : withoutDependency(dependency.contents, GUIDE_PACKAGE);

  const example = firstComponent(library, opts.cwd, io);
  return {
    ...EMPTY_PLAN,
    changes: [dropped === undefined ? dependency : { ...dependency, contents: dropped }],
    commands: [installFor(target, opts.cwd, io)],
    report: [
      '',
      `${name} now uses ${module}`,
      ...(dropped === undefined ? [] : [`  and no longer ${GUIDE_PACKAGE}: a project has one guide`]),
      '  Installed dependencies (pnpm)',
      ...(example === undefined ? [] : [`  <link rel="component" href="${example}">`]),
    ],
  };
}

/** The `name` of a library's `package.json`; its folder name when it has none. */
export function packageNameOf(library: Project, io: ReadIo): string {
  const file = joinPosix(library.path, 'package.json');
  const declared = io.exists(file) ? (JSON.parse(io.read(file)) as { name?: unknown }).name : undefined;
  return typeof declared === 'string' && declared !== '' ? declared : library.name;
}

/** How an app links the first component of `library`, to show it: none when it has none. */
function firstComponent(library: Project, cwd: string, io: ReadIo): string | undefined {
  const file = walkFud(library.path, io).find((path) => parseFud(io.read(joinPosix(library.path, path))).doc.type === 'component-document');
  return file === undefined ? undefined : librarySpecifier(joinPosix(library.path, file), cwd, io);
}
