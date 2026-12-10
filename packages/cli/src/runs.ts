/**
 * What `fudic test` and `fudic spec` leave in the history of each piece (hallazgo 30): a `tests`
 * or `spec_run` line in its `.fudlog`, as the MCP's `fudic_test` and `fudic_spec_run` write them,
 * so that `fudic history` and `fudic approve` see the runs of whoever works without an agent.
 *
 * The runs happen in other processes. So the hashes of the pieces are taken here before them —
 * what is about to be tested — and what the runner left is read after: the counts
 * `runner/vitest-projects.mjs` writes, or the last report of the workbench.
 */

import { relative } from 'node:path';
import { recordSpecRun, recordTestRun, snapshot, type CriterionOutcome, type HistoryIo, type Snapshot, type TestOutcome } from '@fudic/history';
import { SPEC_EXTENSION } from '@fudic/spec';
import { walkFiles, type ReadIo } from './io.js';
import { joinPosix, toPosix } from './paths.js';

/** The workbench's last report of a project, relative to its root: its `LAST_SPEC_REPORT`. */
export const LAST_SPEC_REPORT = '.fudic/runs/last-spec.json';

/** A test of a piece is named after its `.fud`: what `@fudic/history` reads it by. */
const TEST_EXTENSION = '.test.ts';

/** One project, as it was before its run. */
export interface Before {
  /** Absolute, POSIX. */
  readonly dir: string;
  readonly history: HistoryIo;
  readonly snapshot: Snapshot;
  /** The workbench's last report before the run: a run that left another one is the one to record. */
  readonly last?: string;
}

/** How a test file did, as the runner writes it: the file absolute. */
interface FileOutcome {
  readonly file: string;
  readonly pass: number;
  readonly fail: number;
  readonly broken: number;
}

/** The pieces of a project that have tests (`test`) or criteria (`spec`) beside them. */
function piecesOf(kind: 'test' | 'spec', dir: string, io: ReadIo): readonly string[] {
  const sibling = kind === 'test' ? TEST_EXTENSION : SPEC_EXTENSION;
  return walkFiles(dir, io, sibling)
    .map((file) => joinPosix(dir, `${file.slice(0, -sibling.length)}.fud`))
    .filter((piece) => io.exists(piece));
}

/** Each project's hashes before its run, and the workbench's last report of it. */
export async function beforeRuns(
  kind: 'test' | 'spec',
  dirs: readonly string[],
  io: ReadIo,
  historyOf: (dir: string) => HistoryIo,
): Promise<readonly Before[]> {
  const befores: Before[] = [];
  for (const dir of dirs.map(toPosix)) {
    const history = historyOf(dir);
    const report = joinPosix(dir, LAST_SPEC_REPORT);
    befores.push({
      dir,
      history,
      snapshot: await snapshot(piecesOf(kind, dir, io), history),
      ...(kind === 'spec' && io.exists(report) ? { last: io.read(report) } : {}),
    });
  }
  return befores;
}

/**
 * `file` relative to `dir` when it is inside it; a file of another project of the run starts with
 * `..`. `path.relative`, and not a comparison of strings: Windows ignores the case of a path, and
 * vitest writes the drive as it pleases.
 */
function inside(dir: string, file: string): string | undefined {
  const rel = toPosix(relative(dir, file));
  return rel.startsWith('..') ? undefined : rel;
}

/**
 * A `tests` line for each piece whose tests ran, from the counts the runner wrote to `outcomes`.
 * No file there means the runner never got to the end: nothing ran that a history could keep.
 */
export async function recordTests(befores: readonly Before[], outcomes: string, io: ReadIo): Promise<void> {
  const files = io.exists(outcomes) ? (JSON.parse(io.read(outcomes)) as readonly FileOutcome[]) : [];
  for (const before of befores) {
    const own = files.flatMap((outcome): TestOutcome['files'][number][] => {
      const file = inside(before.dir, outcome.file);
      return file === undefined ? [] : [{ ...outcome, file }];
    });
    await recordTestRun({ files: own }, before.snapshot, before.history);
  }
}

/** A `spec_run` line for each piece whose criteria ran: from the report the workbench left, if it left one. */
export function recordSpecs(before: Before, io: ReadIo): Promise<void> {
  const report = joinPosix(before.dir, LAST_SPEC_REPORT);
  // No report now means there was none before either: the run left nothing, as one that left it as it was.
  const text = io.exists(report) ? io.read(report) : before.last;
  return text === before.last ? Promise.resolve() : recordSpecRun({ reports: JSON.parse(text!) as readonly CriterionOutcome[] }, before.snapshot, before.history);
}
