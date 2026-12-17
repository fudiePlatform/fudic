/**
 * The end-to-end suite, in one of its three shapes.
 *
 *   node e2e.mjs [playwright args]                    the two builds on a static host (serve.mjs)
 *   node e2e.mjs --cloudflare=one [playwright args]   one Cloudflare group for tienda and admin
 *   node e2e.mjs --cloudflare=two [playwright args]   a group for each
 *
 * The committed `fudic.json` of both apps say one group, "tienda". For two, admin's says "admin"
 * while the apps build and the suite runs, and is put back after, whatever happened: the group is
 * read at build time, into `.fudic/edge/deploy.json`.
 *
 * On Cloudflare the suite runs against `fudic preview` of this branch's CLI: each group under
 * `wrangler dev`, both apps behind one origin.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ADMIN_CONFIG = fileURLToPath(new URL('apps/admin/fudic.json', import.meta.url));

const args = process.argv.slice(2);
const flag = args.find((arg) => arg.startsWith('--cloudflare='));
const groups = flag?.slice('--cloudflare='.length);
if (groups !== undefined && groups !== 'one' && groups !== 'two') {
  console.error(`--cloudflare takes one or two, not "${groups}"`);
  process.exit(2);
}
const playwright = args.filter((arg) => arg !== flag);

/** Runs a command here, its output to ours; its exit code. */
function sh(command, commandArgs, env = {}) {
  const result = spawnSync(command, commandArgs, { cwd: HERE, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });
  return result.status ?? 1;
}

const before = readFileSync(ADMIN_CONFIG, 'utf8');
let code = 1;
try {
  if (groups === 'two') {
    const config = JSON.parse(before);
    writeFileSync(ADMIN_CONFIG, `${JSON.stringify({ ...config, deploy: { ...config.deploy, group: 'admin' } }, null, 2)}\n`);
  }
  code = sh('pnpm', ['apps']);
  if (code === 0) code = sh('pnpm', ['exec', 'playwright', 'test', ...playwright], groups === undefined ? {} : { FUDIC_E2E_CLOUDFLARE: groups });
} finally {
  writeFileSync(ADMIN_CONFIG, before);
}
process.exit(code);
