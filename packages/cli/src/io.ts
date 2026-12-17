/**
 * The filesystem seam. Reading and writing are two interfaces, not one, because the plan
 * phase must be incapable of writing (SDD-22 §3.2) — that is enforced here by the type,
 * not by discipline. Tests inject in-memory implementations; the binary injects Node.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';

/** What the `plan*` functions may do: look, never touch. */
export interface ReadIo {
  exists(path: string): boolean;
  read(path: string): string;
  /** Entry names of a directory; `[]` when it does not exist. */
  list(dir: string): readonly string[];
  isDirectory(path: string): boolean;
  /**
   * The same path with symlinks followed, POSIX-shaped (SDD-43 §4.4).
   *
   * A workspace library is installed as a LINK — `node_modules/@acme/ui` points at `libs/ui` —
   * so the same package is reachable under two spellings, and a walk that counts both reads it
   * twice. One spelling, chosen here. A path that is not there answers itself: asking for the
   * real name of something that does not exist is not a failure, it is an absence.
   */
  realPath(path: string): string;
}

/** What `apply` may do. */
export interface WriteIo {
  write(path: string, contents: string): void;
  /** A file that is not text, written byte for byte. */
  writeBytes(path: string, bytes: Uint8Array): void;
  remove(path: string): void;
}

/**
 * External processes: `pnpm install`, `git init`. Injected so tests never spawn.
 *
 * It reports the exit code because the CLI has to: an install that dies leaves a project that
 * does not build, and a command whose result nobody reads turns that into a silent success.
 * `null` means the process never ran — the binary is not there — which is a different failure
 * and gets a different message.
 */
export interface CommandRunner {
  /** `toStderr`: what the command writes on stdout goes to stderr (`fudic deploy --json` keeps stdout for its JSON). */
  run(command: string, args: readonly string[], dir: string, quiet?: boolean, toStderr?: boolean): number | null;
}

export function nodeReadIo(): ReadIo {
  return {
    exists: (path) => existsSync(path),
    read: (path) => readFileSync(path, 'utf8'),
    list: (dir) => (existsSync(dir) ? readdirSync(dir) : []),
    isDirectory: (path) => existsSync(path) && statSync(path).isDirectory(),
    realPath: (path) => toPosix(existsSync(path) ? realpathSync(path) : path),
  };
}

/** `\` → `/`. Every path a package walk compares is POSIX, so two spellings never disagree. */
function toPosix(path: string): string {
  return path.replace(/\\/gu, '/');
}

export function nodeWriteIo(): WriteIo {
  return {
    write: (path, contents) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, contents, 'utf8');
    },
    writeBytes: (path, bytes) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes);
    },
    remove: (path) => rmSync(path, { force: true }),
  };
}

/** The executables that ship as `.cmd` shims on Windows, and cannot be spawned without one. */
const SHIMMED_ON_WINDOWS: ReadonlySet<string> = new Set(['pnpm', 'npm', 'yarn']);

/**
 * Whether this command has to go through a shell.
 *
 * Per command, not per platform, and that distinction is the whole point. A package manager
 * on Windows is a `.cmd` and `spawnSync` cannot start it directly, so it needs one. `git` is a
 * real executable and must NOT get one: with `shell: true` Node joins the argv into a single
 * command line WITHOUT quoting anything, so `git commit -m "chore: scaffold fudic app"`
 * reaches `cmd.exe` as five bare words and git reads `scaffold`, `fudic` and `app` as
 * pathspecs. The scaffold's initial commit never happened on Windows because of this.
 */
export function needsShell(command: string, platform: NodeJS.Platform): boolean {
  return platform === 'win32' && SHIMMED_ON_WINDOWS.has(command);
}

export function nodeCommandRunner(): CommandRunner {
  return {
    run: (command, args, dir, quiet = false, toStderr = false) => {
      mkdirSync(dir, { recursive: true });
      // Inherited, so the user sees what runs — tests, criteria; the CLI never asks anything
      // itself (§4.1). A quiet one is kept, and shown only when it fails: that is when the user
      // needs pnpm's or git's own words.
      const result = spawnSync(command, [...args], {
        cwd: dir,
        stdio: quiet ? 'pipe' : toStderr ? ['inherit', 2, 'inherit'] : 'inherit',
        shell: needsShell(command, process.platform),
      });
      if (quiet && result.status !== 0) process.stderr.write(`${result.stdout ?? ''}${result.stderr ?? ''}`);
      // A process killed by a signal has no exit code but did not succeed either, so it is
      // reported as "never ran" rather than as a zero that never happened.
      return result.error === undefined ? result.status : null;
    },
  };
}

/** Directories a project scan never descends into. `.fudic` holds what Fudic writes, not source. */
export const SKIPPED: ReadonlySet<string> = new Set(['node_modules', 'dist', '.git', 'coverage', '.vite', '.fudic']);

/**
 * Every `.fud` under `root`, as paths relative to it with POSIX separators. Used to find
 * the tags already taken (FUD0441) and the layouts available to a new page.
 */
export function walkFud(root: string, io: ReadIo): readonly string[] {
  return walkFiles(root, io, '.fud');
}

/** Every file under `root` whose name ends in `extension`, relative to it, POSIX, sorted. */
export function walkFiles(root: string, io: ReadIo, extension: string): readonly string[] {
  const found: string[] = [];
  const visit = (dir: string, prefix: string): void => {
    for (const entry of io.list(dir)) {
      if (SKIPPED.has(entry)) continue;
      const full = join(dir, entry);
      const rel = prefix === '' ? entry : `${prefix}/${entry}`;
      if (io.isDirectory(full)) visit(full, rel);
      else if (entry.endsWith(extension)) found.push(rel);
    }
  };
  if (io.isDirectory(root)) visit(root, '');
  return found.sort();
}
