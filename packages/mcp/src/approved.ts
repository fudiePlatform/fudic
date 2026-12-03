/**
 * What the user approved, kept as they saw it (finding 47): a copy of a piece's `.fudspec` and
 * fixture under `.fudic/approved/`, taken when the approval is recorded. When the approval
 * expires, what changed since is a diff against that copy, whether or not the files were ever
 * committed — git only knows what was.
 */

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Where the copies live, inside the project: `.fudic/` is not committed. */
const APPROVED_DIR = '.fudic/approved';

/** The `.fudspec` and the fixture of a piece, relative to the project: what its approval signs. */
export function signedFiles(piece: string): readonly string[] {
  const stem = piece.slice(0, -'.fud'.length);
  return [`${stem}.fudspec`, `${stem}.fixture.ts`];
}

/** Keeps the files of `piece` (relative to `root`) as the user approved them now. */
export function keepApproved(root: string, piece: string): void {
  for (const file of signedFiles(piece)) {
    if (!existsSync(join(root, file))) continue;
    const copy = join(root, APPROVED_DIR, file);
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(join(root, file), copy);
  }
}

/**
 * What changed in the files of `piece` since they were approved, as `git diff` writes it; `null`
 * when no copy was kept (an approval of the CLI, or of before the copies) or git is not there.
 */
export function diffApproved(root: string, piece: string, diff: NoIndexDiff = gitNoIndex): string | null {
  const pairs = signedFiles(piece)
    .map((file) => [`${APPROVED_DIR}/${file}`, file] as const)
    .filter(([copy]) => existsSync(join(root, copy)));
  if (pairs.length === 0) return null;
  try {
    const text = pairs.map(([copy, file]) => diff(root, copy, file)).join('');
    // A file that is gone git cannot read: it writes nothing, and there is nothing to show.
    return text === '' ? null : text;
  } catch {
    return null; // no git to write the diff with
  }
}

/** The diff of two files of `root`, as `git diff --no-index` writes it. Injected by the tests. */
export type NoIndexDiff = (root: string, a: string, b: string) => string;

/** `git diff --no-index`, which answers 1 when the files differ: that is its output, not a failure. */
const gitNoIndex: NoIndexDiff = (root, a, b) => {
  try {
    return execFileSync('git', ['diff', '--no-index', '--', a, b], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (error) {
    const { status, stdout } = error as { status?: number; stdout?: string };
    if (status === 1 && stdout !== undefined) return stdout;
    throw error;
  }
};
