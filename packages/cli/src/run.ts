/**
 * The binary is a shell over the plan API (SDD-22 §3.2). This module owns exactly three
 * things: argv → command, command → plan, plan → (print | apply). Exit codes:
 *
 *   0  success
 *   1  usage error, a collision without --force, or a command of the plan that failed
 *   2  a compiler diagnostic on a file the CLI was asked to modify (--in), or a file
 *      `fudic fmt` was asked to format and could not read
 *
 * It never throws: an unexpected error becomes an exit code, because a Node stack trace in
 * the terminal is a failure of the CLI (SDD-22 §5).
 */

import { parseArgs } from './args.js';
import { commandHelp } from './help/commands.js';
import { GENERAL_HELP } from './help/general.js';
import { formatUsageError } from './help/usage.js';
import { VERSION } from './version.js';
import { apply } from './apply.js';
import { format, type FudCode } from '@fudic/diagnostics';
import { commandFailed } from './diagnostics.js';
import { absolute } from './paths.js';
import { createRequire } from 'node:module';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { HistoryIo } from '@fudic/history';
import { fileURLToPath } from 'node:url';
import { SCAFFOLD_BUILD_SCRIPT, type CheckCommand, type CheckKind, type CheckPlan } from './plans/check.js';
import { duration, nodeServeDeps, serveWorkspace, type ServeDeps } from './serve/workspace.js';
import { formatCommand, formatDiff, formatError, formatDiagnostic, formatPlan, planToJson } from './report.js';
import { nodeCommandRunner, nodeReadIo, nodeWriteIo, type CommandRunner, type ReadIo, type WriteIo } from './io.js';
import type { BaseOptions, Plan, TargetedOptions, TranslatePlan } from './types.js';
import { FUD1595 } from '@fudic/diagnostics';
import type { HistoryDeps } from './plans/history.js';
import type { ShowcaseKit } from './plans/showcase.js';
import type { CertMachine } from './cert/machine.js';
import type { DeployDeps, PublishOptions, PublishOutcome } from './deploy/command.js';
import { nodeDeployIo } from './deploy/groups.js';

/**
 * The errors that mean "a source file could not be read", which is exit code 2: `--in` that
 * does not parse, and a file `fudic fmt` could not parse. A code-keyed lookup (SDD-50).
 */
const BROKEN_SOURCE: ReadonlySet<FudCode> = new Set<FudCode>(['FUD0445', 'FUD0450']);

/** A parsed command that is a plan: not help, not an error, not a server, not a history read. */
export type PlannedCommand = Exclude<ReturnType<typeof parseArgs>, { kind: 'help' } | { kind: 'version' } | { kind: 'error' } | { kind: 'serve' } | { kind: 'history' } | { kind: 'guide-list' } | { kind: 'cert' } | { kind: 'deploy' }>;

/** Output seam: tests capture, the binary writes to the real streams. */
export interface Streams {
  out(text: string): void;
  err(text: string): void;
}

export interface RunDeps {
  readonly readIo: ReadIo;
  readonly writeIo: WriteIo;
  readonly runner: CommandRunner;
  readonly streams: Streams;
  /** What `fudic dev` and `fudic preview` start: processes, ports, a server. */
  readonly serve?: ServeDeps;
  /** Milliseconds, for the times `fudic test` and `fudic spec` say. `Date.now` when absent. */
  readonly clock?: () => number;
  /** Where the vitest a project installed is (its `dist/node.js`); the real lookup when absent. */
  readonly vitestOf?: (dir: string) => string | undefined;
  /** Where the vite of a project is, for `fudic build`; tests stub it. */
  readonly viteOf?: (dir: string) => string | undefined;
  /** The clock, git and the user of `approve`, `accept` and `history`; the real ones when absent. */
  readonly history?: HistoryDeps;
  /** The @fudic/workbench a project installed, for `g showcase`; the real lookup when absent. */
  readonly workbenchOf?: (dir: string) => Promise<ShowcaseKit>;
  /**
   * One line read from the person at the terminal after `question`, or `null` when there is no
   * terminal to ask in (CI, a pipe): what `fudic guide eject` with no names asks (SDD-89 §3.7).
   */
  readonly ask?: (question: string) => Promise<string | null>;
  /** The development certificate and the system's trust store (SDD-90); the real ones when absent. */
  readonly cert?: CertMachine;
  /** What the deploy connectors run on (SDD-92); the machine when absent. */
  readonly deploy?: DeployDeps;
}

function nodeStreams(): Streams {
  return {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  };
}

export function defaultDeps(): RunDeps {
  return { readIo: nodeReadIo(), writeIo: nodeWriteIo(), runner: nodeCommandRunner(), streams: nodeStreams(), serve: nodeServeDeps() };
}

export async function run(argv: readonly string[], deps: RunDeps = defaultDeps()): Promise<number> {
  try {
    return await execute(argv, deps);
  } catch (error) {
    deps.streams.err(`error ${(error as Error).message}\n`);
    return 1;
  }
}

async function execute(argv: readonly string[], deps: RunDeps): Promise<number> {
  const command = parseArgs(argv);
  if (command.kind === 'help') {
    deps.streams.out(command.topic === null ? GENERAL_HELP : commandHelp(command.topic));
    return 0;
  }
  if (command.kind === 'version') {
    deps.streams.out(`${VERSION}
`);
    return 0;
  }
  if (command.kind === 'error') {
    deps.streams.err(formatUsageError(command));
    return 1;
  }
  // Not a plan: it runs until it is stopped (BUG-50 §4.5).
  if (command.kind === 'serve') {
    // The machine first: what starts the apps is chosen before anything else is asked.
    const machine = deps.serve ?? nodeServeDeps();
    const { appsToServe } = await import('./serve/apps.js');
    const { apps, errors } = appsToServe(command.serve, command.opts, deps.readIo);
    if (errors.length > 0) {
      for (const error of errors) deps.streams.err(`${formatError(error)}\n`);
      return 1;
    }
    // `preview` of an app with `deploy`: its group as its platform serves it (SDD-92 §4.9).
    const { previewGroups } = await import('./deploy/command.js');
    const groups = command.serve === 'preview' ? await previewGroups(command.opts, deployDepsOf(deps)) : [];
    if (groups === null) return 1;
    if (command.opts.https !== true) return serveWorkspace(command.serve, apps, command.opts.port, machine, command.page, undefined, groups);
    // `--https` (SDD-90 §3.4): the certificate first, made if it is missing.
    const { certificateForHttps } = await import('./cert/command.js');
    const tls = certificateForHttps(deps.cert ?? (await import('./cert/machine.js')).nodeCertMachine(), deps.streams.err);
    if (tls === null) return 1;
    return serveWorkspace(command.serve, apps, command.opts.port, machine, command.page, tls, groups);
  }
  // Not a plan: the user's certificate, outside any project (SDD-90 §3.1).
  if (command.kind === 'cert') {
    const { runCert } = await import('./cert/command.js');
    const machine = deps.cert ?? (await import('./cert/machine.js')).nodeCertMachine();
    return runCert(command.action, { ...machine, cwd: command.opts.cwd, out: deps.streams.out, err: deps.streams.err });
  }
  // Not a plan: it builds, prepares and publishes (SDD-92 §4.9). `--dry-run` is its own.
  if (command.kind === 'deploy') {
    const options = { dryRun: command.flags.dryRun, ...(command.env === undefined ? {} : { env: command.env }) };
    return command.flags.json ? runDeployJson(command.opts, options, deps) : runDeploy(command.opts, options, deps);
  }
  // Not a plan either: it changes nothing, it says what the history says.
  if (command.kind === 'history') return showHistory(command.piece, command.opts, command.flags.json, deps);
  // Not a plan either: the guide the project receives, file by file (SDD-89 §4.5).
  if (command.kind === 'guide-list') return showGuide(command.opts, command.flags.json, deps);
  // `eject` with no names asks, in a terminal; without one it cannot (FUD1595).
  if (command.kind === 'guide-eject' && command.names.length === 0 && !command.opts.all) {
    const names = await chooseGuidePieces(command.opts, deps);
    if (names === null) return 1;
    if (names.length === 0) return 0;
    return execute([...argv, ...names], deps);
  }
  const plan = unchangedOut(await planOf(command, deps));
  const { flags } = command;
  const human = flags.json ? deps.streams.err : deps.streams.out;

  for (const entry of plan.diagnostics) {
    human(`${formatDiagnostic(entry, sourceOf(command.opts.cwd, entry.file, deps.readIo))}\n`);
  }

  if (plan.errors.length > 0) {
    for (const error of plan.errors) human(`${formatError(error)}\n`);
    if (flags.json) deps.streams.out(`${planToJson(plan)}\n`);
    return plan.errors.some((error) => BROKEN_SOURCE.has(error.code)) ? 2 : 1;
  }

  if (flags.json) deps.streams.out(`${planToJson(plan)}\n`);

  // `--check` is the plan read for its size instead of applied: exactly what `--dry-run`
  // computes, with an exit code CI can branch on (SDD-26 §3).
  if (command.kind === 'fmt' && command.opts.check) {
    for (const change of plan.changes) human(`  would format  ${change.path}\n`);
    return plan.changes.length > 0 ? 1 : 0;
  }

  if (flags.dryRun) {
    human(`${['dry run — nothing written', ...formatPlan(plan)].join('\n')}\n`);
    for (const change of plan.changes) {
      if (change.kind === 'modify') human(`${formatDiff(change).join('\n')}\n`);
    }
    return closing(plan, human);
  }

  // `fudic test` / `fudic spec` are not applied like a plan: every project runs even when one
  // fails, and the end says how they went (BUG-51). Errors, `--json` and `--dry-run` are the
  // plan's, above.
  if (command.kind === 'check') {
    const code = await runChecks(command.check, plan as CheckPlan, command.opts.cwd, deps);
    if (code !== 0 || command.check !== 'build') return code;
    // Built: each group with `deploy` of what was built, prepared and checked (SDD-92 §4.9).
    const { prepareAfterBuild } = await import('./deploy/command.js');
    return (await prepareAfterBuild(command.opts, deployDepsOf(deps))).code;
  }

  const applied = await apply(plan, command.opts, deps.writeIo, deps.runner);
  // A plan with errors is never applied: nothing was removed either.
  const removed = plan.errors.length > 0 ? [] : (plan.deletions ?? []).map((path) => `  delete  ${path}`);
  // A plan's own report only once everything it says happened did happen: a failed command
  // falls back to the file list, which is still true.
  if (!flags.json && plan.report !== undefined && applied.failed === undefined) {
    if (plan.report.length > 0) human(`${plan.report.join('\n')}\n`);
  }
  else if (!flags.json) {
    // What ran too, as `--dry-run` lists it: an install is not silent (CLI-24). A failed one is
    // said below, as an error.
    const ran = (applied.failed === undefined ? plan.commands : []).map(formatCommand);
    human(`${[...applied.changes.map((change) => (change.kind === 'create' ? `  create  ${change.path}` : `  modify  ${change.path}`)), ...removed, ...ran].join('\n')}\n`);
  }

  // Reported AFTER the changes, because those really did happen: the files are written
  // before the first command runs, and a failure here does not unwrite them. Exit 1, the
  // code of "the CLI could not do what was asked" — not 2, which means a source file the
  // CLI was pointed at could not be read.
  if (applied.failed !== undefined) {
    human(`${formatError(commandFailed(applied.failed))}\n`);
    return 1;
  }
  return closing(plan, human);
}

/**
 * The plan without the files it would leave as they are: a `--force` over a file that already
 * says the same is not a change, and `--dry-run` would show it as an empty diff (CLI-17).
 */
function unchangedOut(plan: Plan): Plan {
  const changes = plan.changes.filter((change) => change.kind !== 'modify' || change.before !== change.contents);
  return changes.length === plan.changes.length ? plan : { ...plan, changes };
}

/** The runner that puts every project in one vitest: `runner/`, beside `src/` and `dist/`. */
const VITEST_PROJECTS = new URL('../runner/vitest-projects.mjs', import.meta.url);

/** The runner of one `vite build` through Vite's API, which says an error without its stack (CLI-11). */
const VITE_BUILD = new URL('../runner/vite-build.mjs', import.meta.url);

/** The `dist/node/index.js` of the vite the project at `dir` installed, or `undefined` without one. */
function viteOf(dir: string): string | undefined {
  try {
    return join(dirname(createRequire(join(dir, 'package.json')).resolve('vite/package.json')), 'dist', 'node', 'index.js');
  } catch {
    return undefined;
  }
}

/** The `dist/node.js` of the vitest the project at `dir` installed, or `undefined` without one. */
function vitestOf(dir: string): string | undefined {
  try {
    return join(dirname(createRequire(join(dir, 'package.json')).resolve('vitest/package.json')), 'dist', 'node.js');
  } catch {
    return undefined;
  }
}

/** The history of the project at a directory, through the CLI's reads, as `fudic history` reads it. */
async function historyOfDir(deps: RunDeps): Promise<(dir: string) => HistoryIo> {
  const { historyIo, nodeHistoryDeps } = await import('./plans/history.js');
  const world = deps.history ?? nodeHistoryDeps();
  return (dir) => historyIo(dir, deps.readIo, world);
}

/**
 * One project's command. A build on the scaffold's `vite build` goes through Vite's API, which
 * says what failed without the stack Vite's command line adds (CLI-11); any other script, or a
 * project with no vite of its own, runs as it is written.
 */
function runOne(kind: CheckKind, command: CheckCommand, dir: string, deps: RunDeps): number | null {
  const vite = kind === 'build' && command.script === SCAFFOLD_BUILD_SCRIPT ? (deps.viteOf ?? viteOf)(dir) : undefined;
  if (vite === undefined) return deps.runner.run(command.command, command.args, dir);
  return deps.runner.run(process.execPath, [fileURLToPath(VITE_BUILD), vite, dir], dir);
}

/**
 * `fudic test` / `fudic spec` / `fudic build`: each project under a heading of its own, one after another, and a
 * last line with how many passed and which failed. Exit 1 when one did — or when none has the
 * script, which is a command that checked nothing.
 */
async function runChecks(kind: CheckKind, plan: CheckPlan, cwd: string, deps: RunDeps): Promise<number> {
  const what = kind === 'test' ? 'unit tests' : kind === 'spec' ? 'specs' : 'build';
  if (plan.library !== undefined) {
    deps.streams.out(`fudic build: ${plan.library} is a library — the apps that use it compile its .fud; nothing to build\n`);
    return 0;
  }
  if (plan.commands.length === 0) {
    deps.streams.err(`fudic ${kind}: no project here has a "${kind}" script — nothing to run\n`);
    return 1;
  }
  const clock = deps.clock ?? Date.now;
  const started = clock();
  const labels = plan.commands.map((command) => command.label);
  const projects = plan.commands.length === 1 ? '1 project' : `${plan.commands.length} projects`;
  // Every project still on the scaffold's `vitest run`: one vitest for all of them, which starts
  // once and shares its workers, instead of one pnpm and one vitest per project.
  const vitest = plan.shared ? (deps.vitestOf ?? vitestOf)(absolute(cwd, plan.commands[0]!.dir)) : undefined;
  const runs = await import('./runs.js');
  const historyOf = await historyOfDir(deps);
  if (vitest !== undefined) {
    deps.streams.out(`\n▸ ${labels.join(', ')}  ${what} · one vitest\n`);
    const dirs = plan.commands.map((c) => absolute(cwd, c.dir));
    // The runner writes how each test file did, and the history of each piece keeps it (30).
    const befores = await runs.beforeRuns('test', dirs, deps.readIo, historyOf);
    const outcomes = join(tmpdir(), `fudic-test-${process.pid}-${started}.json`);
    const status = deps.runner.run(process.execPath, [fileURLToPath(VITEST_PROJECTS), '--outcomes', outcomes, vitest, cwd, ...dirs], cwd);
    await runs.recordTests(befores, outcomes, deps.readIo);
    rmSync(outcomes, { force: true });
    deps.streams.out(`\nfudic ${kind} · ${projects} · ${status === 0 ? 'passed' : 'FAILED'} · ${duration(clock() - started)}\n`);
    return status === 0 ? 0 : 1;
  }
  const failed: string[] = [];
  for (const command of plan.commands) {
    deps.streams.out(`\n▸ ${command.label}  ${what} · ${command.dir}\n`);
    const at = clock();
    const dir = absolute(cwd, command.dir);
    // The workbench leaves its report in the project, and the history of each piece keeps it (30).
    const before = kind === 'spec' ? (await runs.beforeRuns('spec', [dir], deps.readIo, historyOf))[0] : undefined;
    const status = runOne(kind, command, dir, deps);
    if (before !== undefined) await runs.recordSpecs(before, deps.readIo);
    if (status !== 0) failed.push(command.label);
    deps.streams.out(`  ${command.label}  ${status === 0 ? 'passed' : 'FAILED'} in ${duration(clock() - at)}\n`);
  }
  const passed = plan.commands.length - failed.length;
  const tail = failed.length === 0 ? '' : ` · ${failed.length} failed: ${failed.join(', ')}`;
  deps.streams.out(`\nfudic ${kind} · ${projects} · ${passed} passed${tail} · ${duration(clock() - started)}\n`);
  return failed.length === 0 ? 0 : 1;
}

/** What the build and the deploy run connectors with: the test's, or the machine's. */
function deployDepsOf(deps: RunDeps): DeployDeps {
  return (
    deps.deploy ?? {
      readIo: deps.readIo,
      io: (root) => nodeDeployIo(absolute(root, '.'), deps.streams.out),
      out: deps.streams.out,
      err: deps.streams.err,
    }
  );
}

/**
 * `fudic deploy`: every app of the groups asked for built, as `fudic build` builds it; each group
 * prepared; then published, or with `--dry-run` only said (SDD-92 §3.6).
 */
async function runDeploy(opts: TargetedOptions, options: PublishOptions, deps: RunDeps): Promise<number> {
  return (await deployGroups(opts, options, deps)).code;
}

/**
 * `fudic deploy --json`: the same, with everything it says on stderr — the builds' own output
 * included — and on stdout only `{ "groups": [...] }`, which is empty when it stopped before
 * publishing (SDD-94 §3.3).
 */
async function runDeployJson(opts: TargetedOptions, options: PublishOptions, deps: RunDeps): Promise<number> {
  const quiet: RunDeps = {
    ...deps,
    streams: { ...deps.streams, out: deps.streams.err },
    runner: { run: (command, args, dir, silent) => deps.runner.run(command, args, dir, silent, true) },
    ...(deps.deploy === undefined ? {} : { deploy: { ...deps.deploy, out: deps.deploy.err } }),
  };
  const outcome = await deployGroups(opts, options, quiet);
  deps.streams.out(`${JSON.stringify({ groups: outcome.groups }, null, 2)}\n`);
  return outcome.code;
}

/** Builds, prepares and publishes, as `fudic deploy` does; what each group gave. */
async function deployGroups(opts: TargetedOptions, options: PublishOptions, deps: RunDeps): Promise<PublishOutcome> {
  const stopped = (code: number): PublishOutcome => ({ code, groups: [] });
  const { appsToBuild, nothingToDeploy, prepareScope, publish } = await import('./deploy/command.js');
  const { deployScope } = await import('./deploy/groups.js');
  const { planCheck } = await import('./plans/check.js');
  const scope = deployScope(opts, deps.readIo);
  if (scope.errors.length > 0) {
    for (const error of scope.errors) deps.streams.err(`${formatError(error)}\n`);
    return stopped(1);
  }
  const none = nothingToDeploy(scope);
  if (none !== undefined) {
    deps.streams.err(`${format(none)}\n`);
    return stopped(1);
  }
  const plans = await Promise.all(appsToBuild(scope).map((project) => planCheck('build', { ...opts, project }, deps.readIo)));
  const commands = plans.flatMap((plan) => plan.commands);
  const built = await runChecks('build', { ...plans[0]!, commands, shared: false }, opts.cwd, deps);
  if (built !== 0) return stopped(built);
  const ready = await prepareScope(scope, opts.cwd, deployDepsOf(deps));
  if (ready.code !== 0) return stopped(ready.code);
  return publish(ready.groups, options, opts.cwd, deployDepsOf(deps));
}

/**
 * What `fudic translate` adds to the output of a plan (SDD-58 §3.5): a line per locale, and an
 * exit code that is not 0 only when a message is wrong — an untranslated one is a warning, and
 * the catalogs were written all the same. Every other command ends in 0 here.
 */
function closing(plan: Plan, human: (text: string) => void): number {
  if (!('summary' in plan)) return 0;
  for (const s of (plan as TranslatePlan).summary) {
    human(`  ${s.locale}  ${s.total} messages · ${s.added} new · ${s.review} to review · ${s.missing} untranslated\n`);
  }
  return plan.diagnostics.some((entry) => entry.diagnostic.severity === 'error') ? 1 : 0;
}

/**
 * `fudic history <piece>`: the state in one line, after a warning per line of the history that
 * did not read; with `--json`, the whole `UnitState` and the warnings on stderr.
 */
async function showHistory(piece: string, opts: BaseOptions, json: boolean, deps: RunDeps): Promise<number> {
  const { pieceState, describeState } = await import('./plans/history.js');
  const human = json ? deps.streams.err : deps.streams.out;
  const found = await pieceState(piece, opts, deps.readIo, deps.history);
  if (!found.found) {
    for (const error of found.errors) human(`${formatError(error)}\n`);
    return 1;
  }
  const { state } = found;
  // A warning is about a line of the `.fudlog`: it was read, so it is there to quote.
  for (const warning of state.diagnostics) human(`${format(warning, { source: deps.readIo.read(found.log) })}\n`);
  if (json) deps.streams.out(`${JSON.stringify(state, null, 2)}\n`);
  else human(`${describeState(found.name, state)}\n`);
  return 0;
}

/** `fudic guide list`: a line per file of the guide, or the same list as JSON. */
async function showGuide(opts: TargetedOptions, json: boolean, deps: RunDeps): Promise<number> {
  const { listGuide, formatGuideList } = await import('./plans/guide-pieces.js');
  const { entries, errors } = listGuide(opts, deps.readIo);
  if (errors.length > 0) {
    for (const error of errors) deps.streams.err(`${formatError(error)}\n`);
    return 1;
  }
  if (json) deps.streams.out(`${JSON.stringify(entries.map(({ name, paints, from }) => ({ name, paints, from })), null, 2)}\n`);
  else deps.streams.out(formatGuideList(entries));
  return 0;
}

/**
 * The pieces the person picks from `fudic guide list`, by number or by name; `[]` when they pick
 * none, `null` when it could not ask — no terminal (`FUD1595`) or no project to list.
 */
async function chooseGuidePieces(opts: TargetedOptions, deps: RunDeps): Promise<readonly string[] | null> {
  const { listGuide, formatGuideList } = await import('./plans/guide-pieces.js');
  const ask = deps.ask ?? nodeAsk;
  const { entries, errors } = listGuide(opts, deps.readIo, true);
  if (errors.length > 0) {
    for (const error of errors) deps.streams.err(`${formatError(error)}\n`);
    return null;
  }
  // One line per entry, the header first: each numbered, and the extracted ones marked.
  const lines = formatGuideList(entries).trimEnd().split('\n');
  const numbered = lines.map((line, i) =>
    i === 0 ? `     ${line}` : `${String(i).padStart(3)}  ${line}${entries[i - 1]?.own === true ? '   (extracted)' : ''}`,
  );
  const answer = await ask(`${numbered.join('\n')}\n\nPieces to extract (numbers or names, separated by spaces; empty to cancel): `);
  if (answer === null) {
    deps.streams.err(`${formatError(FUD1595())}\n`);
    return null;
  }
  return answer
    .split(/[\s,]+/u)
    .filter((word) => word !== '')
    .map((word) => (/^\d+$/u.test(word) ? (entries[Number(word) - 1]?.name ?? word) : word));
}

/** A line from the terminal, or `null` when stdin or stdout is not one. */
async function nodeAsk(question: string): Promise<string | null> {
  if (process.stdin.isTTY !== true || process.stdout.isTTY !== true) return null;
  const { createInterface } = await import('node:readline/promises');
  const line = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await line.question(question);
  } finally {
    line.close();
  }
}

/** The text a diagnostic's span refers to, when it can still be read. */
function sourceOf(cwd: string, file: string, io: ReadIo): string | undefined {
  const path = absolute(cwd, file);
  return io.exists(path) ? io.read(path) : undefined;
}

/** A component or a page with `--purpose`: its history starts with it (CLI-21). */
async function started(planned: Promise<Plan>, command: { readonly opts: BaseOptions; readonly purpose?: string }, deps: RunDeps): Promise<Plan> {
  const plan = await planned;
  if (command.purpose === undefined) return plan;
  return (await import('./plans/history.js')).withPurpose(plan, command.purpose, command.opts, deps.readIo, deps.history);
}

/**
 * The plan of a command. Each plan is imported when its command runs and not before (BUG-51):
 * between them they load the compiler, the formatter and the typecheck, and `fudic --help` or
 * `fudic test` has no use for any of it.
 *
 * Exported for a tool that runs the CLI in process — the MCP —: what it plans is what the
 * command line plans, from the same parsed command.
 */
export async function planOf(
  command: PlannedCommand,
  deps: RunDeps,
): Promise<Plan> {
  const io = deps.readIo;
  switch (command.kind) {
    case 'approve':
      return (await import('./plans/history.js')).planApprove(command.piece, command.opts, io, deps.history);
    case 'accept':
      return (await import('./plans/history.js')).planAccept(command.piece, command.text, command.opts, io, deps.history);
    case 'new':
      return (await import('./plans/new.js')).planNew(command.name, command.opts, io);
    case 'workspace':
      return (await import('./plans/workspace.js')).planWorkspace(command.name, command.opts, io);
    case 'app':
      return (await import('./plans/app.js')).planApp(command.name, command.opts, io);
    case 'lib':
      return (await import('./plans/lib.js')).planLib(command.name, command.opts, io);
    case 'component':
      return started((await import('./plans/component.js')).planComponent(command.tag, command.opts, io), command, deps);
    case 'page':
      return started((await import('./plans/page.js')).planPage(command.route, command.opts, io), command, deps);
    case 'layout':
      return (await import('./plans/layout.js')).planLayout(command.name, command.opts, io);
    case 'snippet':
      return (await import('./plans/snippet.js')).planSnippet(command.name, command.opts, io);
    case 'spec':
      // `/usuarios`: a page, by its route; anything else names a component.
      return command.name.startsWith('/')
        ? (await import('./plans/page-spec.js')).planPageSpec(command.name, command.opts, io)
        : (await import('./plans/spec.js')).planSpec(command.name, command.opts, io);
    case 'flow':
      return (await import('./plans/flow.js')).planFlow(command.name, command.opts, io);
    case 'term':
      return (await import('./plans/term.js')).planTerm(command.name, command.opts, io);
    case 'api':
      return (await import('./plans/api.js')).planApi(command.piece, command.opts, io);
    case 'showcase': {
      const { planShowcase, workbenchOf } = await import('./plans/showcase.js');
      return planShowcase(command.opts, io, deps.workbenchOf ?? workbenchOf);
    }
    case 'fmt':
      return (await import('./plans/fmt.js')).planFmt(command.paths, command.opts, io);
    case 'check':
      return (await import('./plans/check.js')).planCheck(command.check, command.opts, io);
    case 'add':
      return (await import('./plans/add.js')).planAdd(command.module, command.opts, io);
    case 'service':
      return (await import('./plans/piece.js')).planService(command.name, command.opts, io);
    case 'form':
      return (await import('./plans/piece.js')).planForm(command.name, command.opts, io);
    case 'pipe':
      return (await import('./plans/pipe.js')).planPipe(command.name, command.opts, io);
    case 'middleware':
      return (await import('./plans/middleware.js')).planMiddleware(command.name, command.opts, io);
    case 'rule':
      return (await import('./plans/rule.js')).planRule(command.name, command.opts, io);
    case 'style':
      return (await import('./plans/style.js')).planStyle(command.name, command.opts, io);
    case 'error-page':
      return (await import('./plans/error-page.js')).planErrorPage(command.opts, io);
    case 'sw':
      return (await import('./plans/sw.js')).planSw(command.opts, io);
    case 'guide-eject':
      return (await import('./plans/guide-pieces.js')).planGuideEject(command.names, command.opts, io);
    case 'translate':
      return (await import('./plans/translate.js')).planTranslate(command.opts, io);
  }
}
