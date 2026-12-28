/**
 * `pnpm verify:tutorials`: every tutorial's solution still does what its tutorial says.
 *
 * It builds the packages and publishes them to the local registry, then copies each
 * `tutorials/<slug>/` to a temporary folder and, installing from that registry as a user would,
 * runs `fudic build`, `fudic test` and, when the solution has criteria, `fudic spec`. Then it
 * serves the build with `fudic preview` and sends the requests of `tutorial-checks.mjs`. It exits 0
 * only when every solution is green, and lists the findings each green solution backs.
 *
 * Not part of `pnpm test`: it needs a registry, an install per tutorial and a long while. It is the
 * gate before fixing a version of the packages.
 *
 * Usage:
 *   node scripts/verify-tutorials.mjs                     build, publish, check every solution
 *   node scripts/verify-tutorials.mjs --no-build          the dist folders are current
 *   node scripts/verify-tutorials.mjs --only a,b          only these solutions
 *   node scripts/verify-tutorials.mjs --part 2/6          the second sixth of them, for six machines
 *   node scripts/verify-tutorials.mjs --packages <folder> the .tgz of a release, not built here
 *   node scripts/verify-tutorials.mjs --keep              leave the temporary folder to look at
 */

import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BACKED_BY_TESTS, CHECKS } from './tutorial-checks.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const TUTORIALS = join(ROOT, 'tutorials');

/** Away from the 5173 and 4173 a person may be using while this runs. */
const PREVIEW_PORT = 4399;
const READY_TIMEOUT_MS = 60_000;

const WINDOWS = process.platform === 'win32';

/** Run a command and keep its output; Windows needs a shell for `.cmd` shims. */
function exec(command, args, cwd, env) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', shell: WINDOWS });
  return { status: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}` };
}

/** True when any file under `dir`, outside node_modules, ends with `suffix`. */
function hasFile(dir, suffix) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory() ? hasFile(path, suffix) : name.endsWith(suffix)) return true;
  }
  return false;
}

/** Starts `fudic preview` on PREVIEW_PORT and resolves once it answers; the result stops it. */
async function startPreview(cwd, env) {
  const child = spawn('pnpm', ['exec', 'fudic', 'preview', '--port', String(PREVIEW_PORT)], { cwd, env, shell: WINDOWS });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const stop = () => {
    if (WINDOWS) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else child.kill();
  };
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      await fetch(`http://localhost:${PREVIEW_PORT}/`, { redirect: 'manual' });
      return { stop, output: () => output };
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  stop();
  throw new Error(`fudic preview did not answer on ${PREVIEW_PORT}\n${output}`);
}

/** Sends one check; returns the reasons it failed, empty when it passed. */
async function runCheck(check, etags) {
  const headers = { accept: 'text/html', ...check.request };
  if (headers['if-none-match'] === '@etag') headers['if-none-match'] = etags.get(check.path) ?? '';
  const response = await fetch(`http://localhost:${PREVIEW_PORT}${check.path}`, { headers, redirect: 'manual' });
  const body = await response.text();
  const etag = response.headers.get('etag');
  if (etag !== null) etags.set(check.path, etag);
  const reasons = [];
  const status = check.status ?? 200;
  if (response.status !== status) reasons.push(`status ${response.status}, expected ${status}`);
  for (const text of check.contains ?? []) if (!body.includes(text)) reasons.push(`body lacks ${JSON.stringify(text)}`);
  for (const text of check.absent ?? []) if (body.includes(text)) reasons.push(`body has ${JSON.stringify(text)}`);
  for (const [name, text] of Object.entries(check.headers ?? {})) {
    const value = response.headers.get(name);
    if (value === null || !value.includes(text)) reasons.push(`${name}: ${JSON.stringify(value)} lacks ${JSON.stringify(text)}`);
  }
  return reasons;
}

/** Install, build, test, spec and the requests of one solution. Returns its failure, if any. */
async function verify(slug, at, env) {
  const dir = join(at, slug);
  cpSync(join(TUTORIALS, slug), dir, { recursive: true });
  const steps = [
    ['pnpm', ['install']],
    ['pnpm', ['exec', 'fudic', 'build']],
    ['pnpm', ['exec', 'fudic', 'test']],
    ...(hasFile(dir, '.fudspec') ? [['pnpm', ['exec', 'fudic', 'spec']]] : []),
  ];
  for (const [command, args] of steps) {
    const { status, output } = exec(command, args, dir, env);
    if (status !== 0) return { label: `${command} ${args.join(' ')}`, output };
  }
  const checks = CHECKS[slug] ?? [];
  if (checks.length === 0) return undefined;
  const preview = await startPreview(dir, env).catch((error) => ({ error }));
  if ('error' in preview) return { label: 'fudic preview', output: String(preview.error.message) };
  try {
    const etags = new Map();
    for (const check of checks) {
      const reasons = await runCheck(check, etags);
      if (reasons.length > 0) return { label: `GET ${check.path}`, output: reasons.join('\n') };
    }
  } finally {
    preview.stop();
  }
  return undefined;
}

async function main() {
  const argv = process.argv.slice(2);
  const flags = new Set(argv);
  const valueOf = (flag) => (flags.has(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const only = valueOf('--only')?.split(',');
  const [part, parts] = (valueOf('--part') ?? '1/1').split('/').map(Number);
  if (!(part >= 1 && part <= parts)) throw new Error('--part takes one of its parts, such as 2/6');
  const packages = valueOf('--packages');
  const slugs = readdirSync(TUTORIALS)
    .filter((name) => existsSync(join(TUTORIALS, name, 'package.json')))
    .filter((name) => only === undefined || only.includes(name))
    .filter((_, index) => index % parts === part - 1);
  if (slugs.length === 0) throw new Error('no tutorial to check');
  const { REGISTRY, startRegistry } = await import('./local-registry.mjs');
  const stopRegistry = await startRegistry({
    build: !flags.has('--no-build'),
    packages: packages === undefined ? undefined : resolve(packages),
  });
  const at = mkdtempSync(join(tmpdir(), 'fudic-tutorials-'));
  // Installs resolve `@fudic/*` from the registry the packages were just published to.
  // On CI pnpm would refuse an install that adds a dependency; on a person's machine it does not.
  const env = { ...process.env, pnpm_config_registry: REGISTRY, pnpm_config_frozen_lockfile: 'false' };
  const failed = [];
  const backed = new Set();
  try {
    for (const slug of slugs) {
      process.stdout.write(`› ${slug} `);
      const failure = await verify(slug, at, env);
      if (failure === undefined) {
        console.log('✓');
        for (const check of CHECKS[slug] ?? []) for (const finding of check.findings ?? []) backed.add(finding);
        for (const finding of BACKED_BY_TESTS[slug] ?? []) backed.add(finding);
      } else {
        console.log(`✗ ${failure.label}`);
        failed.push({ slug, ...failure });
      }
    }
  } finally {
    stopRegistry();
    if (!flags.has('--keep')) rmSync(at, { recursive: true, force: true });
  }
  const findings = [...backed].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  console.log(`\nFindings backed by a green solution (${findings.length}): ${findings.join(', ')}`);
  if (failed.length > 0) {
    for (const failure of failed) console.error(`\n✗ ${failure.slug}: ${failure.label}\n${failure.output}`);
    console.error(`\n${failed.length} of ${slugs.length} solutions failed`);
    process.exit(1);
  }
  console.log(`✓ ${slugs.length} solutions green${flags.has('--keep') ? ` — kept in ${at}` : ''}`);
}

await main();
