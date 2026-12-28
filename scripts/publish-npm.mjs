/**
 * Publishes to npm the tarballs of the `release` workflow:
 *
 *   node scripts/publish-npm.mjs <folder with the .tgz>             what would be published
 *   node scripts/publish-npm.mjs <folder with the .tgz> --publish   publishes it
 *   node scripts/publish-npm.mjs <folder with the .tgz> --wait      waits until npm serves it all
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
if (folder === undefined || (flag !== undefined && flag !== '--publish' && flag !== '--wait')) {
  console.error('usage: node scripts/publish-npm.mjs <folder with the .tgz> [--publish | --wait]');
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

/**
 * `yes`, `no` or `processing`: npm holds the first version of a new package for some minutes, with a
 * `0.0.0-stage` in its place. Anything but a clear answer stops the script.
 */
async function stateOf(name, version) {
  let problem;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (attempt > 0) await new Promise((done) => setTimeout(done, attempt * 2000));
    try {
      const answer = await fetch(`${NPM}${name.replace('/', '%2f')}`);
      if (answer.status === 404) return 'no';
      if (answer.ok) {
        const { versions = {}, 'dist-tags': tags = {} } = await answer.json();
        if (version in versions) return 'yes';
        return tags.latest === '0.0.0-stage' ? 'processing' : 'no';
      }
      problem = `npm answered ${answer.status}`;
    } catch (error) {
      // A dropped connection, not an answer: ask again.
      problem = error.cause?.message ?? error.message;
    }
  }
  throw new Error(`could not ask npm for ${name}@${version}: ${problem}`);
}

if (flag === '--wait') {
  const deadline = Date.now() + 20 * 60_000;
  for (;;) {
    const states = await Promise.all(order.map(({ name, version }) => stateOf(name, version)));
    const missing = order.filter((_, index) => states[index] !== 'yes').map(({ name }) => name);
    if (missing.length === 0) break;
    console.log(`npm does not serve yet: ${missing.join(', ')}`);
    if (Date.now() > deadline) process.exit(1);
    await new Promise((done) => setTimeout(done, 20_000));
  }
  console.log(`npm serves the ${order.length} packages.`);
  process.exit(0);
}

// All asked before the first one goes out: `npm publish` can wait minutes for the second factor, and
// by then npm has closed the connection.
const states = await Promise.all(order.map(({ name, version }) => stateOf(name, version)));

let out = 0;
for (const [index, { name, version, path }] of order.entries()) {
  if (states[index] !== 'no') {
    console.log(states[index] === 'yes' ? `= ${name}@${version} is already on npm` : `~ ${name}@${version} is sent; npm is still checking it`);
    continue;
  }
  if (flag === '--publish') {
    const windows = process.platform === 'win32';
    const { status } = spawnSync('npm', ['publish', windows ? `"${path}"` : path, '--access', 'public', `--@fudic:registry=${NPM}`], { stdio: 'inherit', shell: windows });
    // npm takes a while to show what it just accepted: a run right after another may try one that is already in.
    if (status !== 0 && (await stateOf(name, version)) === 'no') {
      console.error(`\n✗ ${name}@${version} was not published. Fix it and run this again: it goes on from here.`);
      process.exit(1);
    }
  }
  out += 1;
  console.log(`${flag === '--publish' ? '✓' : '·'} ${name}@${version}`);
}
console.log(flag === '--publish' ? `\n${out} published.` : `\n${out} of ${order.length} would be published. Add --publish to do it.`);
