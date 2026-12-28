/**
 * Gives every package, the VS Code extension and everything that names their version the same new
 * one: `node scripts/set-version.mjs 0.1.0`. It edits files and nothing else. A release does not call
 * it by hand: `version.mjs` works out the number and writes the changelog too.
 *
 * What changes: the `version` of each `packages/*`, the `VERSION` constants of their sources, and
 * every `@fudic/<name>` written next to the current version (the tutorials' manifests, the tests
 * and the examples). What stays: `docs/`, which tells what happened, and versions that only stand
 * for "some version" in a test, such as `/_fudic/0.0.1/core/signal.js`.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = /\.(?:[cm]?[jt]s|json|jsonc|fud|md|snap|tmpl|ya?ml)$/u;
const SKIPPED = /^(?:docs\/|CHANGELOG\.md$|\.changeset\/|packages\/(?:deploy|vite)\/test\/|pnpm-lock\.yaml$)/u;

const next = process.argv[2] ?? '';
if (!/^\d+\.\d+\.\d+$/u.test(next)) {
  // The Marketplace takes no prerelease version, and the extension carries the same number.
  console.error('usage: node scripts/set-version.mjs <major.minor.patch>');
  process.exit(1);
}

const current = JSON.parse(readFileSync(join(ROOT, 'packages/core/package.json'), 'utf8')).version;
const now = current.replaceAll('.', '\\.');

/** `@fudic/core": "0.0.1`, `@fudic/http 0.0.1`, `name: '@fudic/x', version: '0.0.1`. */
const NAMED = new RegExp(`(@fudic/[a-z0-9-]+(?:@@?|['"]?:? ['"]?[\\^~]?|['"], version: ['"]))${now}(?![\\d-])`, 'gu');
const CONSTANT = new RegExp(`((?:const (?:FUDIC_)?VERSION = |VERSION\\)\\.toBe\\()')${now}(?=')`, 'gu');
const OWN = new RegExp(`^(  "version": ")${now}(?=")`, 'mu');

const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
  .split('\0')
  .filter((file) => TEXT.test(file) && !SKIPPED.test(file));

let changed = 0;
for (const file of files) {
  const path = join(ROOT, file);
  const before = readFileSync(path, 'utf8');
  let after = before.replace(NAMED, `$1${next}`);
  if (/^packages\/[^/]+\/(?:src|test)\//u.test(file)) after = after.replace(CONSTANT, `$1${next}`);
  if (/^packages\/[^/]+\/package\.json$/u.test(file)) after = after.replace(OWN, `$1${next}`);
  if (after === before) continue;
  writeFileSync(path, after);
  changed += 1;
}
console.log(`${current} → ${next}: ${changed} files`);
