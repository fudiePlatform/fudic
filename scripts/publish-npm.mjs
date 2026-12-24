/**
 * Publishes to npm the tarballs of the `release` workflow:
 *
 *   node scripts/publish-npm.mjs <folder with the .tgz>             what would be published
 *   node scripts/publish-npm.mjs <folder with the .tgz> --publish   publishes it
 *
 * It needs the npm session of someone who can publish in @fudic (`npm login --registry=https://registry.npmjs.org/`). A package goes out
 * after the ones it depends on, so nobody installs one whose dependencies are not there yet. What is
 * already on npm is skipped: if it stops halfway, run it again.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Said on every publish: a machine that tries unpublished versions has `@fudic` on the local registry. */
const NPM = 'https://registry.npmjs.org/';

const [folder, flag] = process.argv.slice(2);
if (folder === undefined || (flag !== undefined && flag !== '--publish')) {
  console.error('usage: node scripts/publish-npm.mjs <folder with the .tgz> [--publish]');
  process.exit(1);
}

const pending = new Map();
for (const file of readdirSync(folder).filter((name) => name.endsWith('.tgz'))) {
  // From inside the folder: GNU tar reads the `C:` of a Windows path as a remote host.
  const text = execFileSync('tar', ['-xzOf', file, 'package/package.json'], { cwd: folder, encoding: 'utf8' });
  if (text.includes('workspace:')) throw new Error(`${file} still asks for a workspace: version; pack it with pnpm`);
  const { name, version, private: hidden, dependencies = {} } = JSON.parse(text);
  if (hidden === true || !name.startsWith('@fudic/')) throw new Error(`${file} is ${name}, which is not published`);
  pending.set(name, { version, path: resolve(join(folder, file)), dependencies: Object.keys(dependencies) });
}
if (pending.size === 0) throw new Error(`no .tgz in ${folder}`);

const versions = new Set([...pending.values()].map(({ version }) => version));
if (versions.size !== 1) throw new Error(`more than one version in ${folder}: ${[...versions].join(', ')}`);

const order = [];
while (pending.size > 0) {
  const ready = [...pending].filter(([, { dependencies }]) => !dependencies.some((name) => pending.has(name)));
  if (ready.length === 0) throw new Error(`these packages depend on each other: ${[...pending.keys()].join(', ')}`);
  for (const [name, entry] of ready.sort(([a], [b]) => a.localeCompare(b))) {
    order.push({ name, ...entry });
    pending.delete(name);
  }
}

/** Whether npm already has this version. Anything but a clear yes or no stops the script. */
async function isPublished(name, version) {
  const answer = await fetch(`${NPM}${name.replace('/', '%2f')}/${version}`);
  if (answer.status === 404) return false;
  if (answer.ok) return true;
  throw new Error(`npm answered ${answer.status} for ${name}@${version}`);
}

let out = 0;
for (const { name, version, path } of order) {
  if (await isPublished(name, version)) {
    console.log(`= ${name}@${version} is already on npm`);
    continue;
  }
  if (flag === '--publish') {
    const windows = process.platform === 'win32';
    const { status } = spawnSync('npm', ['publish', windows ? `"${path}"` : path, '--access', 'public', `--@fudic:registry=${NPM}`], { stdio: 'inherit', shell: windows });
    if (status !== 0) {
      console.error(`\n✗ ${name}@${version} was not published. Fix it and run this again: it goes on from here.`);
      process.exit(1);
    }
  }
  out += 1;
  console.log(`${flag === '--publish' ? '✓' : '·'} ${name}@${version}`);
}
console.log(flag === '--publish' ? `\n${out} published.` : `\n${out} of ${order.length} would be published. Add --publish to do it.`);
