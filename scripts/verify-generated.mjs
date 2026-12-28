/**
 * `pnpm verify:generated`: what the generators write passes green without touching it.
 *
 * It builds the packages and publishes them to the local registry, then, in a temporary folder
 * and installing from that registry as a user would, runs every generator of the table below and
 * `pnpm test`, `pnpm spec` and `pnpm build` in each project, and asks each project's own MCP
 * server for its `fudic_status`. It exits 0 only when all of it is
 * green; otherwise it says which command failed and prints its output.
 *
 * Not part of `pnpm test`: it needs a registry, an install and several minutes. It is run when a
 * change to the CLI or its templates lands. A test of the CLI checks that every generator is in
 * `STEPS`, so none can be added without being run here.
 *
 * Usage:
 *   node scripts/verify-generated.mjs              build, publish, generate, check
 *   node scripts/verify-generated.mjs --no-build   the dist folders are current
 *   node scripts/verify-generated.mjs --keep       leave the temporary folder to look at
 *   node scripts/verify-generated.mjs --packages <folder>   the .tgz of a release, not built here
 *   node scripts/verify-generated.mjs --npm        what npm serves: after publishing a version
 *
 * With the last two the CLI is the installed one too, and nothing of this checkout is tried.
 */

import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const FUDIC = join(ROOT, 'packages', 'cli', 'dist', 'bin.js');

/**
 * The commands, in order, as a user types them. `in` is the folder they run in, inside the
 * temporary one; `covers` is the generator each one exercises (`fudic g <type>`), which is what
 * the test of the CLI compares with its list of generators.
 */
export const STEPS = [
  { in: '.', argv: ['new', 'acme', '--workspace', '--app', 'web', '--uses', 'ui'] },
  { in: 'acme', argv: ['g', 'component', 'acme-button', '--project', 'ui'], covers: 'component' },
  { in: 'acme', argv: ['g', 'page', 'about', '--server', '--project', 'web'], covers: 'page' },
  { in: 'acme', argv: ['g', 'component', 'web-cart', '--project', 'web'] },
  { in: 'acme', argv: ['g', 'api', 'src/components/web-cart', '--project', 'web'], covers: 'api' },
  { in: 'acme', argv: ['g', 'layout', 'docs', '--project', 'web'], covers: 'layout' },
  { in: 'acme', argv: ['g', 'spec', 'acme-badge', '--project', 'ui'], covers: 'spec' },
  { in: 'acme', argv: ['g', 'spec', '/about', '--project', 'web'] },
  { in: 'acme', argv: ['g', 'flow', 'sign-up', '--project', 'web'], covers: 'flow' },
  { in: 'acme', argv: ['g', 'snippet', 'ui', 'productCard', '--project', 'ui'], covers: 'snippet' },
  { in: 'acme', argv: ['g', 'service', 'cart', '--project', 'web'], covers: 'service' },
  { in: 'acme', argv: ['g', 'form', 'person', '--project', 'web'], covers: 'form' },
  { in: 'acme', argv: ['g', 'pipe', 'truncate', '--project', 'web'], covers: 'pipe' },
  { in: 'acme', argv: ['g', 'middleware', 'audit', '--client', '--server', '--project', 'web'], covers: 'middleware' },
  { in: 'acme', argv: ['g', 'rule', 'unique-email', '--runs', 'remote', '--project', 'web'], covers: 'rule' },
  { in: 'acme', argv: ['g', 'style', 'theme', '--project', 'web'], covers: 'style' },
  { in: 'acme', argv: ['g', 'term', 'then', 'cart-has', '--project', 'web'], covers: 'term' },
  // Before `g app`: the new app depends on the library whose error page it paints with (SDD-87).
  // A library's error page links its own layout (SDD-88): the library gets one first.
  { in: 'acme', argv: ['g', 'layout', '_layout', '--project', 'ui'] },
  { in: 'acme', argv: ['g', 'error-page', '--project', 'ui'], covers: 'error-page' },
  { in: 'acme', argv: ['g', 'lib', 'kit'], covers: 'lib' },
  { in: 'acme', argv: ['g', 'app', 'admin'], covers: 'app' },
  // An app starts without a Service Worker (CLI-38): the one it gets later builds like one it started with.
  { in: 'acme', argv: ['g', 'sw', '--project', 'admin'], covers: 'sw' },
  { in: 'acme', argv: ['g', 'showcase', 'ui'], covers: 'showcase' },
  // Last of the workspace: every file of the guide into libs/brand, its folder of pieces (SDD-89).
  { in: 'acme', argv: ['g', 'guide'], covers: 'guide' },
  { in: '.', argv: ['new', 'solo'] },
  { in: 'solo', argv: ['g', 'component', 'card'] },
  { in: 'solo', argv: ['g', 'api', 'src/components/solo-card'] },
  { in: 'solo', argv: ['g', 'showcase'] },
];

/** The projects checked once everything is generated, and what is run in each. */
export const PROJECTS = ['acme', 'solo'];
export const CHECKS = [['test'], ['spec'], ['build']];

/**
 * Starts the project's own MCP server over stdio, as `.mcp.json` does (`pnpm exec fudic-mcp`), and
 * calls `fudic_status`: what an agent does first. Speaks the protocol by hand — newline-delimited
 * JSON-RPC — so the script needs nothing installed. Green when the answer is a status, not an error.
 */
function mcpStatus(cwd, env) {
  return new Promise((resolveStatus) => {
    const child = spawn('pnpm', ['exec', 'fudic-mcp'], { cwd, env, shell: process.platform === 'win32' });
    let output = '';
    let buffer = '';
    let settled = false;
    const done = (status) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Resolved once the server is gone: its folder is removed next. On Windows the child is
      // the shell, so the whole tree goes, or the server keeps the folder busy.
      child.once('exit', () => resolveStatus({ status, output }));
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
      else child.kill();
    };
    const timer = setTimeout(() => done(1), 120_000);
    const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => {
      // It never started: there is nothing to stop.
      output += error.message;
      settled = true;
      clearTimeout(timer);
      resolveStatus({ status: 1, output });
    });
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        output += `${line}\n`;
        const message = JSON.parse(line);
        if (message.id === 1) {
          send({ method: 'notifications/initialized' });
          send({ id: 2, method: 'tools/call', params: { name: 'fudic_status', arguments: {} } });
        } else if (message.id === 2) {
          const ok = message.result !== undefined && message.result.isError !== true && typeof message.result.structuredContent?.phase === 'string';
          done(ok ? 0 : 1);
        }
      }
    });
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'verify-generated', version: '0.0.0' } } });
  });
}

/** Run a command and keep its output; Windows needs a shell for `.cmd` shims. */
function exec(command, args, cwd, env) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', shell: process.platform === 'win32' && command !== process.execPath });
  return { status: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}` };
}

async function main() {
  const argv = process.argv.slice(2);
  const flags = new Set(argv);
  const fromNpm = flags.has('--npm');
  const packages = flags.has('--packages') ? resolve(argv[argv.indexOf('--packages') + 1] ?? '') : undefined;
  const { installCli, NPM, REGISTRY, startRegistry } = await import('./local-registry.mjs');
  const registry = fromNpm ? NPM : REGISTRY;
  const stop = fromNpm ? () => undefined : await startRegistry({ build: !flags.has('--no-build'), packages });
  const at = mkdtempSync(join(tmpdir(), 'fudic-verify-'));
  // Installs resolve `@fudic/*` from the registry the packages were just published to.
  // On CI pnpm would refuse an install that adds a dependency; on a person's machine it does not.
  const env = { ...process.env, pnpm_config_registry: registry, pnpm_config_frozen_lockfile: 'false' };
  let failed;
  try {
    // Away from the projects: `fudic new` looks upwards for a workspace.
    const fudic = fromNpm || packages !== undefined ? installCli(join(at, '.cli'), registry) : FUDIC;
    const run = [
      ...STEPS.map((step) => ({ label: `fudic ${step.argv.join(' ')}`, dir: join(at, step.in), command: process.execPath, args: [fudic, ...step.argv] })),
      ...PROJECTS.flatMap((project) => CHECKS.map((args) => ({ label: `${project}: pnpm ${args.join(' ')}`, dir: join(at, project), command: 'pnpm', args }))),
    ];
    for (const step of run) {
      console.log(`› ${step.label}`);
      const { status, output } = exec(step.command, step.args, step.dir, env);
      if (status !== 0) {
        failed = { ...step, status, output };
        break;
      }
    }
    // What an agent does first in a project `fudic new` made: its MCP server answers.
    for (const project of failed === undefined ? PROJECTS : []) {
      const step = { label: `${project}: fudic_status through pnpm exec fudic-mcp`, dir: join(at, project) };
      console.log(`› ${step.label}`);
      const { status, output } = await mcpStatus(step.dir, env);
      if (status !== 0) {
        failed = { ...step, status, output };
        break;
      }
    }
  } finally {
    stop();
    if (!flags.has('--keep')) rmSync(at, { recursive: true, force: true });
  }
  if (failed !== undefined) {
    console.error(`\n✗ ${failed.label} exited ${failed.status} in ${failed.dir}\n\n${failed.output}`);
    process.exit(1);
  }
  console.log(`\n✓ every generated project passes test, spec and build${flags.has('--keep') ? ` — kept in ${at}` : ''}`);
}

// Run as a script, not when the test of the CLI imports `STEPS`.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
