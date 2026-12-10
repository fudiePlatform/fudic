/**
 * Finding CLI-45: what the generators write is already formatted. Every step of
 * `pnpm verify:generated` runs in memory, and `fudic fmt --check` then finds nothing to change in
 * either project, so a `fmt --check` in a user's CI is green from the first commit.
 */

import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from '../src/run.js';
import { captureStreams, MemoryFs, RecordingRunner } from './helpers.js';

interface Step {
  readonly in: string;
  readonly argv: readonly string[];
}

const SCRIPT = fileURLToPath(new URL('../../../scripts/verify-generated.mjs', import.meta.url));
const ROOT = '/w';

async function cli(fs: MemoryFs, cwd: string, argv: readonly string[]): Promise<{ code: number; out: string }> {
  const capture = captureStreams();
  const code = await run([...argv, '--cwd', cwd], { readIo: fs, writeIo: fs, runner: new RecordingRunner(), streams: capture.streams });
  return { code, out: `${capture.stdout()}${capture.stderr()}` };
}

describe('what the generators write (CLI-45)', () => {
  it('passes fudic fmt --check in the workspace and in the app', async () => {
    const { STEPS, PROJECTS } = (await import(pathToFileURL(SCRIPT).href)) as { STEPS: readonly Step[]; PROJECTS: readonly string[] };
    const fs = new MemoryFs({}, ROOT);
    // `g showcase` loads the installed workbench from disk, which a project in memory has not got.
    for (const step of STEPS.filter((one) => one.argv[1] !== 'showcase')) {
      const argv = step.argv[0] === 'new' ? [...step.argv, '--no-install', '--no-git'] : step.argv;
      const { code, out } = await cli(fs, `${ROOT}/${step.in}`, argv);
      expect(code, `fudic ${argv.join(' ')}\n${out}`).toBe(0);
    }
    for (const project of PROJECTS) {
      const { out } = await cli(fs, `${ROOT}/${project}`, ['fmt', '--dry-run']);
      expect(out.split('\n').filter((line) => line.startsWith('  modify')), `${project}\n${out}`).toEqual([]);
    }
  });
});
