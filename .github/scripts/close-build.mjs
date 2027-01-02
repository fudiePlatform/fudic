// Builds what changed since the last build of this pull request, and packs everything the build made.
// Arguments: the folder that is kept between runs, and the archive to write. The folder holds the
// last archive and the print of each package it was built from: with the same packages, it is
// unpacked and only those whose print is another are built; without it, or with
// CLOSE_REUSE other than `true`, everything is.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildPrint, git, ownerOf, workspace } from './close-inputs.mjs';

const [kept, archive] = process.argv.slice(2);
const packed = join(kept, 'build.tgz');
const record = join(kept, 'prints.json');
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', ...options });

const prints = Object.fromEntries(workspace.map((pkg) => [pkg.name, buildPrint(pkg)]));
const before = process.env.CLOSE_REUSE === 'true' && existsSync(packed) && existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : undefined;
const same = before !== undefined && Object.keys(before).sort().join() === Object.keys(prints).sort().join();

/** What git ignores and the build makes: neither dependencies nor reports. */
const outputs = () =>
  git('ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory')
    .split('\0')
    .filter((path) => path !== '' && !/node_modules\/|coverage\/|test-results\/|playwright-report\//u.test(path));

if (!same) {
  run('pnpm', ['build']);
} else {
  run('tar', ['-xzf', packed]);
  const stale = workspace.filter(({ name }) => before[name] !== prints[name]);
  const names = new Set(stale.map(({ name }) => name));
  for (const path of outputs()) if (names.has(ownerOf(path)?.name)) rmSync(path, { recursive: true, force: true });
  // `web` only builds its apps, which are packages of their own.
  const build = stale.filter(({ name, manifest }) => manifest.scripts?.build !== undefined && name !== 'web');
  console.log(`${workspace.length - stale.length} of ${workspace.length} packages are built; to build: ${build.map(({ name }) => name).join(', ') || 'none'}`);
  if (build.length > 0) run('pnpm', [...build.flatMap(({ name }) => ['--filter', name]), 'build']);
  run('node', ['examples/pieces-bench/check.mjs', '.']);
}

run('tar', ['--null', '-czf', archive, '-T', '-'], { stdio: ['pipe', 'inherit', 'inherit'], input: outputs().join('\0') });
mkdirSync(kept, { recursive: true });
copyFileSync(archive, packed);
writeFileSync(record, JSON.stringify(prints));
