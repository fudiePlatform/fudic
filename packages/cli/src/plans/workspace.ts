/**
 * `fudic new <nombre> --workspace` (SDD-44 §4.2, BUG-50 §4.5): the root of §4.1 **and** a first
 * app.
 *
 * Not the root alone, and that is the whole decision: a workspace with no app does not
 * build, cannot be tried and teaches nothing. The command hands over something that runs.
 *
 * The root itself is NOT a fudic project — it carries no `fudic.json` — and that is not an
 * omission either (§4.1). If it carried one, `targetProject` from a `cwd` outside every app
 * would resolve to the root and sow components in the monorepo's own directory. What it
 * carries is how to run everything at once: `dev`, `preview`, `build`, `test` and `spec`.
 */

import { GLOBALS_DTS, GLOBALS_FILE_NAME } from '@fudic/language-core';
import { agentFiles, appFiles, scaffoldChanges, scaffoldRefusal, type ScaffoldFile } from './scaffold.js';
import { libFiles } from './lib.js';
import { BRAND_LIB, brandLibFiles, brandPackage, brandPackageHref } from './brand.js';
import { GUIDE_PACKAGE } from './guide-files.js';
import { setupCommands, setupReport, surroundingsOf } from './new.js';
import { absolute, joinPosix, relativeTo } from '../paths.js';
import { FUDIC_VERSION, TYPESCRIPT_VERSION } from '../project.js';
import { renderTemplate } from '../templates.js';
import { prefixOf } from '../tag.js';
import { DEV_PORT } from '../workspace/bases.js';
import { appUses } from '../workspace/uses.js';
import { WORKSPACE_FILE, workspacePackages } from '../workspace/discover.js';
import { APPS_DIR, LIBS_DIR } from '../workspace/place.js';
import { nodeReadIo, type ReadIo } from '../io.js';
import { EMPTY_PLAN, type FileChange, type Plan, type WorkspaceOptions } from '../types.js';

/** The workspace root: tooling, the package list, and the two files §4.6 keeps in one place. */
function rootFiles(name: string, opts: WorkspaceOptions, nested: boolean): readonly ScaffoldFile[] {
  return [
    [
      joinPosix(name, 'package.json'),
      renderTemplate('workspace/package.json.tmpl', { name, version: FUDIC_VERSION, tsVersion: TYPESCRIPT_VERSION }),
    ],
    [joinPosix(name, 'README.md'), renderTemplate('workspace/README.md.tmpl', { name })],
    // Inside another workspace, its folders go to that one's list instead (CLI-2): pnpm reads
    // only the outermost `pnpm-workspace.yaml`.
    ...(nested ? [] : ([[joinPosix(name, WORKSPACE_FILE), renderTemplate('workspace/pnpm-workspace.yaml.tmpl', {})]] as const)),
    [joinPosix(name, 'tsconfig.base.json'), renderTemplate('workspace/tsconfig.base.json.tmpl', {})],
    [joinPosix(name, GLOBALS_FILE_NAME), GLOBALS_DTS],
    [joinPosix(name, '.gitignore'), renderTemplate('gitignore.tmpl', {})],
    [joinPosix(name, '.gitattributes'), renderTemplate('gitattributes.tmpl', {})],
    ...agentFiles(name),
    // The brand is a library of the workspace (SDD-89 §3.2): its favicon, its font, its
    // tokens, and the folder where the workspace extracts its pieces of `@fudic/guide`. Every app
    // and library depends on both.
    ...brandLibFiles(joinPosix(name, LIBS_DIR, BRAND_LIB), brandPackage(`@${name}`)),
    // `libs/` and `apps/` exist from the start, so the tree says where each goes: what `--lib` and
    // `--uses` asked for, or a placeholder that keeps `apps/` in git.
    ...libraries(opts).flatMap((lib) =>
      libFiles({ dir: joinPosix(name, LIBS_DIR, lib), up: '../..', scope: `@${name}`, name: lib, prefix: prefixOf(lib), uses: [BRAND_LIB], guide: true }),
    ),
    ...(opts.app === undefined ? ([[joinPosix(name, APPS_DIR, '.gitkeep'), '']] as const) : []),
  ];
}

/** Every library the workspace starts with: those its app uses, then the others. */
function libraries(opts: WorkspaceOptions): readonly string[] {
  return [...new Set([...opts.uses, ...opts.libs])];
}

export function planWorkspace(
  name: string,
  opts: WorkspaceOptions,
  io: ReadIo = nodeReadIo(),
): Promise<Plan> {
  const refused = scaffoldRefusal(name, opts, io);
  if (refused !== null) return Promise.resolve({ ...EMPTY_PLAN, errors: [refused] });

  const { app } = opts;
  const around = surroundingsOf(opts.cwd, io);
  // Not from inside a `node_modules`: pnpm never takes a package from there.
  const outer =
    around.workspace === null || relativeTo(absolute(opts.cwd, around.workspace), absolute(opts.cwd, name)).split('/').includes('node_modules')
      ? undefined
      : joinedWorkspace(name, around.workspace, opts.cwd, io);
  const { changes, errors } = scaffoldChanges(
    opts,
    [
      ...rootFiles(name, opts, outer !== undefined),
      // The same app `fudic new` writes, from the same builder — minus the two files that
      // now live at the root. `up` is what says so. It is the first app, so it is at `/`.
      ...(app === undefined
        ? []
        : appFiles(
            {
              dir: joinPosix(name, APPS_DIR, app),
              pkgName: `@${name}/${app}`,
              up: '../..',
              uses: appUses(`@${name}`, [...opts.uses, BRAND_LIB]),
              guide: true,
              brand: brandPackageHref(brandPackage(`@${name}`)),
              welcome: opts.bare !== true,
            },
            opts,
          )),
    ],
    io,
  );

  // The install and the repository belong to the WORKSPACE, not to the app: one lockfile,
  // one history. An app that installed its own dependencies would be a package outside the
  // workspace that happens to sit inside its directory.
  const message = `chore: create workspace ${name}`;
  return Promise.resolve({
    ...EMPTY_PLAN,
    changes: outer === undefined ? changes : [...changes, outer.change],
    errors,
    commands: setupCommands(name, opts, message, around, outer?.root),
    report: [
      '',
      `Created workspace ${name}`,
      '',
      `  ${name}/`,
      '    README.md          what apps/ and libs/ are, and the commands below',
      app === undefined
        ? `    ${`${APPS_DIR}/`.padEnd(19)}empty — fudic g app <name>`
        : `    ${`${APPS_DIR}/${app}/`.padEnd(19)}app ${app}, served at /`,
      `    ${`${LIBS_DIR}/${BRAND_LIB}/`.padEnd(19)}the brand: favicon, font, and the pieces of the guide you extract`,
      ...libraries(opts).map((lib) => `    ${`${LIBS_DIR}/${lib}/`.padEnd(19)}library ${lib}${opts.uses.includes(lib) ? `, used by ${app}` : ''}`),
      '',
      `  style guide: ${GUIDE_PACKAGE}, the one fudic.dev uses — fudic guide list shows its pieces, fudic guide eject <piece> makes one yours`,
      ...(outer === undefined ? [] : ['', `  Joined the workspace at ${outer.root}: ${outer.at}, ${outer.at}/${APPS_DIR}/* and ${outer.at}/${LIBS_DIR}/* are in its ${WORKSPACE_FILE}`]),
      ...setupReport(opts, message, around),
      '',
      'Next',
      `  cd ${name}`,
      ...(app === undefined
        ? [
            ...(libraries(opts).length === 0 ? ['  fudic g lib ui                         a component library'] : []),
            `  fudic g app web${libraries(opts).length === 0 ? '' : ` --uses ${libraries(opts)[0]}`}`.padEnd(41) + 'the first app, served at /',
          ]
        : [`  fudic dev          http://localhost:${DEV_PORT}/`]),
      '  fudic test         unit tests of every project',
      '  fudic spec         .fudspec criteria of every project',
    ],
  });
}

/** The workspace a new one joins (CLI-2): where its root is, and its list with the new folders. */
interface JoinedWorkspace {
  /** Its root, relative to `cwd`: where the install runs. */
  readonly root: string;
  /** The new workspace, relative to that root: how its list names it. */
  readonly at: string;
  readonly change: FileChange;
}

function joinedWorkspace(name: string, root: string, cwd: string, io: ReadIo): JoinedWorkspace {
  const file = joinPosix(root, WORKSPACE_FILE);
  const before = io.read(absolute(cwd, file));
  const at = relativeTo(absolute(cwd, root), absolute(cwd, name));
  const known = workspacePackages(absolute(cwd, root), io) ?? [];
  const globs = [at, `${at}/${APPS_DIR}/*`, `${at}/${LIBS_DIR}/*`].filter((glob) => !known.includes(glob));
  return { root, at, change: { kind: 'modify', path: file, contents: withPackages(before, globs), before } };
}

/**
 * `pnpm-workspace.yaml` with `globs` added to its `packages`: after its last item, in a flow list,
 * or as a new list at the top when it has none. The rest of the file, comments included, as it was.
 */
export function withPackages(text: string, globs: readonly string[]): string {
  if (globs.length === 0) return text;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/u);
  const at = lines.findIndex((line) => /^packages\s*:/u.test(line));
  const quoted = globs.map((glob) => `'${glob}'`);
  if (at === -1) return [`packages:`, ...quoted.map((glob) => `  - ${glob}`), '', ...lines].join(eol);
  const inline = /^(packages\s*:\s*\[)(.*)\](.*)$/u.exec(lines[at]!);
  if (inline !== null) {
    const items = inline[2]!.trim();
    lines[at] = `${inline[1]}${items === '' ? '' : `${items}, `}${quoted.join(', ')}]${inline[3]}`;
    return lines.join(eol);
  }
  let last = at;
  let indent = '  ';
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*(#.*)?$/u.test(line)) continue;
    const item = /^(\s+)-\s/u.exec(line);
    if (item === null) break;
    if (last === at) indent = item[1]!;
    last = i;
  }
  lines.splice(last + 1, 0, ...quoted.map((glob) => `${indent}- ${glob}`));
  return lines.join(eol);
}
