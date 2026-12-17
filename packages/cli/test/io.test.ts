/**
 * The command runner, and the one decision inside it: who gets a shell.
 *
 * The `git commit` of the scaffold is spawned for real here, with a message that has spaces
 * in it, because that is the only way the defect this file exists for is observable: with
 * `shell: true` Node joins the argv into one command line without quoting, and the message
 * arrives as separate words. It is a real repository in a temporary directory, so nothing of
 * the workspace is touched.
 */

import { describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { needsShell, nodeCommandRunner, nodeReadIo, nodeWriteIo, walkFud } from '../src/io.js';
import { planToJson } from '../src/report.js';
import { MemoryFs } from './helpers.js';

/** The message `fudic new` commits with: the spaces are the whole point. */
const MESSAGE = 'chore: scaffold fudic app';

describe('nodeWriteIo.remove', () => {
  it('removes a file, and a file that is not there is not an error', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-remove-'));
    const file = join(dir, 'x.json');
    writeFileSync(file, '{}');
    nodeWriteIo().remove(file);
    expect(existsSync(file)).toBe(false);
    expect(() => nodeWriteIo().remove(file)).not.toThrow();
  });
});

describe('planToJson', () => {
  it('lists the files a plan removes, and says nothing of them when it removes none', () => {
    const plan = { changes: [], commands: [], diagnostics: [], errors: [] };
    expect(JSON.parse(planToJson({ ...plan, deletions: ['src/locales/en/x.json'] })).deletions).toEqual(['src/locales/en/x.json']);
    expect(JSON.parse(planToJson(plan))).not.toHaveProperty('deletions');
  });
});

describe('needsShell', () => {
  it('gives a shell to the package managers on Windows, and to nothing else', () => {
    // A `.cmd` shim cannot be spawned without one.
    expect(needsShell('pnpm', 'win32')).toBe(true);
    expect(needsShell('npm', 'win32')).toBe(true);
    expect(needsShell('yarn', 'win32')).toBe(true);

    // `git` is a real executable. A shell here loses the quoting of every argument, which is
    // what made `git commit -m "chore: scaffold fudic app"` read three pathspecs.
    expect(needsShell('git', 'win32')).toBe(false);

    // Everywhere else nobody needs one: the shims are a Windows arrangement.
    expect(needsShell('pnpm', 'linux')).toBe(false);
    expect(needsShell('git', 'darwin')).toBe(false);
  });
});

describe('nodeReadIo.realPath', () => {
  it('answers POSIX for a real directory, and answers itself for one that is not there', () => {
    // A library reached through a symlink has two spellings, and the walk that finds the
    // packages of a project compares them as strings — so one spelling, chosen here. A path
    // that does not exist is an absence, not a failure: it answers what it was asked.
    const dir = mkdtempSync(join(tmpdir(), 'fudic-real-'));
    const real = nodeReadIo().realPath(dir);
    expect(real).not.toContain('\\');
    expect(real.toLowerCase()).toContain('fudic-real-');
    expect(nodeReadIo().realPath('/nowhere/at/all')).toBe('/nowhere/at/all');
  });
});

describe('nodeCommandRunner', () => {
  it('commits with the message as ONE argument, spaces included', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-git-'));
    const runner = nodeCommandRunner();

    expect(runner.run('git', ['init', '-b', 'main'], dir)).toBe(0);
    // An identity and no signing, so the commit does not depend on the machine's git config.
    runner.run('git', ['config', 'user.email', 'test@fudic.invalid'], dir);
    runner.run('git', ['config', 'user.name', 'Fudic Test'], dir);
    runner.run('git', ['config', 'commit.gpgsign', 'false'], dir);

    writeFileSync(join(dir, 'README.md'), '# demo\n');
    expect(runner.run('git', ['add', '-A'], dir)).toBe(0);
    expect(runner.run('git', ['commit', '-m', MESSAGE], dir)).toBe(0);

    const subject = spawnSync('git', ['log', '-1', '--format=%s'], { cwd: dir, encoding: 'utf8' });
    expect(subject.stdout.trim()).toBe(MESSAGE);

    // And the branch is the one the plan asks for, not whatever `init.defaultBranch` says.
    const branch = spawnSync('git', ['branch', '--show-current'], { cwd: dir, encoding: 'utf8' });
    expect(branch.stdout.trim()).toBe('main');
  });

  it('reports a non-zero exit, and a command that could not start at all', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-git-'));
    const runner = nodeCommandRunner();

    // Not a repository: git exits non-zero, and the runner says so instead of swallowing it.
    expect(runner.run('git', ['log'], dir)).not.toBe(0);

    // Nothing by this name exists, so the process never started: `null`, not an exit code.
    expect(runner.run('fudic-no-such-binary', [], dir)).toBeNull();
  });

  it('toStderr: what the command writes on stdout goes to stderr (SDD-94, fudic deploy --json)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-to-stderr-'));
    // In a process of its own, so its stdout and stderr can be read apart.
    const io = pathToFileURL(fileURLToPath(new URL('../src/io.ts', import.meta.url))).href;
    const child = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--no-warnings',
        '--input-type=module',
        '-e',
        `const { nodeCommandRunner } = await import(${JSON.stringify(io)});
         const code = nodeCommandRunner().run(process.execPath, ['-e', 'process.stdout.write("built")'], ${JSON.stringify(dir)}, false, true);
         process.stdout.write('code ' + code);`,
      ],
      { encoding: 'utf8' },
    );
    expect(child.stdout).toBe('code 0');
    expect(child.stderr).toContain('built');
    // And here, where the coverage is counted.
    expect(nodeCommandRunner().run(process.execPath, ['-e', '0'], dir, false, true)).toBe(0);
  });

  it('keeps a quiet command to itself, and shows what it said only when it fails (BUG-50 §6.2)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-quiet-'));
    const runner = nodeCommandRunner();
    const written: string[] = [];
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
    try {
      expect(runner.run(process.execPath, ['-e', 'console.log("all good")'], dir, true)).toBe(0);
      expect(written).toEqual([]);

      expect(runner.run(process.execPath, ['-e', 'console.log("out"); console.error("broken"); process.exit(3)'], dir, true)).toBe(3);
      expect(written.join('')).toMatch(/^out\r?\nbroken\r?\n$/u);

      // One that never started has nothing to show, and still is not a zero.
      written.length = 0;
      expect(runner.run('fudic-no-such-binary', [], dir, true)).toBeNull();
      expect(written.join('')).toBe('');
    } finally {
      write.mockRestore();
    }
  });
});

describe('walkFud', () => {
  it('is empty for a root that is not a directory, rather than throwing', () => {
    // Since SDD-44 the sweep starts at the TARGET PROJECT's root, and a caller can name one
    // whose directory does not exist yet. That is no `.fud` files, not an exception.
    expect(walkFud('/nowhere', new MemoryFs({ 'a.fud': '' }, '/project'))).toEqual([]);
  });

  it('finds every .fud under the root, sorted, skipping node_modules and dist', () => {
    const fs = new MemoryFs(
      {
        'src/components/b.fud': '',
        'src/components/a.fud': '',
        'src/notes.md': '',
        'node_modules/pkg/x.fud': '',
        'dist/y.fud': '',
      },
      '/project',
    );

    expect(walkFud('/project', fs)).toEqual(['src/components/a.fud', 'src/components/b.fud']);
  });
});
