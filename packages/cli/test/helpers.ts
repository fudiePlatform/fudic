/**
 * Test doubles for the two filesystem seams and the command runner. The plan phase is
 * pure by construction (SDD-22 §3.2), so every command can be exercised end to end
 * without touching the disk — which is exactly what makes `--dry-run` provable.
 */

import { resolve } from 'node:path';
import type { CommandRunner, ReadIo, WriteIo } from '../src/io.js';
import type { Streams } from '../src/run.js';
import type { FileChange } from '../src/types.js';

/** The text a planned change writes; a missing change or a binary one fails the test. */
export function contentsOf(change: FileChange | undefined): string {
  if (change === undefined) throw new Error('no such change');
  if (!('contents' in change)) throw new Error(`${change.path} is binary`);
  return change.contents;
}

// The drive letter in any case, as Windows reads it: `@fudic/typecheck` writes it in lower case.
const key = (path: string): string => resolve(path).replace(/\\/gu, '/').replace(/^[a-z]:/u, (drive) => drive.toUpperCase());

/**
 * A `MemoryFs` that is a fudic PROJECT — that is, one carrying a `fudic.json`.
 *
 * Since SDD-44 §4.3 a generated piece goes to a project, and a directory with no `fudic.json`
 * at or above it is not one: `fudic g component` there is FUD0781, not a component written
 * into a directory nobody claimed. So a fixture for the generators has to be a project, the
 * way every tree `fudic new` writes has been one since SDD-41.
 */
export function projectFs(
  entries: Readonly<Record<string, string>> = {},
  cwd = '/project',
  config: Readonly<Record<string, unknown>> = { id: 'demo', kind: 'app' },
): MemoryFs {
  return new MemoryFs({ 'fudic.json': JSON.stringify(config), ...entries }, cwd);
}

export class MemoryFs implements ReadIo, WriteIo {
  readonly files = new Map<string, string>();

  constructor(entries: Readonly<Record<string, string>> = {}, readonly cwd = '/project') {
    for (const [path, contents] of Object.entries(entries)) this.write(resolve(cwd, path), contents);
  }

  exists(path: string): boolean {
    return this.files.has(key(path)) || this.isDirectory(path);
  }

  read(path: string): string {
    const contents = this.files.get(key(path));
    if (contents === undefined) throw new Error(`ENOENT ${path}`);
    return contents;
  }

  remove(path: string): void {
    this.files.delete(key(path));
  }

  list(dir: string): readonly string[] {
    const prefix = `${key(dir)}/`;
    const names = new Set<string>();
    for (const path of this.files.keys()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const head = rest.split('/')[0];
      if (head !== undefined && head !== '') names.add(head);
    }
    return [...names];
  }

  /** No symlinks in a Map: a path is already its own real name. */
  realPath(path: string): string {
    return key(path);
  }

  isDirectory(path: string): boolean {
    const prefix = `${key(path)}/`;
    for (const file of this.files.keys()) if (file.startsWith(prefix)) return true;
    return false;
  }

  write(path: string, contents: string): void {
    this.files.set(key(path), contents);
  }

  /** A binary file: its bytes are kept apart, and as text it reads empty. */
  readonly bytes = new Map<string, Uint8Array>();

  writeBytes(path: string, bytes: Uint8Array): void {
    this.files.set(key(path), '');
    this.bytes.set(key(path), bytes);
  }

  /** Paths relative to `cwd`, POSIX, sorted — the shape assertions read best in. */
  paths(): readonly string[] {
    const prefix = `${key(this.cwd)}/`;
    return [...this.files.keys()].map((path) => (path.startsWith(prefix) ? path.slice(prefix.length) : path)).sort();
  }

  at(relative: string): string {
    return this.read(resolve(this.cwd, relative));
  }
}

/**
 * Records what was run and reports success, unless a status was given for a command name.
 *
 * `statuses` keys on the executable alone (`pnpm`, `git`) because that is what a test wants
 * to say: "the install fails". `null` stands for a process that never started.
 */
export class RecordingRunner implements CommandRunner {
  readonly commands: string[] = [];

  constructor(private readonly statuses: Readonly<Record<string, number | null>> = {}) {}

  run(command: string, args: readonly string[], dir: string): number | null {
    // The folder as `MemoryFs.realPath` names it, whatever the case of the drive letter the tests
    // were started from: VS Code opens the folder as `c:\`, a terminal as `C:\`.
    this.commands.push(`${[command, ...args].join(' ')} @ ${dir.replace(/\\/gu, '/').replace(/^[a-z]:/u, (drive) => drive.toUpperCase())}`);
    return command in this.statuses ? (this.statuses[command] as number | null) : 0;
  }
}

export function captureStreams(): { streams: Streams; stdout: () => string; stderr: () => string } {
  let out = '';
  let err = '';
  return {
    streams: {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
    stdout: () => out,
    stderr: () => err,
  };
}
