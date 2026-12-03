/**
 * `fudic_status` (SDD-77 §4.4, criteria 21 and 22): where the project is and the one next step.
 * The history is real on disk; where a test needs the last runs of tests and criteria, the
 * mocked `unitState` answers them — nothing is run. The commands of a plan are never run.
 */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { UnitState } from '@fudic/history';
import type { CheckProblem, CheckReport } from '@fudic/typecheck';
import type { Piece, ProjectService } from '@fudic/language-server/project';
import { Checks } from '../src/checks.js';
import type { Unit } from '../src/phases.js';
import { openProject, type Project } from '../src/project.js';
import { createServer } from '../src/server.js';
import { Session } from '../src/session.js';
import { alsoOpen, statusOf, stepOf, withGuide } from '../src/status.js';
import { connect, fakeProject, tempDir } from './helpers.js';

const child = vi.hoisted(() => ({ spawnSync: vi.fn() }));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawnSync: child.spawnSync,
}));

/** What the history says over the real one, by the end of the piece's path: runs, approval, done. */
const over = vi.hoisted(() => ({ states: new Map<string, Partial<UnitState>>() }));
vi.mock('@fudic/history', async (original) => {
  const real = await original<typeof import('@fudic/history')>();
  return {
    ...real,
    unitState: async (unit: string, io?: Parameters<typeof real.unitState>[1]): Promise<UnitState> => {
      const state = await real.unitState(unit, io);
      const forced = [...over.states].find(([end]) => unit.replace(/\\/gu, '/').endsWith(end))?.[1];
      return forced === undefined ? state : { ...state, ...forced };
    },
  };
});

beforeEach(() => {
  child.spawnSync.mockReturnValue({ status: 0, stdout: '', stderr: '' });
  over.states.clear();
});

interface Answer {
  readonly body: Record<string, unknown>;
  readonly next: unknown;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Answer> {
  const result = await client.callTool({ name, arguments: args });
  const body = result.structuredContent as Record<string, unknown>;
  expect(result.isError, JSON.stringify(body)).not.toBe(true);
  return { body, next: body['next'] };
}

const pass = { state: 'pass', passed: 1, total: 1 } as const;

/** The badge with its doc and its prop's: what the document phase asks for. */
const DOCUMENTED = `@code {
  /**
   * A badge for a count.
   */
  const { count = 0 } = props<{
    /** How many. */
    count?: number;
  }>();
}

<app-badge>
  <template shadowrootmode="open">
    <span>@count</span>
  </template>
</app-badge>
`;

describe('a project made and grown through the tools (criteria 21 and 22)', { timeout: 120_000 }, () => {
  const work = mkdtempSync(join(tmpdir(), 'fudic-mcp-status-'));
  afterAll(() => rmSync(work, { recursive: true, force: true }));
  const BADGE = 'src/components/app-badge/app-badge.fud';
  const ALSO = ' Also open: src/components/app-counter/app-counter.fud (criteria), src/routes/index.fud (criteria). To work on another, call fudic_status { piece }.';
  let root: string;
  let client: Client;

  beforeAll(async () => {
    child.spawnSync.mockReturnValue({ status: 0, stdout: '', stderr: '' });
    root = join(work, 'demo');
    mkdirSync(root);
    client = await connect(createServer({ project: openProject(root), entry: 'http', checks: new Checks(root) }));
  });

  it('without a project: phase none, and ask the user what is missing for fudic_new', async () => {
    const { body, next } = await call(client, 'fudic_status');
    expect(body['phase']).toBe('none');
    // The folder it looked in is named: a server started in the wrong folder says so (finding 49).
    expect(body['folder']).toBe(root.replace(/\\/gu, '/'));
    expect(next).toMatch(/^There is no fudic project in .*demo\. If the user's project is in another folder, .*--cwd <folder>\. Otherwise ask the user only what is missing .* then call fudic_new\.$/u);
  });

  it('walks a component through its phases, one next at a time', async () => {
    expect((await call(client, 'fudic_new', { name: 'demo', prefix: 'app' })).body['written']).toBe(true);
    symlinkSync(fileURLToPath(new URL('../node_modules', import.meta.url)), join(root, 'node_modules'), 'junction');
    await call(client, 'fudic_generate', { kind: 'component', name: 'app-badge', purpose: 'A badge for a count' });

    // 1. Criteria: ask, do not build — and the guide of .fudspec first, this once.
    let status = await call(client, 'fudic_status');
    expect(status.body).toMatchObject({ phase: 'criteria', project: { name: 'demo', kind: 'app', prefix: 'app' }, summary: { errors: 0, warnings: 0 } });
    expect((status.body['units'] as { piece: string }[])[0]).toMatchObject({ piece: BADGE, kind: 'component', phase: 'criteria', approval: 'none', server: false, tests: 'not run' });
    // No component approved yet: the tokens first (finding 47). The order of the guide: write, show, wait (finding 118).
    expect(status.next).toBe(
      'Before the first component, agree the design tokens with the user: show them what fudic_symbols { kind: "tokens" } ' +
        'lists (colours, spacing, type) and ask whether they fit, or what to change. ' +
        'Ask the user for the props and the behaviour of app-badge. Write what they say — or your proposal, when they are vague — in ' +
        'src/components/app-badge/app-badge.fudspec and its fixture, show it to them and wait for their approval. Only then call ' +
        'fudic_record { piece: "src/components/app-badge/app-badge.fud", event: "approved" }. Call fudic_guide { topic: "fudspec" } first. ' +
        'Also open: src/components/app-counter/app-counter.fud (criteria), src/routes/index.fud (criteria). To work on another, call fudic_status { piece }.',
    );
    await call(client, 'fudic_guide', { topic: 'fudspec' });
    expect((await call(client, 'fudic_status')).next).not.toContain('fudic_guide');

    // 2. Red: approved, and no run yet.
    // The record answers the piece as it is now, and its step: no fudic_status needed (finding 118).
    const approved = await call(client, 'fudic_record', { piece: BADGE, event: 'approved' });
    expect(approved.body['state']).toEqual({ phase: 'red', approval: 'valid', look: 'none' });
    expect(approved.next).toMatch(/^Write the unit tests of /u);
    status = await call(client, 'fudic_status');
    expect(status.body['phase']).toBe('red');
    expect(status.next).toMatch(/^Write the unit tests of src\/components\/app-badge\/app-badge\.fud in .*app-badge\.test\.ts.* Call fudic_guide \{ topic: "testing" \} first\. Also open: /u);

    // 3. View: red for the right reason.
    over.states.set(BADGE, { tests: { state: 'red', passed: 0, total: 1 }, spec: { state: 'fail', passed: 0, total: 1 } });
    status = await call(client, 'fudic_status');
    expect(status.body['phase']).toBe('view');
    expect(status.next).toMatch(/^Write the view of .* until its unit tests \(red 0\/1\) and its criteria \(fail 0\/1\) pass\. Do not change the tests or the \.fudspec/u);

    // 4. Document: green, and no JSDoc yet.
    over.states.set(BADGE, { tests: pass, spec: pass });
    status = await call(client, 'fudic_status');
    expect(status.body['phase']).toBe('document');
    expect(status.next).toMatch(/^Document src\/components\/app-badge\/app-badge\.fud: a JSDoc on the component/u);
    await call(client, 'fudic_write', { path: BADGE, content: DOCUMENTED });

    // 8. Look: nobody has seen how it looks yet (SDD-78 §4.5).
    status = await call(client, 'fudic_status');
    expect(status.body['phase']).toBe('look');
    expect((status.body['units'] as { piece: string; look?: string }[]).find((u) => u.piece === BADGE)?.look).toBe('none');
    expect(status.next).toBe(
      `Run fudic_look { piece: "${BADGE}" } and show the user how app-badge looks in each case. fudic_record look only after they approve it.${ALSO}`,
    );
    over.states.set(BADGE, { tests: pass, spec: pass, look: 'expired' });
    expect((await call(client, 'fudic_status')).next).toBe(
      `The look of app-badge changed since it was approved. Run fudic_look { piece: "${BADGE}" } and show the user how app-badge looks in each case. fudic_record look only after they approve it.${ALSO}`,
    );
    over.states.set(BADGE, { tests: pass, spec: pass, look: 'valid' });

    // 5. Finished: closed with done, and the next piece comes.
    status = await call(client, 'fudic_status');
    expect(status.body['phase']).toBe('done');
    expect(status.next).toBe(`${BADGE} is finished: call fudic_record { piece: "${BADGE}", event: "done" }.${ALSO}`);

    // Another piece, named: the step is about it, and the rest are listed (finding 118).
    const route = await call(client, 'fudic_status', { piece: '/' });
    expect(route.next).toMatch(/^Ask the user for what the page shows and does of \/\. .* Also open: src\/components\/app-badge\/app-badge\.fud \(done\), src\/components\/app-counter\/app-counter\.fud \(criteria\)\. /u);
    expect((await call(client, 'fudic_status', { piece: 'src/components/app-counter/' })).next).toMatch(/of app-counter\./u);
    const unknown = await client.callTool({ name: 'fudic_status', arguments: { piece: 'app-nope' } });
    expect(unknown.isError).toBe(true);
    expect((unknown.structuredContent as { diagnostics: { code: string; message: string }[] }).diagnostics).toMatchObject([{ code: 'FUD1401', message: 'app-nope does not exist' }]);

    const closed = await call(client, 'fudic_record', { piece: BADGE, event: 'done' });
    expect(closed.body['state']).toMatchObject({ phase: 'done' });
    expect(closed.next).toBeNull();
    expect((await call(client, 'fudic_status', { piece: 'app-badge' })).next).toMatch(/^src\/components\/app-badge\/app-badge\.fud is done\. Also open: /u);
    status = await call(client, 'fudic_status');
    expect((status.body['units'] as { piece: string; phase: string }[]).find((u) => u.piece === BADGE)?.phase).toBe('done');
    expect(status.next).not.toContain(BADGE);
  });

  it('with an error: fix it first, and nothing else', async () => {
    writeFileSync(join(root, 'src/components/broken.fud'), '<p>\n');
    try {
      const { body, next } = await call(client, 'fudic_status');
      const { errors } = body['summary'] as { errors: number };
      expect(errors).toBeGreaterThan(0);
      // Counted and listed, with the file they are in (finding 121).
      const listed = body['diagnostics'] as { severity: string; at?: string }[];
      expect(listed).toHaveLength(Math.min(errors, 5));
      expect(listed.every((d) => d.severity === 'error')).toBe(true);
      expect(listed[0]!.at).toMatch(/^src\/components\/broken\.fud:/u);
      expect(next).toMatch(/^(Fix FUD\d{4} at src\/components\/broken\.fud|Run fudic_fix)/u);
    } finally {
      rmSync(join(root, 'src/components/broken.fud'));
    }
  });
});

/** A check, a service and a project as the test decides; the history is the mocked one. */
function fakeChecks(root: string, pieces: readonly Piece[], problems: readonly CheckProblem[] = []): Checks {
  const report: CheckReport = { problems, project: [], inputs: [] };
  const service = { pieces: () => pieces, handlers: () => undefined, repairs: () => [] } as unknown as ProjectService;
  return {
    run: async () => report,
    repairs: async () => [],
    service: async () => service,
    folders: async () => [root],
    // A library outside a workspace: no showcase to keep.
    fudic: async () => ({ cli: { nodeReadIo: () => ({}), workspaceRoot: () => null } }),
  } as unknown as Checks;
}

const piece = (root: string, name: string): Piece => ({
  kind: 'component',
  name,
  file: `${root.replace(/\\/gu, '/')}/src/components/${name}/${name}.fud`,
  servers: [],
  documented: { doc: true, props: 0, documented: 0 },
});

describe('statusOf, over a project of the test\'s', () => {
  const dirs: { dispose(): void }[] = [];
  afterAll(() => dirs.forEach((d) => d.dispose()));
  function folder(files: Readonly<Record<string, string>>): string {
    const dir = tempDir();
    dirs.push(dir);
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir.root, path, '..'), { recursive: true });
      writeFileSync(join(dir.root, path), text);
    }
    return dir.root;
  }
  const project = (root: string, git: Project['git'] = () => 'the diff'): Project => ({ ...fakeProject(root), git });

  it('an expired approval: the diff of what the user approved since, and ask them again', async () => {
    const root = folder({ 'fudic.json': '{ "kind": "lib", "prefix": "ui" }' });
    over.states.set('ui-a/ui-a.fud', { approval: 'expired', approvedAt: 'abc1234' });
    over.states.set('ui-b/ui-b.fud', { approval: 'expired', approvedAt: 'none' });
    over.states.set('ui-c/ui-c.fud', { approval: 'expired' });
    const git = vi.fn<Project['git']>(() => 'the diff');
    const answer = await statusOf(project(root, git), fakeChecks(root, [piece(root, 'ui-a'), piece(root, 'ui-b'), piece(root, 'ui-c')]), new Session());
    expect(answer.body['project']).toEqual({ name: 'demo', kind: 'lib', prefix: 'ui', errorPage: { from: 'none' } });
    expect(answer.body['expired']).toEqual([
      { piece: 'src/components/ui-a/ui-a.fud', since: 'abc1234', diff: 'the diff' },
      { piece: 'src/components/ui-b/ui-b.fud', since: 'none', diff: null },
      { piece: 'src/components/ui-c/ui-c.fud', since: 'none', diff: null },
    ]);
    expect(git).toHaveBeenCalledExactlyOnceWith(root, ['diff', 'abc1234', '--', 'src/components/ui-a/ui-a.fudspec', 'src/components/ui-a/ui-a.fixture.ts']);
    expect(answer.next).toMatch(/^The approval of src\/components\/ui-a\/ui-a\.fud expired: .* Show the user the diff in "expired"/u);
  });

  it('a commit git no longer has: no diff', async () => {
    const root = folder({ 'fudic.json': '{' });
    over.states.set('ui-a/ui-a.fud', { approval: 'expired', approvedAt: 'abc1234' });
    const gone: Project['git'] = () => {
      throw new Error('bad revision');
    };
    const answer = await statusOf(project(root, gone), fakeChecks(root, [piece(root, 'ui-a')]), new Session());
    // A fudic.json that does not parse: an app, with no prefix.
    expect(answer.body['project']).toEqual({ name: 'demo', kind: 'app', errorPage: { from: 'none' } });
    expect(answer.body['expired']).toEqual([{ piece: 'src/components/ui-a/ui-a.fud', since: 'abc1234', diff: null }]);
  });

  // Finding 47: what was approved and never committed still has a diff, against its kept copy.
  it('an expired approval with the copy kept when it was approved: the diff against it, without asking git for the commit', async () => {
    const root = folder({
      'fudic.json': '{}',
      'src/components/ui-a/ui-a.fudspec': 'component ui-a\n\ncriterion new\n',
      '.fudic/approved/src/components/ui-a/ui-a.fudspec': 'component ui-a\n\ncriterion old\n',
    });
    over.states.set('ui-a/ui-a.fud', { approval: 'expired', approvedAt: 'abc1234' });
    const git = vi.fn<Project['git']>(() => 'the diff of the commit');
    const answer = await statusOf(project(root, git), fakeChecks(root, [piece(root, 'ui-a')]), new Session());
    const [entry] = answer.body['expired'] as { diff: string }[];
    expect(entry!.diff).toContain('-criterion old');
    expect(entry!.diff).toContain('+criterion new');
    expect(git).not.toHaveBeenCalled();
    expect(answer.next).toMatch(/Show the user the diff in "expired"/u);
  });

  it('no copy and nothing git knows: no diff, and next asks to show the files as they are', async () => {
    const root = folder({ 'fudic.json': '{}' });
    over.states.set('ui-a/ui-a.fud', { approval: 'expired', approvedAt: 'abc1234' });
    const answer = await statusOf(project(root, () => ''), fakeChecks(root, [piece(root, 'ui-a')]), new Session());
    expect(answer.body['expired']).toEqual([{ piece: 'src/components/ui-a/ui-a.fud', since: 'abc1234', diff: null }]);
    expect(answer.next).toContain(
      'Show the user src/components/ui-a/ui-a.fudspec and src/components/ui-a/ui-a.fixture.ts as they are now (there is no copy of what they approved to compare with)',
    );
  });

  it('a copy git cannot compare — the file is gone —: no diff', async () => {
    const root = folder({ 'fudic.json': '{}', '.fudic/approved/src/components/ui-a/ui-a.fudspec': 'component ui-a\n' });
    over.states.set('ui-a/ui-a.fud', { approval: 'expired' });
    const answer = await statusOf(project(root), fakeChecks(root, [piece(root, 'ui-a')]), new Session());
    expect(answer.body['expired']).toEqual([{ piece: 'src/components/ui-a/ui-a.fud', since: 'none', diff: null }]);
  });

  it('every piece done: phase done, and next is null', async () => {
    // Done is not enough: a piece that is done and changed opens again (SDD-78 §4.5). This one
    // has everything its phases ask for, its look approved among them.
    const root = folder({ 'fudic.json': '{}', 'src/components/ui-a/ui-a.fudspec': '', 'src/components/ui-a/ui-a.test.ts': '' });
    over.states.set('ui-a/ui-a.fud', { done: true, approval: 'valid', tests: pass, spec: pass, look: 'valid' });
    const answer = await statusOf(project(root), fakeChecks(root, [piece(root, 'ui-a')]), new Session());
    expect(answer.body['phase']).toBe('done');
    expect(answer.body).not.toHaveProperty('expired');
    expect(answer.next).toBeNull();
  });

  it('an error without a repair: fix it by its place', async () => {
    const root = folder({ 'fudic.json': '{}' });
    const problem: CheckProblem = { file: join(root, 'src/a.fud'), span: { start: 0, end: 1 }, severity: 'error', code: 'FUD0001', message: 'x' };
    const answer = await statusOf(project(root), fakeChecks(root, [], [problem]), new Session());
    expect(answer.body['summary']).toEqual({ errors: 1, warnings: 0 });
    expect(answer.next).toMatch(/^Fix FUD0001/u);
  });

  it('a workspace: its projects', async () => {
    const root = folder({ 'pnpm-workspace.yaml': '', 'apps/web/fudic.json': '{}', 'libs/ui/fudic.json': '{ "kind": "lib" }' });
    const checks = fakeChecks(root, []);
    (checks as { folders: () => Promise<readonly string[]> }).folders = async () => [join(root, 'apps/web'), join(root, 'libs/ui')];
    const answer = await statusOf(project(root), checks, new Session());
    expect(answer.body['project']).toEqual({ name: 'demo', kind: 'workspace', projects: ['apps/web', 'libs/ui'] });
    expect(answer.body['units']).toEqual([]);
    expect(answer.next).toBeNull();
  });
});

describe('the step of each phase', () => {
  const unit = (over: Partial<Unit>): Unit => ({
    piece: 'src/components/app-a/app-a.fud',
    kind: 'component',
    name: 'app-a',
    phase: 'criteria',
    complete: false,
    approval: 'valid',
    look: 'valid',
    project: '/w/libs/ui',
    server: false,
    tests: 'pass 1/1',
    spec: 'pass 1/1',
    documented: '1/2',
    functions: { connected: 0, missing: 1 },
    connectedFunctions: [],
    ...over,
  });

  it.each([
    [{ phase: 'criteria', kind: 'route', name: '/about' }, /^Ask the user for what the page shows and does of \/about\./u, 'fudspec'],
    [{ phase: 'api' }, /^Link the \.fudapi of .* with <link rel="server"/u, 'fudapi'],
    [{ phase: 'red' }, /^Write the unit tests of /u, 'testing'],
    [{ phase: 'view', tests: 'red 0/1' }, /^Write the view of .* until its unit tests \(red 0\/1\) pass\./u, 'components'],
    [{ phase: 'view', kind: 'route', spec: 'stale (was fail)' }, /^Write the view of .* until its criteria \(not run since the files changed\) pass\./u, 'pages'],
    // Green before the files changed — a JSDoc, a comment —: run again, not back to red (finding 118).
    [{ phase: 'view', tests: 'stale (was pass)', spec: 'stale (was pass)' }, /^The files of .* changed since its last green run: run fudic_test and fudic_spec_run again\.$/u, 'components'],
    [{ phase: 'view', spec: 'stale (was pass)' }, /changed since its last green run: run fudic_spec_run again\.$/u, 'components'],
    [{ phase: 'view', tests: 'stale (was pass)' }, /changed since its last green run: run fudic_test again\.$/u, 'components'],
    [{ phase: 'connect', api: 'components/app-a' }, /fudic_contract \{ id: "components\/app-a" \}/u, 'fudapi'],
    [{ phase: 'document' }, /^Document .*\(1\/2 props have one\)\.$/u, 'components'],
    [{ phase: 'showcase' }, /fudic_generate \{ kind: "showcase", name: "ui" \}\.$/u, undefined],
    [{ phase: 'done', complete: true }, /is finished: call fudic_record .* event: "done" \}\.$/u, undefined],
  ] as const)('%j', (asked, step, topic) => {
    const one = unit(asked as Partial<Unit>);
    expect(stepOf(one)).toMatch(step);
    const fresh = withGuide('Step.', one, new Session());
    expect(fresh).toBe(topic === undefined ? 'Step.' : `Step. Call fudic_guide { topic: "${topic}" } first.`);
    const read = new Session();
    if (topic !== undefined) read.read(topic);
    expect(withGuide('Step.', one, read)).toBe('Step.');
  });
});

describe('the other pieces open', () => {
  const piece = (n: number, phase: Unit['phase'] = 'criteria'): Unit => ({ piece: `p${n}.fud`, phase, complete: false }) as Unit;

  it('none: nothing is added', () => {
    const one = piece(0);
    expect(alsoOpen([one, piece(1, 'done')], one)).toBe('');
  });

  it('the first five, and an ellipsis for the rest', () => {
    const all = [0, 1, 2, 3, 4, 5, 6].map((n) => piece(n));
    expect(alsoOpen(all, all[0]!)).toBe(' Also open: p1.fud (criteria), p2.fud (criteria), p3.fud (criteria), p4.fud (criteria), p5.fud (criteria), …. To work on another, call fudic_status { piece }.');
    expect(alsoOpen(all.slice(0, 3), all[0]!)).toBe(' Also open: p1.fud (criteria), p2.fud (criteria). To work on another, call fudic_status { piece }.');
  });
});

/** SDD-87 §3.7, criterion 25: `project.errorPage`, in its four cases, in an app and in a library. */
describe('fudic_status: which error page the project paints with', () => {
  const dirs: { dispose(): void }[] = [];
  afterAll(() => dirs.forEach((d) => d.dispose()));
  // Every page links a layout (SDD-88); only the file's existence counts here.
  const PAGE = '<link rel="layout" href="./layouts/_layout.fud">\n<head><title>@data.status</title></head>\n';

  /** A workspace: libraries `ui` and `marketing`, linked under its node_modules, and `apps/admin` on `deps`. */
  function workspace(deps: readonly string[], files: Readonly<Record<string, string>> = {}): string {
    const dir = tempDir();
    dirs.push(dir);
    const all: Record<string, string> = {
      'libs/ui/package.json': JSON.stringify({ name: '@acme/ui' }),
      'libs/ui/fudic.json': '{ "kind": "lib", "prefix": "ui" }',
      'libs/marketing/package.json': JSON.stringify({ name: '@acme/marketing' }),
      'libs/marketing/fudic.json': '{ "kind": "lib", "prefix": "mk" }',
      'apps/admin/package.json': JSON.stringify({ name: '@acme/admin', dependencies: Object.fromEntries(deps.map((d) => [d, 'workspace:*'])) }),
      'apps/admin/fudic.json': '{ "kind": "app", "prefix": "adm" }',
      ...files,
    };
    for (const [path, text] of Object.entries(all)) {
      mkdirSync(join(dir.root, path, '..'), { recursive: true });
      writeFileSync(join(dir.root, path), text);
    }
    mkdirSync(join(dir.root, 'node_modules/@acme'), { recursive: true });
    symlinkSync(join(dir.root, 'libs/ui'), join(dir.root, 'node_modules/@acme/ui'), 'junction');
    symlinkSync(join(dir.root, 'libs/marketing'), join(dir.root, 'node_modules/@acme/marketing'), 'junction');
    return dir.root;
  }

  const errorPageOf = async (root: string): Promise<unknown> =>
    ((await statusOf(fakeProject(root), fakeChecks(root, []), new Session())).body['project'] as Record<string, unknown>)['errorPage'];

  it('an app with its own: own, and its file', async () => {
    const ws = workspace(['@acme/ui'], { 'apps/admin/src/routes/_error.fud': PAGE, 'libs/ui/src/_error.fud': PAGE });
    expect(await errorPageOf(join(ws, 'apps/admin'))).toEqual({ from: 'own', file: 'src/routes/_error.fud' });
  });

  it('an app without one: the package it comes from, and its file relative to the app', async () => {
    const ws = workspace(['@acme/ui'], { 'libs/ui/src/_error.fud': PAGE });
    expect(await errorPageOf(join(ws, 'apps/admin'))).toEqual({ from: '@acme/ui', file: '../../libs/ui/src/_error.fud' });
  });

  it('an app with two in its chain: ambiguous, and their packages', async () => {
    const ws = workspace(['@acme/ui', '@acme/marketing'], { 'libs/ui/src/_error.fud': PAGE, 'libs/marketing/src/_error.fud': PAGE });
    const page = (await errorPageOf(join(ws, 'apps/admin'))) as { from: string; libraries: string[] };
    expect(page.from).toBe('ambiguous');
    expect([...page.libraries].sort()).toEqual(['@acme/marketing', '@acme/ui']);
  });

  it('an app with none: none', async () => {
    expect(await errorPageOf(join(workspace(['@acme/ui']), 'apps/admin'))).toEqual({ from: 'none' });
  });

  it('a library: its own src/_error.fud, or none', async () => {
    const ws = workspace([], { 'libs/ui/src/_error.fud': PAGE });
    expect(await errorPageOf(join(ws, 'libs/ui'))).toEqual({ from: 'own', file: 'src/_error.fud' });
    expect(await errorPageOf(join(ws, 'libs/marketing'))).toEqual({ from: 'none' });
  });

  it('a workspace: no errorPage, it is no app', async () => {
    const ws = workspace(['@acme/ui'], { 'pnpm-workspace.yaml': '', 'libs/ui/src/_error.fud': PAGE });
    const checks = fakeChecks(ws, []);
    (checks as { folders: () => Promise<readonly string[]> }).folders = async () => [join(ws, 'apps/admin'), join(ws, 'libs/ui')];
    const project = (await statusOf(fakeProject(ws), checks, new Session())).body['project'];
    expect(project).not.toHaveProperty('errorPage');
  });
});
