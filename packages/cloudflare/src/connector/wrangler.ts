/** The project's own Wrangler, at the exact version it installed, run with this Node. */

import { join } from 'node:path';
import { packageDir, type CommandResult, type DeployIo } from '@fudic/deploy';
import { FUD1615, type FudDiagnostic } from '@fudic/diagnostics';

/** Wrangler's script in the project at `root`, or `undefined` when it has none. */
export function wranglerBin(root: string): string | undefined {
  const dir = packageDir(root, 'wrangler');
  return dir === undefined ? undefined : join(dir, 'bin', 'wrangler.js');
}

/** What a project without Wrangler is told. */
export const noWrangler = (): FudDiagnostic => FUD1615({ target: 'cloudflare', missing: 'wrangler', install: 'fudic add cloudflare' });

/** Wrangler's environment: no prompt to send metrics. */
export const WRANGLER_ENV: Readonly<Record<string, string>> = { WRANGLER_SEND_METRICS: 'false' };

/** Runs `wrangler <args>` from `cwd`. */
export function runWrangler(io: DeployIo, bin: string, args: readonly string[], cwd: string, stream = false): Promise<CommandResult> {
  return io.run(process.execPath, [bin, ...args], { cwd, env: WRANGLER_ENV, stream });
}

/**
 * What Wrangler said that failed, without its stack or its banner: the `✘ [ERROR]` blocks with what
 * follows each one (the file and the line), or the last lines it wrote.
 */
export function wranglerError(result: CommandResult): string {
  const text = `${result.stderr}\n${result.stdout}`.replace(/\u001b\[[0-9;]*m/gu, '');
  const blocks = text.split(/\n(?=\s*✘ \[ERROR\])/u).filter((block) => /✘ \[ERROR\]/u.test(block));
  const kept = blocks.length > 0 ? blocks : [text.trim().split('\n').slice(-5).join('\n')];
  return kept
    .map((block) =>
      block
        .split('\n')
        .filter((line) => line.trim() !== '' && !/^\s+at\s/u.test(line) && !/If you think this is a bug/u.test(line))
        .map((line) => line.replace(/✘ \[ERROR\]\s*/u, '').trim())
        .join('\n  '),
    )
    .join('\n  ')
    .trim();
}
