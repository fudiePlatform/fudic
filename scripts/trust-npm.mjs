/**
 * Lets `.github/workflows/release.yml` publish every package to npm with no token:
 *
 *   node scripts/trust-npm.mjs         what would be configured
 *   node scripts/trust-npm.mjs --yes   configures it
 *
 * Run once, by an owner of @fudic with an npm session, when every package is on npm: npm trusts only
 * packages that exist. The first one asks for the second factor; mark there "skip for 5 minutes"
 * and the others go without asking. npm drops a trust that publishes nothing in two days, so this
 * goes right before a release. A package that already has one is reported, and the rest go on.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGES = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages');
const flag = process.argv[2];
if (flag !== undefined && flag !== '--yes') {
  console.error('usage: node scripts/trust-npm.mjs [--yes]');
  process.exit(1);
}

const names = readdirSync(PACKAGES)
  .map((dir) => join(PACKAGES, dir, 'package.json'))
  .filter((path) => existsSync(path))
  .map((path) => JSON.parse(readFileSync(path, 'utf8')))
  .filter((manifest) => manifest.private !== true)
  .map(({ name }) => name);

const failed = [];
for (const name of names) {
  // The npm that Node 22 brings has no `trust`.
  const args = ['--yes', 'npm@11.21.3', 'trust', 'github', name, '--file', 'release.yml', '--repo', 'fudiePlatform/fudic', '--allow-publish', '--registry', 'https://registry.npmjs.org/', '--yes'];
  if (flag === undefined) {
    console.log(`· ${name}`);
    continue;
  }
  const { status } = spawnSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (status === 0) console.log(`✓ ${name}`);
  else failed.push(name);
  // npm asks for a pause between calls.
  await new Promise((done) => setTimeout(done, 2000));
}
if (flag === undefined) console.log(`\n${names.length} packages. Add --yes to configure them.`);
else if (failed.length > 0) {
  console.error(`\n✗ not configured, see above why: ${failed.join(', ')}`);
  process.exit(1);
} else console.log(`\n${names.length} packages trust release.yml.`);
