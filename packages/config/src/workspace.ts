/**
 * The fudic projects of a pnpm workspace, and where each app is served.
 *
 * There is no workspace file of fudic's own: the list of packages belongs to
 * `pnpm-workspace.yaml`, and **a directory is a fudic project if it has a `fudic.json`**. The
 * base an app is served at is Vite's, so it is read back from the `vite.config.ts` that
 * `fudic g app` writes: an app with no `base` is at `/`.
 *
 * Every path in and out is absolute and POSIX (`C:/repo/apps/site`, `/repo/apps/site`).
 */

import { readProjectConfig, type ConfigIo, type ProjectConfig } from './read.js';

/** The file whose presence makes a directory the root of a workspace. */
export const WORKSPACE_FILE = 'pnpm-workspace.yaml';

/** Directories a project scan never descends into. `.fudic` holds what Fudic writes, not source. */
export const SKIPPED: ReadonlySet<string> = new Set(['node_modules', 'dist', '.git', 'coverage', '.vite', '.fudic']);

/** What reading a workspace needs: look at files and list directories. */
export interface WorkspaceIo extends ConfigIo {
  /** Entry names of a directory; `[]` when it does not exist. */
  list(dir: string): readonly string[];
  isDirectory(path: string): boolean;
}

/** A fudic project found on disk: a directory with a `fudic.json`. */
export interface Project {
  /** Directory name. */
  readonly name: string;
  /** Absolute path of its root, POSIX. */
  readonly path: string;
  readonly config: ProjectConfig;
}

/** `dir` and `entry` joined with one `/`. */
function join(dir: string, entry: string): string {
  return dir.endsWith('/') ? `${dir}${entry}` : `${dir}/${entry}`;
}

/** The next directory up, or `null` at the top (`/`, `C:/`). */
export function parentDir(dir: string): string | null {
  const trimmed = dir.replace(/\/+$/u, '');
  const at = trimmed.lastIndexOf('/');
  if (at === -1) return null;
  // `/repo` → `/`, `C:/repo` → `C:/`: the top keeps its slash.
  return at === 0 || trimmed[at - 1] === ':' ? trimmed.slice(0, at + 1) : trimmed.slice(0, at);
}

/** The nearest directory at or above `from` that holds `file`, or `null`. */
export function nearestWith(from: string, file: string, io: ConfigIo): string | null {
  let dir: string | null = from;
  while (dir !== null) {
    if (io.exists(join(dir, file))) return dir;
    dir = parentDir(dir);
  }
  return null;
}

/**
 * The `packages` of the `pnpm-workspace.yaml` at `root`: the globs pnpm takes its projects
 * from, `!` ones included. `null` when there is no such file or it declares no `packages` — the
 * file of an app alone that only keeps pnpm's settings.
 *
 * Read by hand: the list is either a block of `- 'glob'` lines or a flow `[a, b]`, and nothing
 * else in the file matters here.
 */
export function workspacePackages(root: string, io: ConfigIo): readonly string[] | null {
  const file = join(root, WORKSPACE_FILE);
  if (!io.exists(file)) return null;
  const lines = io.read(file).split(/\r?\n/u);
  const at = lines.findIndex((line) => /^packages\s*:/u.test(line));
  if (at === -1) return null;
  const unquote = (glob: string): string => glob.trim().replace(/^(['"])(.*)\1$/u, '$2');
  const inline = /^packages\s*:\s*\[(.*)\]/u.exec(lines[at]!);
  if (inline !== null) return inline[1]!.split(',').map(unquote).filter((glob) => glob !== '');
  const globs: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (/^\s*(#.*)?$/u.test(line)) continue;
    const item = /^\s+-\s+(.+?)\s*(?:#.*)?$/u.exec(line);
    if (item === null) break;
    globs.push(unquote(item[1]!));
  }
  return globs;
}

/** The root of the workspace around `from` that declares `packages`, or `null` outside one. */
export function workspaceOf(from: string, io: ConfigIo): string | null {
  const root = nearestWith(from, WORKSPACE_FILE, io);
  return root !== null && workspacePackages(root, io) !== null ? root : null;
}

/** The segments of a pnpm glob, without a leading `./` or a trailing slash: `web/apps/*` → three. */
function globSegments(glob: string): readonly string[] {
  return glob.replace(/^\.\//u, '').replace(/\/+$/u, '').split('/');
}

/** One segment of a glob as a regular expression source: `*` is any part of one segment. */
function segmentSource(segment: string): string {
  return segment === '**' ? '.*' : segment.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, '\\$&')).join('[^/]*');
}

/** A pnpm glob as a test of a path relative to the root: `*` is part of one segment, `**` any number. */
function globTest(glob: string): RegExp {
  return new RegExp(`^${globSegments(glob).map(segmentSource).join('/')}$`, 'u');
}

/**
 * Whether the directory at `relative` (to the root) can be one of the workspace's packages or
 * hold one: some glob pnpm takes packages from matches it, or a folder it leads to. A scan that
 * walked every folder of the repository — the docs, the tooling, every worktree — to find the
 * few the globs name spent seconds of every app's start (finding 172).
 */
function mayHold(relative: string, globs: readonly string[] | null): boolean {
  if (globs === null) return true;
  const parts = relative.split('/');
  return globs
    .filter((glob) => !glob.startsWith('!'))
    .some((glob) => {
      const segments = globSegments(glob);
      for (const [at, part] of parts.entries()) {
        const segment = segments[at];
        if (segment === undefined) return false;
        if (segment === '**') return true;
        if (!new RegExp(`^${segmentSource(segment)}$`, 'u').test(part)) return false;
      }
      return true;
    });
}

/**
 * Whether the directory at `relative` (to the root, `''` the root itself) is one of the
 * workspace's packages. The root always is, as pnpm counts it; with no `packages`, every one.
 */
function inWorkspace(relative: string, globs: readonly string[] | null): boolean {
  if (relative === '' || globs === null) return true;
  const included = globs.filter((glob) => !glob.startsWith('!')).some((glob) => globTest(glob).test(relative));
  return included && !globs.filter((glob) => glob.startsWith('!')).some((glob) => globTest(glob.slice(1)).test(relative));
}

/**
 * Every fudic project under `root`, sorted by path. Only the folders pnpm takes as packages: a
 * fixture or a tutorial with a `fudic.json` outside `packages` is not a project of this
 * workspace. A `fudic.json` that does not read excludes that one directory and stops nothing.
 */
export function findProjects(root: string, io: WorkspaceIo): readonly Project[] {
  const found: Project[] = [];
  const top = root.replace(/\/+$/u, '');
  const globs = workspacePackages(top, io);
  const visit = (dir: string): void => {
    const { config } = inWorkspace(dir.slice(top.length + 1), globs) ? readProjectConfig(dir, io) : { config: null };
    if (config !== null) found.push({ name: dir.slice(dir.lastIndexOf('/') + 1), path: dir, config });
    for (const entry of [...io.list(dir)].sort()) {
      if (SKIPPED.has(entry)) continue;
      const full = join(dir, entry);
      if (mayHold(full.slice(top.length + 1), globs) && io.isDirectory(full)) visit(full);
    }
  };
  visit(top);
  return found;
}

/** `admin`, `/admin` or `admin/` → `/admin/`; `''` → `/`. */
export function normalizeBase(raw: string): string {
  const trimmed = raw.replace(/^\/+|\/+$/gu, '');
  return trimmed === '' ? '/' : `/${trimmed}/`;
}

const BASE = /\bbase:\s*['"]([^'"]*)['"]/u;

/** The base the app at `dir` is served at, read from its `vite.config.ts`: `/` when it names none. */
export function appBase(dir: string, io: ConfigIo): string {
  const file = join(dir, 'vite.config.ts');
  const source = io.exists(file) ? io.read(file) : '';
  return normalizeBase(BASE.exec(source)?.[1] ?? '/');
}

/**
 * The bases of the apps that go out with the app at `dir` to one origin — its `deploy.group` —
 * its own included, longest first: the order a path is matched in. Only its own when it declares
 * no group or lives in no workspace. `own` is the app's base as its bundler resolved it, when the
 * caller knows it better than its `vite.config.ts` says.
 */
export function groupBases(dir: string, io: WorkspaceIo, own: string = appBase(dir, io)): readonly string[] {
  const group = readProjectConfig(dir, io).config?.deploy?.group;
  const root = workspaceOf(dir, io);
  if (group === undefined || root === null) return [own];
  const bases = new Set([own]);
  for (const project of findProjects(root, io)) {
    if (project.config.kind === 'app' && project.config.deploy?.group === group && project.path !== dir) {
      bases.add(appBase(project.path, io));
    }
  }
  return [...bases].sort((a, b) => b.length - a.length || a.localeCompare(b));
}
