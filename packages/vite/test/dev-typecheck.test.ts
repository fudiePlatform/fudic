/**
 * The live typecheck of `vite dev` (SDD-35 §4.5, criteria 18 and 19).
 *
 * `startLiveCheck` is driven with a fake `ViteDevServer` — a watcher that is a plain
 * `EventEmitter`, a `ws` that records what it is sent, a logger that keeps what it is told —
 * because what it owes the dev server is exactly those three conversations: which file events
 * start a check, what goes to the terminal and the overlay, and when the page reloads. The
 * checker is a scripted fake where the question is the wiring, and the real
 * `createProjectChecker` over a project on disk where the question is the criterion: a saved
 * component that breaks the page pushes the overlay, and fixing it sends `full-reload`.
 */

import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ViteDevServer } from 'vite';
import { FUD0870, FUD0871, span } from '@fudic/diagnostics';
import {
  createProjectChecker,
  toPosix,
  type CheckProblem,
  type CheckReport,
  type ProjectChecker,
  type ProjectProblem,
} from '@fudic/typecheck';
import { asError, startLiveCheck, type OverlayError } from '../src/dev-typecheck.js';

/** What the fake dev server was told. */
interface Told {
  readonly sent: unknown[];
  readonly errors: string[];
  readonly warnings: string[];
  readonly infos: string[];
}

function fakeServer(): { server: ViteDevServer; watcher: EventEmitter; told: Told } {
  const watcher = new EventEmitter();
  const told: Told = { sent: [], errors: [], warnings: [], infos: [] };
  const server = {
    config: {
      logger: {
        error: (message: string) => told.errors.push(message),
        warn: (message: string) => told.warnings.push(message),
        info: (message: string) => told.infos.push(message),
      },
    },
    watcher,
    ws: { send: (payload: unknown) => told.sent.push(payload) },
  };
  return { server: server as unknown as ViteDevServer, watcher, told };
}

/** A checker that answers each `check()` with the next report of the script, then the last. */
function scripted(...reports: CheckReport[]): {
  check: Mock<ProjectChecker['check']>;
  invalidate: Mock<ProjectChecker['invalidate']>;
  propShapes: Mock<ProjectChecker['propShapes']>;
} {
  let last = reports[reports.length - 1]!;
  return {
    check: vi.fn(() => {
      last = reports.shift() ?? last;
      return last;
    }),
    invalidate: vi.fn<ProjectChecker['invalidate']>(),
    // The dev check never reads props (SDD-53 uses them for fixtures).
    propShapes: vi.fn<ProjectChecker['propShapes']>(),
  };
}

const root = toPosix(mkdtempSync(join(tmpdir(), 'fudic-live-')));
mkdirSync(join(root, 'src'), { recursive: true });
const page = `${root}/src/Page.fud`;
const badge = `${root}/src/app-badge.fud`;
const helper = `${root}/src/helper.ts`;
writeFileSync(page, 'const n: number = "x";\n');
writeFileSync(badge, '<app-badge></app-badge>\n');
writeFileSync(helper, 'export const x = 1;\n');

const problem = (file: string, severity: CheckProblem['severity'] = 'error'): CheckProblem => ({
  file,
  span: span(6, 7),
  severity,
  code: 'TS2322',
  message: "Type 'string' is not assignable to type 'number'.",
});

const report = (
  problems: readonly CheckProblem[] = [],
  project: readonly ProjectProblem[] = [],
  inputs: readonly string[] = [page, badge, helper],
): CheckReport => ({ problems, project, inputs });

const CLEAN = report();

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Let the settle timer fire and the check run. */
const settle = (): Promise<void> => vi.advanceTimersByTimeAsync(30).then(() => undefined);

describe('startLiveCheck — at start', () => {
  it('checks the whole project once, after the settle delay, and says it is clean and how long it took', async () => {
    const { server, told } = fakeServer();
    const checker = scripted(CLEAN);
    const live = startLiveCheck(server, root, checker);
    expect(checker.check).not.toHaveBeenCalled();
    await settle();
    expect(checker.check).toHaveBeenCalledTimes(1);
    // The clock is the fake one: a checker that answers at once took no time.
    expect(told).toEqual({ sent: [], errors: [], warnings: [], infos: ['fudic: the typecheck is clean (0 ms)'] });
    live.dispose();
  });

  it('a later clean check with no errors before it says nothing (BUG-51)', async () => {
    const { server, watcher, told } = fakeServer();
    const live = startLiveCheck(server, root, scripted(CLEAN, CLEAN));
    await settle();
    watcher.emit('all', 'change', badge);
    await settle();
    expect(told.infos).toEqual(['fudic: the typecheck is clean (0 ms)']);
    expect(told.sent).toEqual([]);
    live.dispose();
  });

  it('a first check with errors is no clean one: fixing them says «clean again»', async () => {
    const { server, watcher, told } = fakeServer();
    const live = startLiveCheck(server, root, scripted(report([problem(badge)]), CLEAN));
    await settle();
    watcher.emit('all', 'change', badge);
    await settle();
    expect(told.infos).toEqual(['fudic: the typecheck is clean again']);
    live.dispose();
  });

  it('warnings that go away say «clean again» too, with no reload: they never held the page (finding 151)', async () => {
    const { server, watcher, told } = fakeServer();
    const live = startLiveCheck(server, root, scripted(report([problem(badge, 'warning')]), CLEAN, CLEAN));
    await settle();
    watcher.emit('all', 'change', badge);
    await settle();
    expect(told.infos).toEqual(['fudic: the typecheck is clean (0 ms)', 'fudic: the typecheck is clean again']);
    expect(told.sent).toEqual([]);
    // Once said, a later clean check says nothing.
    watcher.emit('all', 'change', badge);
    await settle();
    expect(told.infos).toEqual(['fudic: the typecheck is clean (0 ms)', 'fudic: the typecheck is clean again']);
    live.dispose();
  });

  it('prints every problem, the summary, and pushes the first error to the overlay', async () => {
    const { server, told } = fakeServer();
    const live = startLiveCheck(server, root, scripted(report([problem(page), problem(badge, 'warning')])));
    await settle();
    expect(told.errors[0]).toMatch(/^src\/Page\.fud:1:7 - error TS2322/u);
    expect(told.errors[1]).toBe('the typecheck failed: 1 error in 1 file');
    expect(told.warnings[0]).toMatch(/^src\/app-badge\.fud:1:7 - warning TS2322/u);
    expect(told.sent).toHaveLength(1);
    const payload = told.sent[0] as { type: string; err: OverlayError };
    expect(payload.type).toBe('error');
    expect(payload.err).toMatchObject({
      message: "TS2322: Type 'string' is not assignable to type 'number'.",
      id: page,
      plugin: 'fudic',
      loc: { file: page, line: 1, column: 7 },
    });
    expect(payload.err.frame).toContain('const n: number = "x";');
    live.dispose();
  });

  it('a project error is the one the overlay shows, and has no place', async () => {
    const { server, told } = fakeServer();
    const live = startLiveCheck(server, root, scripted(report([problem(page)], [FUD0870(), FUD0871({ reason: 'boom' })])));
    await settle();
    expect(told.warnings[0]).toContain('FUD0870');
    const payload = told.sent[0] as { err: OverlayError };
    expect(payload.err).toEqual({
      message: 'FUD0871: the typecheck could not run: boom',
      stack: '',
      plugin: 'fudic',
    });
    live.dispose();
  });

  it('a file it cannot read still reaches the overlay, without loc or frame', async () => {
    const { server, told } = fakeServer();
    const gone = `${root}/src/gone.fud`;
    const live = startLiveCheck(server, root, scripted(report([problem(gone)])));
    await settle();
    expect((told.sent[0] as { err: OverlayError }).err).toEqual({
      message: "TS2322: Type 'string' is not assignable to type 'number'.",
      stack: '',
      id: gone,
      plugin: 'fudic',
    });
    live.dispose();
  });
});

describe('startLiveCheck — which file events start a check', () => {
  async function started(): Promise<{
    watcher: EventEmitter;
    checker: ReturnType<typeof scripted>;
    live: ReturnType<typeof startLiveCheck>;
  }> {
    const { server, watcher } = fakeServer();
    const checker = scripted(CLEAN);
    const live = startLiveCheck(server, root, checker);
    await settle();
    checker.check.mockClear();
    return { watcher, checker, live };
  }

  it('a change to a file the program read: invalidate and re-check', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'change', helper);
    expect(checker.invalidate).toHaveBeenCalledWith(helper);
    await settle();
    expect(checker.check).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  it('a Windows spelling of a file the program read is the same file', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'change', helper.replace(/\//gu, '\\'));
    expect(checker.invalidate).toHaveBeenCalledWith(helper);
    live.dispose();
  });

  it('a change to a file nobody read is ignored', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'change', `${root}/src/unrelated.css`);
    watcher.emit('all', 'change', `${root}/src/fudic.json.bak`);
    await settle();
    expect(checker.invalidate).not.toHaveBeenCalled();
    expect(checker.check).not.toHaveBeenCalled();
    live.dispose();
  });

  it('a .fud, .fudapi or .fudspec that changes re-checks, read or not: it may have been written empty first (finding 67)', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'change', `${root}/src/nobody.fud`);
    watcher.emit('all', 'change', `${root}/src/routes/unread.fudapi`);
    watcher.emit('all', 'change', `${root}/src/unread.fudspec`);
    expect(checker.invalidate).toHaveBeenCalledTimes(3);
    await settle();
    expect(checker.check).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  it('fudic.json re-checks: its baseline is what a sheet may use (finding 71)', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'change', `${root}/fudic.json`);
    expect(checker.invalidate).toHaveBeenCalledWith(`${root}/fudic.json`);
    await settle();
    expect(checker.check).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  it('a `.fud` that appears or goes away re-checks, read or not', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'add', `${root}/src/new-thing.fud`);
    watcher.emit('all', 'unlink', `${root}/src/old-thing.fud`);
    expect(checker.invalidate).toHaveBeenCalledTimes(2);
    await settle();
    // A burst of events is one check.
    expect(checker.check).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  it('a .fudapi or a .fudspec that appears or goes away re-checks, read or not (SDD-77 §8.2.10)', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'add', `${root}/src/routes/new.fudapi`);
    watcher.emit('all', 'unlink', `${root}/src/routes/old.fudapi`);
    watcher.emit('all', 'add', `${root}/src/components/app-x/app-x.fudspec`);
    watcher.emit('all', 'unlink', `${root}/src/components/app-y/app-y.fudspec`);
    expect(checker.invalidate.mock.calls.map(([path]) => path.slice(root.length + 1))).toEqual([
      'src/routes/new.fudapi',
      'src/routes/old.fudapi',
      'src/components/app-x/app-x.fudspec',
      'src/components/app-y/app-y.fudspec',
    ]);
    await settle();
    expect(checker.check).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  it('a fixture that appears or changes re-checks, read or not (finding 136)', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'add', `${root}/src/components/app-x/app-x.fixture.ts`);
    watcher.emit('all', 'change', `${root}/src/components/app-y/app-y.fixture.ts`);
    // Any other `.ts` nobody read is not the program's yet.
    watcher.emit('all', 'add', `${root}/src/components/app-x/notes.ts`);
    expect(checker.invalidate.mock.calls.map(([path]) => path.slice(root.length + 1))).toEqual([
      'src/components/app-x/app-x.fixture.ts',
      'src/components/app-y/app-y.fixture.ts',
    ]);
    await settle();
    expect(checker.check).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  it('the types written for a new .fudapi re-check, read or not (finding 62)', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'add', `${root}/.fudic/api/components/app-shop/app-shop.d.ts`);
    expect(checker.invalidate.mock.calls.map(([path]) => path.slice(root.length + 1))).toEqual([
      '.fudic/api/components/app-shop/app-shop.d.ts',
    ]);
    await settle();
    expect(checker.check).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  it('what the server writes where the watcher does not look re-checks, and nothing written checks nothing', async () => {
    const { server } = fakeServer();
    const checker = scripted(CLEAN);
    const live = startLiveCheck(server, root, checker);
    await settle();
    live.changed([]);
    await settle();
    expect(checker.check).toHaveBeenCalledTimes(1);
    live.changed([`${root}/.fudic/api/routes/a.d.ts`]);
    await settle();
    expect(checker.invalidate).toHaveBeenCalledWith(`${root}/.fudic/api/routes/a.d.ts`);
    expect(checker.check).toHaveBeenCalledTimes(2);
    live.dispose();
  });

  it('any change under fudic/terms/ re-checks: a criterion may resolve a term now (SDD-77 §8.2.10)', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'change', `${root}/fudic/terms/then/shown.js`);
    watcher.emit('all', 'add', `${root}/fudic/terms/given/logged-in.js`);
    watcher.emit('all', 'unlink', 'fudic/terms/when/gone.js');
    watcher.emit('all', 'change', `${root}\\fudic\\terms\\then\\shown.js`);
    expect(checker.invalidate).toHaveBeenCalledTimes(4);
    // A folder called terms elsewhere is not the project's terms.
    watcher.emit('all', 'change', `${root}/src/terms/then/x.js`);
    watcher.emit('all', 'change', `${root}/myfudic/terms-old/x.js`);
    expect(checker.invalidate).toHaveBeenCalledTimes(4);
    await settle();
    expect(checker.check).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  it('a tsconfig changes the options of the whole program', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'change', `${root}/tsconfig.json`);
    watcher.emit('all', 'change', `${root}/tsconfig.app.json`);
    watcher.emit('all', 'change', 'tsconfig.json');
    expect(checker.invalidate).toHaveBeenCalledTimes(3);
    watcher.emit('all', 'change', `${root}/not-tsconfig.json`);
    expect(checker.invalidate).toHaveBeenCalledTimes(3);
    live.dispose();
  });

  it('an install changes what resolves: the package.json and the lockfile (finding 142)', async () => {
    const { watcher, checker, live } = await started();
    for (const file of ['package.json', 'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock']) watcher.emit('all', 'change', `${root}/${file}`);
    expect(checker.invalidate).toHaveBeenCalledTimes(4);
    watcher.emit('all', 'change', `${root}/my-package.json`);
    expect(checker.invalidate).toHaveBeenCalledTimes(4);
    live.dispose();
  });

  it('saves that keep coming push the check back: one check after they settle', async () => {
    const { watcher, checker, live } = await started();
    watcher.emit('all', 'change', helper);
    await vi.advanceTimersByTimeAsync(20);
    watcher.emit('all', 'change', page);
    await vi.advanceTimersByTimeAsync(20);
    expect(checker.check).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10);
    expect(checker.check).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  it('after dispose, nothing is watched and a pending check never runs', async () => {
    const { server, watcher } = fakeServer();
    const checker = scripted(CLEAN);
    const live = startLiveCheck(server, root, checker);
    live.dispose();
    await settle();
    expect(checker.check).not.toHaveBeenCalled();
    watcher.emit('all', 'add', `${root}/src/new-thing.fud`);
    expect(checker.invalidate).not.toHaveBeenCalled();
    expect(watcher.listenerCount('all')).toBe(0);
  });

  it('dispose with no check pending only stops watching', async () => {
    const { watcher, live } = await started();
    live.dispose();
    expect(watcher.listenerCount('all')).toBe(0);
  });
});

describe('startLiveCheck — from errors to clean and back', () => {
  it('an error pushes the overlay, fixing it sends one full reload, and a clean save sends none', async () => {
    const { server, watcher, told } = fakeServer();
    const live = startLiveCheck(server, root, scripted(CLEAN, report([problem(badge)]), CLEAN, CLEAN));
    await settle();
    expect(told.sent).toEqual([]);

    watcher.emit('all', 'change', badge);
    await settle();
    expect(told.sent).toHaveLength(1);
    expect((told.sent[0] as { type: string }).type).toBe('error');

    watcher.emit('all', 'change', badge);
    await settle();
    expect(told.sent[1]).toEqual({ type: 'full-reload' });
    expect(told.infos).toEqual(['fudic: the typecheck is clean (0 ms)', 'fudic: the typecheck is clean again']);

    watcher.emit('all', 'change', badge);
    await settle();
    expect(told.sent).toHaveLength(2);
    live.dispose();
  });

  it('the inputs of the latest report are what it watches', async () => {
    const { server, watcher } = fakeServer();
    const later = `${root}/src/later.ts`;
    const checker = scripted(report([], [], [page]), report([], [], [page, later]));
    const live = startLiveCheck(server, root, checker);
    await settle();
    watcher.emit('all', 'change', later);
    expect(checker.invalidate).not.toHaveBeenCalled();
    watcher.emit('all', 'change', page);
    await settle();
    watcher.emit('all', 'change', later);
    expect(checker.invalidate).toHaveBeenLastCalledWith(later);
    live.dispose();
  });
});

describe('startLiveCheck over a checker that answers later (BUG-51)', () => {
  /** A checker whose every `check()` is a promise the test settles, in the order they were asked. */
  function deferred() {
    const asked: Array<(report: CheckReport) => void> = [];
    return {
      asked,
      checker: {
        check: vi.fn(() => new Promise<CheckReport>((resolve) => asked.push(resolve))),
        invalidate: vi.fn<ProjectChecker['invalidate']>(),
      },
    };
  }

  it.each([
    [850, '850 ms'],
    [1500, '1.5 s'],
  ])('a first clean check that took %i ms says «%s»', async (ms, said) => {
    const { server, told } = fakeServer();
    const checker = {
      check: () => new Promise<CheckReport>((resolve) => setTimeout(() => resolve(CLEAN), ms)),
      invalidate: () => undefined,
    };
    const live = startLiveCheck(server, root, checker);
    await settle();
    await vi.advanceTimersByTimeAsync(ms);
    expect(told.infos).toEqual([`fudic: the typecheck is clean (${said})`]);
    live.dispose();
  });

  it('a check overtaken by a newer one publishes nothing; the newer one does', async () => {
    const { server, watcher, told } = fakeServer();
    const { asked, checker } = deferred();
    const live = startLiveCheck(server, root, checker);
    const verdict = live.current();
    await settle();
    // A `.fud` that appears re-checks whatever the program read — and nothing is published yet.
    watcher.emit('all', 'add', `${root}/src/other.fud`);
    await settle();
    expect(asked).toHaveLength(2);

    asked[0]!(report([problem(badge)]));
    await vi.advanceTimersByTimeAsync(0);
    expect(told.sent).toEqual([]);
    expect(told.errors).toEqual([]);

    asked[1]!(CLEAN);
    expect(await verdict).toBe(CLEAN);
    expect(told.infos).toEqual(['fudic: the typecheck is clean (0 ms)']);
    live.dispose();
  });

  it('a check that ends with another already scheduled publishes nothing, and the pages wait for that one', async () => {
    const { server, watcher, told } = fakeServer();
    const { asked, checker } = deferred();
    const live = startLiveCheck(server, root, checker);
    await settle();
    let answered: CheckReport | undefined;
    void live.current().then((value) => {
      answered = value;
    });
    // A save while the check runs: its timer is set, and the check in flight ends before it fires.
    watcher.emit('all', 'add', `${root}/src/other.fud`);
    asked[0]!(report([problem(badge)]));
    await Promise.resolve();
    await Promise.resolve();
    expect(told.sent).toEqual([]);
    expect(answered).toBeUndefined();

    await settle();
    const fixed = report([], [], [page]);
    asked[1]!(fixed);
    await vi.advanceTimersByTimeAsync(0);
    expect(answered).toBe(fixed);
    expect(told.sent).toEqual([]);
    live.dispose();
  });
});

describe('startLiveCheck — current() and blocking()', () => {
  it('current() waits for the check in flight, and answers the last report after it', async () => {
    const { server } = fakeServer();
    const broken = report([problem(page)]);
    const live = startLiveCheck(server, root, scripted(broken));
    const pending = live.current();
    await settle();
    expect(await pending).toBe(broken);
    expect(await live.current()).toBe(broken);
    live.dispose();
  });

  it('blocking() answers on the last verdict, never waiting for the check in flight (BUG-51)', async () => {
    // The first page is served before the first check ends: that check builds the whole
    // program, seconds. The error, once known, reaches the overlay by itself.
    const { server, told } = fakeServer();
    const live = startLiveCheck(server, root, scripted(report([problem(page)])));
    expect(await live.blocking([page])).toBeUndefined();
    await settle();
    expect(told.sent).toEqual([{ type: 'error', err: expect.objectContaining({ id: page }) }]);
    // From then on, the page is blocked by what is known.
    expect(await live.blocking([page])).toMatchObject({ id: page, loc: { line: 1, column: 7 } });
    live.dispose();
  });

  it('after an edit, a page is served on what was known while the new check runs', async () => {
    const { server, watcher } = fakeServer();
    const live = startLiveCheck(server, root, scripted(CLEAN, report([problem(page)])));
    await settle();
    watcher.emit('all', 'change', page);
    // The re-check is scheduled, not done: the clean verdict still stands.
    expect(await live.blocking([page])).toBeUndefined();
    await settle();
    expect(await live.blocking([page])).toMatchObject({ id: page });
    live.dispose();
  });

  it('an error in a file of the graph blocks the page, with loc and frame (criterion 18)', async () => {
    const { server } = fakeServer();
    const live = startLiveCheck(server, root, scripted(report([problem(helper, 'warning'), problem(badge)])));
    await settle();
    const blocked = await live.blocking([page, badge]);
    expect(blocked).toMatchObject({ id: badge, loc: { file: badge, line: 1, column: 7 } });
    expect(blocked?.frame).toContain('<app-badge></app-badge>');
    live.dispose();
  });

  it('an error in a store blocks the pages whose views read it (SDD-61 §3.9)', async () => {
    const { server } = fakeServer();
    const store = { ...problem(helper), code: 'FUD0907', readBy: [page] };
    const live = startLiveCheck(server, root, scripted(report([store])));
    await settle();
    expect(await live.blocking([page])).toMatchObject({ id: helper, loc: { file: helper } });
    expect(await live.blocking([badge])).toBeUndefined();
    live.dispose();
  });

  it('an error outside the graph, or a warning in it, does not block the page', async () => {
    const { server } = fakeServer();
    const live = startLiveCheck(server, root, scripted(report([problem(page, 'warning'), problem(badge)])));
    await settle();
    expect(await live.blocking([page])).toBeUndefined();
    live.dispose();
  });

  it('a clean project blocks nothing', async () => {
    const { server } = fakeServer();
    const live = startLiveCheck(server, root, scripted(CLEAN));
    await settle();
    expect(await live.blocking([page, badge])).toBeUndefined();
    live.dispose();
  });

  it('a check that could not run blocks every page: nothing was verified', async () => {
    const { server } = fakeServer();
    const live = startLiveCheck(server, root, scripted(report([], [FUD0870(), FUD0871({ reason: 'boom' })])));
    await settle();
    expect(await live.blocking([])).toEqual({
      message: 'FUD0871: the typecheck could not run: boom',
      stack: '',
      plugin: 'fudic',
    });
    live.dispose();
  });

  describe('one spelling per file, case-folded where the filesystem folds case', () => {
    const platform = process.platform;
    afterEach(() => {
      Object.defineProperty(process, 'platform', { value: platform });
    });

    async function blockingAs(os: NodeJS.Platform): Promise<OverlayError | undefined> {
      Object.defineProperty(process, 'platform', { value: os });
      const { server } = fakeServer();
      const live = startLiveCheck(server, root, scripted(report([problem(page)])));
      await settle();
      const blocked = await live.blocking([page.toLowerCase().replace(/\//gu, '\\')]);
      live.dispose();
      return blocked;
    }

    it('on Windows and macOS, `Page.fud` and `page.fud` are one file', async () => {
      expect(await blockingAs('win32')).toBeDefined();
      expect(await blockingAs('darwin')).toBeDefined();
    });

    it('on Linux they are two', async () => {
      expect(await blockingAs('linux')).toBeUndefined();
    });
  });
});

describe('asError', () => {
  it('is an Error, which is what Vite’s error middleware takes from next(), carrying loc and frame', () => {
    const overlay: OverlayError = {
      message: 'TS2322: nope',
      stack: '',
      id: page,
      plugin: 'fudic',
      frame: '  1  x\n     ─',
      loc: { file: page, line: 1, column: 7 },
    };
    const error = asError(overlay);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('TS2322: nope');
    expect(error).toMatchObject({ id: page, plugin: 'fudic', frame: overlay.frame, loc: overlay.loc });
  });
});

describe('startLiveCheck over the real checker (criterion 19)', () => {
  const TSCONFIG = JSON.stringify({
    compilerOptions: { target: 'ES2024', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true },
    include: ['**/*.ts', '**/*.fud'],
  });
  const BADGE = (tone: string): string => `@code {
  type Tone = ${tone};
  const { tone = 'neutral' } = props<{ tone?: Tone }>();
}

<app-badge>
  <template shadowrootmode="open"><span>@tone</span></template>
</app-badge>
`;
  /** Every page links a layout (SDD-88): the smallest one, which adds nothing to the body. */
  const LAYOUT = `<!DOCTYPE html>
<html>
<head>@RenderHead()</head>
<body>@RenderBody()</body>
</html>
`;
  const PAGE = `<link rel="layout" href="./_layout.fud">
<link rel="component" href="../components/app-badge.fud">
<head><title>Test</title></head>
    <app-badge .tone="@('info')">hi</app-badge>
`;

  it('saving a component that breaks the page pushes the overlay; fixing it reloads', async () => {
    vi.useRealTimers();
    const project = toPosix(mkdtempSync(join(tmpdir(), 'fudic-live-real-')));
    const files: Record<string, string> = {
      'tsconfig.json': TSCONFIG,
      'src/components/app-badge.fud': BADGE(`'neutral' | 'info'`),
      'src/routes/index.fud': PAGE,
      'src/routes/_layout.fud': LAYOUT,
    };
    for (const [relative, text] of Object.entries(files)) {
      mkdirSync(dirname(join(project, relative)), { recursive: true });
      writeFileSync(join(project, relative), text);
    }
    const badgeFile = `${project}/src/components/app-badge.fud`;
    const pageFile = `${project}/src/routes/index.fud`;
    const { server, watcher, told } = fakeServer();
    // The real checker, rooted at the project: what `configureServer` hands it.
    const live = startLiveCheck(server, project, createProjectChecker({ root: project }));

    expect((await live.current()).problems).toEqual([]);
    expect(await live.blocking([pageFile, badgeFile])).toBeUndefined();

    // The component drops `'info'`: the page that passes it is now red, and the overlay
    // comes without anybody reloading.
    writeFileSync(badgeFile, BADGE(`'neutral' | 'success'`));
    watcher.emit('all', 'change', badgeFile);
    const broken = await live.current();
    expect(broken.problems.some((p) => p.file === pageFile && p.code === 'TS2322')).toBe(true);
    const pushed = told.sent.find((payload) => (payload as { type: string }).type === 'error') as
      | { err: OverlayError }
      | undefined;
    expect(pushed?.err.loc).toBeDefined();
    expect(pushed?.err.frame).toBeDefined();
    const blocked = await live.blocking([pageFile, badgeFile]);
    expect(blocked?.loc).toBeDefined();
    expect(blocked?.frame).toBeDefined();

    // Fixed: the page comes back by itself.
    writeFileSync(badgeFile, BADGE(`'neutral' | 'info'`));
    watcher.emit('all', 'change', badgeFile);
    expect((await live.current()).problems).toEqual([]);
    expect(told.sent[told.sent.length - 1]).toEqual({ type: 'full-reload' });
    expect(await live.blocking([pageFile, badgeFile])).toBeUndefined();
    live.dispose();
  }, 120_000);

  it('a .fudspec that appears broken pushes the overlay with its code; fixing it reloads (SDD-77 criterion 5)', async () => {
    vi.useRealTimers();
    const project = toPosix(mkdtempSync(join(tmpdir(), 'fudic-live-spec-')));
    const files: Record<string, string> = {
      'tsconfig.json': TSCONFIG,
      'src/components/app-badge.fud': BADGE(`'neutral' | 'info'`),
      'src/routes/index.fud': PAGE,
      'src/routes/_layout.fud': LAYOUT,
      'fudic/terms/then/shown.js': "export const meta = { name: 'shown', block: 'then', params: [] };\nexport async function run(ctx) {}\nexport const selfTest = [];\n",
    };
    for (const [relative, text] of Object.entries(files)) {
      mkdirSync(dirname(join(project, relative)), { recursive: true });
      writeFileSync(join(project, relative), text);
    }
    const specFile = `${project}/src/components/app-badge.fudspec`;
    const SPEC = (term: string): string => `component app-badge\n\ncriterion shows-its-tone\n  then\n    ${term}\n`;
    const { server, watcher, told } = fakeServer();
    const live = startLiveCheck(server, project, createProjectChecker({ root: project }));
    expect((await live.current()).problems).toEqual([]);

    writeFileSync(specFile, SPEC('nowhere'));
    watcher.emit('all', 'add', specFile);
    const broken = await live.current();
    expect(broken.problems.map((p) => [p.file, p.code])).toEqual([[specFile, 'FUD0940']]);
    const pushed = told.sent.find((payload) => (payload as { type: string }).type === 'error') as { err: OverlayError } | undefined;
    expect(pushed?.err.id).toBe(specFile);
    expect(pushed?.err.loc).toEqual({ file: specFile, line: 5, column: 5 });
    expect(pushed?.err.message).toContain('FUD0940');

    // Its own file is now an input: a change to it is seen.
    writeFileSync(specFile, SPEC('shown'));
    watcher.emit('all', 'change', specFile);
    expect((await live.current()).problems).toEqual([]);
    expect(told.sent[told.sent.length - 1]).toEqual({ type: 'full-reload' });
    live.dispose();
  }, 120_000);
});
