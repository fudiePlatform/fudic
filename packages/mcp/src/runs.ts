/**
 * `fudic_test` and `fudic_spec_run`: the project's tests and criteria, run in this process by the
 * runners it installed, and written into the history of each piece — what its phases are read
 * from. Only what does not pass is detailed. One run at a time: a second call waits.
 */

import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { within } from './locate.js';
import { FUD1207, FUD1404, FUD1405, FUD1413, type FilePosition, type FudDiagnostic, type WireDiagnostic } from '@fudic/diagnostics';
import { nodeIo, recordSpecRun, recordTestRun, snapshot, unitState, type HistoryIo, type Snapshot } from '@fudic/history';
import { toPosix } from '@fudic/typecheck';
import { FLOWS_DIR, SPEC_EXTENSION } from '@fudic/spec';
import type { Checks } from './checks.js';
import { located } from './check.js';
import { loadRunners, type Runners } from './fudic.js';
import { isOpen, PHASES, phasesOf, type Unit } from './phases.js';
import { stepOf } from './status.js';
import { isFudicProject, projectOf, type Project } from './project.js';
import type { Answer } from './respond.js';

function posix(path: string): string {
  return path.replace(/\\/gu, '/');
}

/** `file:line:column`, as every answer writes a place. */
function at(position: FilePosition): string {
  return `${posix(position.file)}:${position.line}:${position.column}`;
}

/** Whether a file is the project's own: inside it, and not in what was installed into it. */
function ours(root: string, file: string): boolean {
  const path = resolve(root, file);
  return within(root, path) && !posix(relative(root, path)).split('/').includes('node_modules');
}

/** A diagnostic of a run in the shape of §3.4. */
function wire(d: WireDiagnostic): Readonly<Record<string, unknown>> {
  const place = d.file === null ? undefined : d.line === null ? posix(d.file) : `${posix(d.file)}:${d.line}:${d.column ?? 1}`;
  return { code: d.code, severity: d.severity, message: d.message, ...(place !== undefined ? { at: place } : {}) };
}

/** One run after another: the browser and vitest are not shared between two. */
export class RunQueue {
  #last: Promise<unknown> = Promise.resolve();

  run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.#last.then(job, job);
    this.#last = next.catch(() => undefined);
    return next;
  }
}

export interface RunsDeps {
  readonly runners: (root: string) => Promise<Runners>;
}

const nodeRunsDeps: RunsDeps = { runners: (root) => loadRunners(root) };

/** The pieces a narrowed run was asked about: the next step is about what just ran, and only that. */
function ranFirst(units: readonly Unit[], root: string, ran: readonly string[]): readonly Unit[] {
  if (ran.length === 0) return units;
  // In one form, `toPosix`: the project service names a file with its drive in lower case.
  return units.filter((unit) => {
    const piece = toPosix(resolve(root, unit.piece));
    const stem = piece.slice(0, -'.fud'.length);
    return ran.map((path) => toPosix(resolve(path))).some((path) => piece.startsWith(`${path}/`) || path.startsWith(stem));
  });
}

/** A project to run tests in, and the files or folders of it that were asked; none = all of it. */
export interface Target {
  readonly folder: string;
  readonly paths?: readonly string[];
}

/** The projects a run touches: all of them, or those that hold or are held by what was asked. */
export function targetsOf(folders: readonly string[], under: readonly string[]): readonly Target[] {
  if (under.length === 0) return folders.map((folder) => ({ folder }));
  return folders.flatMap((folder): Target[] => {
    if (under.some((path) => within(path, folder))) return [{ folder }];
    const paths = under.filter((path) => within(folder, path));
    return paths.length === 0 ? [] : [{ folder, paths }];
  });
}

type TestReport = Awaited<ReturnType<NonNullable<Runners['runTests']>>>;

/** The reports of each project as one: counted together, listed in the order of the projects. */
export function mergedTests(reports: readonly TestReport[]): TestReport {
  const sum = (key: keyof TestReport['summary']): number => reports.reduce((n, r) => n + r.summary[key], 0);
  return {
    summary: { pass: sum('pass'), fail: sum('fail'), broken: sum('broken'), skipped: sum('skipped') },
    tests: reports.flatMap((r) => r.tests),
    files: reports.flatMap((r) => r.files),
    ms: reports.reduce((n, r) => n + r.ms, 0),
  };
}

/** The step after a run, by the phase the pieces are in now; null when every one is done. */
function nextAfterRun(units: readonly Unit[], red: string): string | null {
  // The piece being built first; then whichever is open, as `fudic_status` would say.
  const unit = units.find((u) => u.phase === 'red' || u.phase === 'view') ?? units.find(isOpen);
  if (unit === undefined) return null;
  if (unit.phase === 'criteria') {
    return `The criteria of ${unit.piece} are not approved yet: show them to the user and wait for their yes before anything is built on them.`;
  }
  return unit.phase === 'red' ? red.replace('{piece}', unit.piece) : stepOf(unit);
}

/** What to do after a test run. */
function nextAfterTests(units: readonly Unit[], broken: number): string | null {
  if (broken > 0) return 'Every test must fail for the right reason: a broken test is not red. Fix what broke it — the diagnostics say what — and run fudic_test again.';
  return nextAfterRun(units, 'Every test of {piece} must fail for the right reason: an assertion that says no, not one that breaks. Then run fudic_spec_run.');
}

/** Past `red`: where a piece's tests are written, and the view is written to pass them. */
const PAST_RED = PHASES.indexOf('red');

/**
 * The `.test.ts` of each piece past `red` that differs from its last run: a test changed when
 * only the view should. A run without the hash of its test file (an older history) says nothing.
 */
async function changedTests(units: readonly Unit[], before: Snapshot, root: string, io: HistoryIo): Promise<readonly string[]> {
  const changed: string[] = [];
  for (const unit of units.filter((u) => PHASES.indexOf(u.phase) > PAST_RED)) {
    const runs = (await unitState(join(root, unit.piece), io)).lines.flatMap((line) => (line.event.kind === 'tests' ? [line.event] : []));
    const was = runs.at(-1)?.tests;
    // A test file gone is a change too: `now` is undefined.
    if (was !== undefined && was !== before.tests?.get(unit.piece)) changed.push(`${unit.piece.slice(0, -'.fud'.length)}.test.ts`);
  }
  return changed;
}

export interface TestInput {
  readonly paths?: readonly string[];
  readonly names?: readonly string[];
  readonly failing: boolean;
}

export async function runTestsTool(project: Project, checks: Checks, queue: RunQueue, input: TestInput, deps: RunsDeps = nodeRunsDeps): Promise<Answer> {
  const { root } = project;
  if (!isFudicProject(root)) return { body: {}, diagnostics: [FUD1404({ folder: root })], failed: true };
  const asked = located(root, input.paths);
  if ('error' in asked) return { body: {}, diagnostics: [asked.error], failed: true };
  // Each project runs its own tests with its own vitest, as `pnpm test` does in a workspace.
  const runs: { readonly target: Target; readonly runTests: NonNullable<Runners['runTests']> }[] = [];
  for (const target of targetsOf(await checks.folders(), asked.under)) {
    const { runTests } = await deps.runners(target.folder);
    if (runTests === undefined) {
      return { body: {}, diagnostics: [FUD1207({ reason: '@fudic/testing is not installed in the project: pnpm add -D @fudic/testing' })], failed: true };
    }
    runs.push({ target, runTests });
  }
  return queue.run(async () => {
    const io = nodeIo(root);
    const service = await checks.service();
    const reports: TestReport[] = [];
    const changed: string[] = [];
    const past = await phasesOf(root, checks);
    for (const { target, runTests } of runs) {
      const before = await snapshot(service.pieces().map((p) => p.file), io);
      changed.push(...(await changedTests(past, before, root, io)));
      const one = await runTests({
        root: target.folder,
        ...(target.paths !== undefined ? { paths: target.paths } : {}),
        ...(input.names !== undefined ? { names: input.names } : {}),
        failing: input.failing,
      });
      await recordTestRun(one, before, io);
      reports.push(one);
    }
    const report = mergedTests(reports);
    const tests = report.tests.map((t) =>
      t.verdict === 'fail'
        ? { verdict: 'fail', file: posix(t.file), name: t.name, at: at(t.at), quote: t.quote, message: t.message, ...(t.expected !== undefined ? { expected: t.expected } : {}), ...(t.actual !== undefined ? { got: t.actual } : {}) }
        : { verdict: 'broken', file: posix(t.file), name: t.name, ...(t.at !== undefined ? { at: at(t.at), quote: t.quote } : {}), diagnostics: t.diagnostics.map(wire) },
    );
    const after = nextAfterTests(ranFirst(await phasesOf(root, checks), root, asked.under), report.summary.broken);
    const unique = [...new Set(changed)];
    const warned = `${unique.join(', ')} changed after the tests were red. Show the user what changed in them and why, and keep the change only with their yes.`;
    const steps = [unique.length > 0 ? warned : null, after].filter((step) => step !== null);
    return {
      body: { summary: report.summary, tests, ms: report.ms },
      ...(unique.length > 0 ? { diagnostics: unique.map((file) => FUD1413({ file })) } : {}),
      next: steps.length === 0 ? null : steps.join(' Then: '),
    };
  });
}

/** Why a criterion that did not pass has no shot: the bench photographs only what has a size. */
const NO_SHOT =
  'the component had no size on the page when the criterion ended, so there was nothing to photograph: ' +
  'an empty host, or content that went to no slot';

export interface SpecInput {
  /** A tag, a route, a flow, or a path; none = every piece. */
  readonly spec?: string;
  readonly criteria?: readonly string[];
  readonly failing: boolean;
  /** Record (SDD-82 §3.9): pages and flows against the real server, what it answered written into their fixtures. */
  readonly record?: boolean;
}

/**
 * The `.fudspec` a tag, a route, a flow or a path names; undefined when it names none. A route is
 * written by its URL pattern or as its header writes it (`/blog/:slug`, `/blog/[slug]`); a flow by
 * its name, in the `src/flows` of a project.
 */
async function specOf(project: Project, checks: Checks, spec: string): Promise<string | undefined> {
  const name = spec.replace(/\[([^\]/]+)\]/gu, ':$1');
  const piece = (await checks.service()).pieces().find((p) => p.name === spec || (p.kind === 'route' && p.name === name));
  if (piece !== undefined) return `${piece.file.slice(0, -'.fud'.length)}.fudspec`;
  const flow = (await checks.folders()).map((folder) => join(folder, FLOWS_DIR, `${spec}${SPEC_EXTENSION}`)).find((file) => existsSync(file));
  if (flow !== undefined) return flow;
  const asked = located(project.root, [spec]);
  if ('error' in asked) return undefined;
  const path = asked.under[0]!;
  return existsSync(path) ? path : undefined;
}

export async function runSpecsTool(project: Project, checks: Checks, queue: RunQueue, input: SpecInput, deps: RunsDeps = nodeRunsDeps): Promise<Answer> {
  const { root } = project;
  if (!isFudicProject(root)) return { body: {}, diagnostics: [FUD1404({ folder: root })], failed: true };
  let paths: string[] = [];
  if (input.spec !== undefined) {
    const found = await specOf(project, checks, input.spec);
    if (found === undefined) return { body: { spec: input.spec }, diagnostics: [FUD1405({ name: input.spec })], failed: true };
    paths = [found];
  }
  // One bench for every project: it groups the `.fudspec` files by project itself. A workspace's
  // root installs none, so it is the one of the project that holds the spec, or of the first.
  const folders = await checks.folders();
  const { runSpecs } = await deps.runners(paths.length === 0 ? folders[0]! : projectOf(folders, root, paths[0]!));
  if (runSpecs === undefined) {
    return { body: {}, diagnostics: [FUD1207({ reason: '@fudic/workbench is not installed in the project: pnpm add -D @fudic/workbench' })], failed: true };
  }
  return queue.run(async () => {
    const io = nodeIo(root);
    const service = await checks.service();
    const before = await snapshot(service.pieces().map((p) => p.file), io);
    // What is not about a criterion: a path that is no component, a component with no `.fudspec`.
    const problems: FudDiagnostic[] = [];
    const summary = await runSpecs(paths, {
      root,
      failing: input.failing,
      ...(input.criteria !== undefined ? { criteria: input.criteria } : {}),
      ...(input.record === true ? { record: true } : {}),
      onDiagnostic: (d) => problems.push(d),
    });
    // Nothing ran: no browser, no `.fudspec` where it was asked. The codes of SDD-64 say which.
    if ('diagnostic' in summary) return { body: {}, diagnostics: [summary.diagnostic], failed: true };
    // A recording runs the criteria against the real server without their fixtures: not the run a
    // piece's history keeps. Nor a part of its criteria: `spec: fail 0/1` for a piece of nine says
    // nothing true of it (finding 47). Its state is its last whole run.
    const partial = input.criteria !== undefined || input.failing;
    if (summary.recording !== undefined) problems.push(...summary.recording.diagnostics);
    else if (!partial) await recordSpecRun(summary, before, io);
    // Every call of a page or a flow, by criterion, answered by the fixture or not (SDD-82 §4.4).
    const calls = summary.reports.flatMap((r) =>
      r.calls === undefined || r.calls.length === 0
        ? []
        : [{ spec: posix(r.spec), id: r.id, calls: r.calls.map((c) => ({ fn: `${c.id}.${c.name}`, args: c.args, faked: c.faked, status: c.status })) }],
    );
    const recording =
      summary.recording === undefined
        ? undefined
        : {
            recorded: summary.recording.recorded.map((r) => ({ spec: posix(relative(root, r.spec)), id: r.id, data: r.data, calls: r.calls })),
            skipped: summary.recording.skipped.map((s) => ({ spec: posix(relative(root, s.spec)), id: s.id, reason: s.reason })),
          };
    const criteria = summary.reports
      .filter((r) => r.verdict !== 'pass')
      .map((r) => ({
        spec: posix(r.spec),
        id: r.id,
        verdict: r.verdict,
        at: at(r.at),
        ...(r.failed !== undefined ? { step: r.failed.step, stepAt: at(r.failed.at), expected: r.failed.expected, got: r.failed.actual } : {}),
        ...(r.broken !== undefined
          ? { ...(r.broken.step !== undefined ? { step: r.broken.step } : {}), diagnostics: r.broken.diagnostics.map(wire) }
          : {}),
        // A step that located the host itself points at the page the bench mounted it in, under
        // node_modules or outside the project: nothing the chat can open or change.
        ...(r.source !== undefined && ours(root, r.source.at.file) ? { source: at(r.source.at), quote: r.source.quote } : {}),
        // No shot is said, not left out: the component took no room on the page (finding 120).
        ...(r.shots?.after !== undefined ? { shot: posix(r.shots.after) } : r.shots?.before !== undefined ? { shot: posix(r.shots.before) } : { shot: null, noShot: NO_SHOT }),
        ...(r.pageErrors.length > 0 ? { pageErrors: r.pageErrors } : {}),
      }));
    const units = ranFirst(await phasesOf(root, checks), root, paths);
    return {
      body: {
        summary: { pass: summary.pass, fail: summary.fail, error: summary.error },
        browser: summary.browser,
        criteria,
        ...(calls.length > 0 ? { calls } : {}),
        ...(recording !== undefined ? { recording } : {}),
        ms: summary.ms,
      },
      diagnostics: problems,
      next:
        recording !== undefined
          ? recording.skipped.length > 0
            ? 'Only a criterion that passes against the real server is recorded: fix what did not pass, then record again.'
            : 'Recorded: each criterion now names its data and answers, and runs with them without the server.'
          : summary.error > 0
          ? 'A criterion that errors did not say pass or fail: fix what its diagnostics say, then run fudic_spec_run again.'
          : partial && summary.fail === 0
            ? 'These criteria pass. A part of them is not the state of the piece: run fudic_spec_run again without "criteria" and "failing" to record it.'
          : nextAfterRun(units, 'Every criterion of {piece} must fail for the right reason. Then write its view.'),
    };
  });
}
