/**
 * The typecheck of `vite dev` (SDD-35 §4.5): a project checker kept alive for the life of the
 * server, so what the editor marks is what the browser refuses to show.
 *
 *   - At start it checks the whole project and prints what it finds.
 *   - When a file the program read changes — or a `.fud` appears or goes away — it re-checks.
 *     The checker keeps its language service, so TypeScript only redoes what changed.
 *   - An error goes to the terminal in full and to Vite's overlay, without a reload, even when
 *     it is in a component the open page uses and not in the page.
 *   - Going from errors to clean sends a full reload, and the page comes back by itself.
 *
 * The page itself is blocked by the HTML middleware, which asks `blocking` before rendering —
 * on the last verdict, never waiting for one in flight (BUG-51): the first page does not wait
 * for the first check, which builds the whole program and takes seconds.
 */

import { readFileSync } from 'node:fs';
import type { ErrorPayload, ViteDevServer } from 'vite';
// The light entry: the checker arrives as a parameter, so this module never loads TypeScript.
import type { ProjectChecker } from '@fudic/typecheck';
import {
  locateProblem,
  toPosix,
  type CheckProblem,
  type CheckReport,
  type ProjectProblem,
} from '@fudic/typecheck/problems';
import { summarize } from './typecheck.js';

/** What Vite's overlay takes, and what `next(err)` hands its error middleware. */
export type OverlayError = ErrorPayload['err'];

export interface LiveCheck {
  /** The latest report, after waiting for a check that is in flight. */
  current(): Promise<CheckReport>;
  /**
   * The first error that blocks a page whose graph is these files, or `undefined`. A check
   * that could not run blocks every page: nothing was verified.
   */
  blocking(files: readonly string[]): Promise<OverlayError | undefined>;
  /**
   * Files the server itself has written, where the watcher does not look: the types of a `.fudapi`,
   * under `.fudic/`. What was checked before they were there is checked again.
   */
  changed(files: readonly string[]): void;
  /** Stop watching. */
  dispose(): void;
}

/**
 * The live check of a dev server started with `liveCheck: false`: it checks nothing, so it
 * reports nothing and blocks no page.
 */
export const NO_LIVE_CHECK: LiveCheck = {
  current: () => Promise.resolve({ problems: [], project: [], inputs: [] }),
  blocking: () => Promise.resolve(undefined),
  changed: () => undefined,
  dispose: () => undefined,
};

/** A burst of saves is one check, not one per file. */
const SETTLE_MS = 30;

/**
 * What the live check asks of a checker: `@fudic/typecheck`'s own, which answers at once, or the
 * one in a child process (`live-checker.ts`), which answers later and blocks nothing meanwhile.
 */
export type Checker = Pick<ProjectChecker, 'invalidate'> & {
  check(): CheckReport | Promise<CheckReport>;
};

/**
 * Start the live check of a dev server. The caller builds the checker, after importing the
 * machine that runs it: that import is what loads TypeScript, and only `dev` and `build` need it.
 */
export function startLiveCheck(server: ViteDevServer, root: string, checker: Checker): LiveCheck {
  const logger = server.config.logger;
  let report: CheckReport = { problems: [], project: [], inputs: [] };
  let inputs = new Set<string>();
  let running: Promise<CheckReport> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let release: ((value: CheckReport) => void) | undefined;
  let hadErrors = false;
  /** The last check printed something: an error or a warning. */
  let hadWarnings = false;
  /** Bumped by every check: one that a newer check overtook publishes nothing. */
  let generation = 0;
  let first = true;

  const run = async (): Promise<void> => {
    timer = undefined;
    const mine = ++generation;
    const started = Date.now();
    const fresh = await checker.check();
    // Overtaken, or another check is already scheduled: the verdict the pages wait for is that one.
    if (mine !== generation || timer !== undefined) return;
    report = fresh;
    inputs = new Set(report.inputs.map(keyOf));

    const summary = summarize(report, root);
    for (const block of summary.blocks) {
      if (block.severity === 'error') logger.error(block.text);
      else logger.warn(block.text);
    }
    // A report with a first error is a report that fails, so the summary has its line.
    if (summary.failure !== undefined) logger.error(summary.failure);
    const failed = firstError(report);
    if (failed !== undefined) {
      server.ws.send({ type: 'error', err: failed });
    } else if (hadErrors || (hadWarnings && summary.blocks.length === 0)) {
      // Warnings gone too: the terminal would otherwise end on one that no longer exists.
      logger.info('fudic: the typecheck is clean again');
      // Only errors held the page back, behind the overlay.
      if (hadErrors) server.ws.send({ type: 'full-reload' });
    } else if (first) {
      logger.info(`fudic: the typecheck is clean (${seconds(Date.now() - started)})`);
    }
    first = false;
    hadErrors = failed !== undefined;
    hadWarnings = summary.blocks.length > 0;

    const done = release;
    release = undefined;
    running = undefined;
    done?.(report);
  };

  const schedule = (): void => {
    if (running === undefined) {
      running = new Promise<CheckReport>((resolve) => {
        release = resolve;
      });
    }
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => void run(), SETTLE_MS);
  };

  const onFile = (_event: string, path: string): void => {
    const posix = toPosix(path);
    const relevant =
      inputs.has(keyOf(posix)) ||
      // A `.fud`, a `.fudapi` or a `.fudspec` changes the program even if nobody read it yet: one
      // that appears, goes away — or was written in two steps, empty first, and only now says the
      // tag the index has to know (finding 67). So does a term module the criteria may now resolve.
      /\.(fud|fudapi|fudspec)$/u.test(posix) ||
      // A component's fixture types its props against the `.fud` (finding 70), also a new one
      // `fudic g component` writes while `dev` runs (finding 136).
      /\.fixture\.ts$/u.test(posix) ||
      // An icon of the guide: the type `Icon` is their names.
      /\/icons\/[^/]+\.svg$/u.test(posix) ||
      // The types `dev` writes for a `.fudapi`, also a new one nobody read yet: the program takes
      // them in only when told (finding 62, with a component's `.fudapi`).
      /(^|\/)\.fudic\/api\//u.test(posix) ||
      /(^|\/)fudic\/terms\//u.test(posix) ||
      // Its `baseline` decides what a sheet or a component may use (finding 71): read on every check.
      /(^|\/)fudic\.json$/u.test(posix) ||
      /(^|\/)tsconfig(\.[^/]*)?\.json$/u.test(posix) ||
      // A package installed while `dev` runs — `fudic g page --server` adds `@fudic/http` — resolves
      // only once the checker is told (finding 142); the lockfile is the last thing an install writes.
      /(^|\/)(package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/u.test(posix);
    if (!relevant) return;
    checker.invalidate(posix);
    schedule();
  };

  server.watcher.on('all', onFile);
  schedule();

  return {
    current: () => running ?? Promise.resolve(report),
    // The LAST verdict, never one still running (BUG-51): a page does not wait for the check. The
    // first one is served before the first check ends, and a page after an edit is served on
    // what was known; a check that finds an error pushes the overlay itself, and the one that
    // finds the project clean again reloads the page.
    async blocking(files) {
      const latest = report;
      const graph = new Set(files.map(keyOf));
      const project = latest.project.find((problem) => problem.severity === 'error');
      if (project !== undefined) return projectOverlay(project);
      // A store's problem blocks the pages whose views read it (SDD-61 §3.9).
      const problem = latest.problems.find(
        (candidate) =>
          candidate.severity === 'error' &&
          [candidate.file, ...(candidate.readBy ?? [])].some((file) => graph.has(keyOf(file))),
      );
      return problem === undefined ? undefined : overlayOf(problem);
    },
    changed(files) {
      if (files.length === 0) return;
      for (const file of files) checker.invalidate(toPosix(file));
      schedule();
    },
    dispose() {
      if (timer !== undefined) clearTimeout(timer);
      server.watcher.off('all', onFile);
    },
  };
}

/** An overlay error as an `Error`, which is what Vite's error middleware expects from `next`. */
export function asError(overlay: OverlayError): Error {
  const error = new Error(overlay.message);
  return Object.assign(error, overlay);
}

/** The first error of a report, project problems first: the one the overlay shows. */
function firstError(report: CheckReport): OverlayError | undefined {
  const project = report.project.find((problem) => problem.severity === 'error');
  if (project !== undefined) return projectOverlay(project);
  const problem = report.problems.find((candidate) => candidate.severity === 'error');
  return problem === undefined ? undefined : overlayOf(problem);
}

/** A problem of a file, positioned the way the overlay shows a transform error. */
function overlayOf(problem: CheckProblem): OverlayError {
  const source = readSource(problem.file);
  const base: OverlayError = {
    message: `${problem.code}: ${problem.message}`,
    stack: '',
    id: problem.file,
    plugin: 'fudic',
  };
  if (source === undefined) return base;
  const at = locateProblem(problem, source);
  return {
    ...base,
    frame: at.frame,
    loc: { file: problem.file, line: at.start.line, column: at.start.column },
  };
}

function projectOverlay(problem: ProjectProblem): OverlayError {
  return { message: `${problem.code}: ${problem.message}`, stack: '', plugin: 'fudic' };
}

/** A duration the way the terminal says it: `850 ms`, `2.1 s`. */
function seconds(ms: number): string {
  return ms < 1000 ? `${String(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** One spelling per file, case-folded where the filesystem folds case. */
function keyOf(path: string): string {
  const posix = toPosix(path);
  return process.platform === 'win32' || process.platform === 'darwin' ? posix.toLowerCase() : posix;
}

function readSource(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}
