/**
 * SDD-78, the bench's side of `fudic_render { engine: "browser" }` and of `fudic_look`: a case's
 * page with its props as literals, every case painted in one start of the project, and one
 * component rendered with a case and props on top. Without a browser: the project, the outline
 * and the fixture's execution are stand-ins; test/browser/paint.test.ts paints in Chrome.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FUD0971, FUD0973 } from '@fudic/diagnostics';
import type { CaseFiles } from '../src/paint.js';
import type { BenchTarget } from '../src/target.js';
import { slashes } from '../src/target.js';
import { fakeBrowser, fakePage, type FakeElement, type FakePage } from './helpers/fake-page.js';
import { PROJECT } from './helpers/bench.js';

const state = vi.hoisted(() => ({
  page: undefined as FakePage | undefined,
  dir: '',
  failure: undefined as { diagnostic: unknown } | undefined,
  started: [] as unknown[],
  closed: 0,
  outlines: [] as string[],
  executed: undefined as { fixtures: Map<string, unknown>; services?: Map<string, unknown>; diagnostics: unknown[] } | undefined,
}));

vi.mock('../src/project.js', () => ({
  startProject: async (input: unknown) => {
    state.started.push(input);
    if (state.failure !== undefined) return state.failure;
    return {
      // One fake page for every case: each case opens it anew, as a fresh page would be.
      browser: {
        ...fakeBrowser(state.page!),
        newPage: async () => {
          state.page!.closed = false;
          return state.page!;
        },
      },
      server: { origin: 'http://127.0.0.1:9' },
      dir: state.dir,
      close: async () => {
        state.closed += 1;
      },
    };
  },
}));

vi.mock('../src/outline.js', () => ({
  outlineOf: async (_page: unknown, selector: string) => {
    state.outlines.push(selector);
    return `- outline of ${selector}`;
  },
}));

vi.mock('../src/html.js', () => ({
  htmlOf: async (_page: unknown, selector: string) => `<html of ${selector}>`,
}));

vi.mock('../src/execute-fixtures.js', () => ({
  executeFixtures: async () => ({ services: new Map(), ...state.executed! }),
}));

const { casePage, casesOf, lookInBrowser, paintCases, renderInBrowser } = await import('../src/paint.js');

const TARGET: BenchTarget = {
  tag: 'app-card',
  component: '/p/src/components/app-card.fud',
  spec: null,
  fixture: '/p/src/components/app-card.fixture.ts',
  projectRoot: '/p',
};

/** A real component of the fixture project, with a fixture beside it, and one without. */
const BUMP = `${PROJECT}/src/components/app-bump.fud`;
const BUMP_FIXTURE = `${PROJECT}/src/components/app-bump.fixture.ts`;
const SLOTTED = `${PROJECT}/src/components/app-slotted.fud`;

beforeEach(() => {
  state.dir = slashes(mkdtempSync(join(tmpdir(), 'fudic-paint-')));
  state.page = fakePage();
  state.failure = undefined;
  state.started = [];
  state.closed = 0;
  state.outlines = [];
  state.executed = { fixtures: new Map(), diagnostics: [] };
});

afterEach(() => {
  rmSync(state.dir, { recursive: true, force: true });
});

describe('casePage: one case, its props as literals of the page', () => {
  it('each prop a const of its @code, passed as a property, $content as children', () => {
    const page = casePage(TARGET, 'case-0', { label: 'Save', count: 2, tags: ['a'], $content: '<b>x</b>' });
    expect(page).toEqual({ source: expect.any(String), mount: 'body > app-card' });
    const { source } = page as { source: string };
    // A route that links the bench layout (SDD-88), from `routes/<tag>/<id>.fud`.
    expect(source.startsWith('<link rel="layout" href="../../_bench-layout.fud">\n')).toBe(true);
    expect(source).toContain('<link rel="component" href="/p/src/components/app-card.fud">');
    expect(source).toContain('@code {\n  const label = "Save";\n  const count = 2;\n  const tags = ["a"];\n}\n');
    expect(source).toContain('<app-card .label=@label .count=@count .tags=@tags><b>x</b></app-card>');
    expect(source).toContain('<title>app-card · case-0</title>');
  });

  it('no props: no @code, the bare tag', () => {
    const { source } = casePage(TARGET, 'case-1', {}) as { source: string };
    expect(source).not.toContain('@code');
    expect(source).toContain('<app-card></app-card>');
  });

  it('with services, the page mounts a host that provides them, the component inside with the literals (finding 149)', () => {
    const page = casePage(TARGET, 'case-0', { label: 'Save', $content: '<b>x</b>' }, { group: 'one-cart', count: 2 }) as Required<CaseFiles>;
    expect(page.mount).toBe('body > bench-paint-app-card-case-0 >> app-card');
    expect(page.host.file).toBe('components/app-card/bench-paint-app-card-case-0.fud');
    expect(page.source).toContain('<link rel="component" href="../../components/app-card/bench-paint-app-card-case-0.fud">');
    expect(page.source).toContain('<bench-paint-app-card-case-0></bench-paint-app-card-case-0>');
    expect(page.host.source).toContain('import { services } from "/p/src/components/app-card.fixture";');
    expect(page.host.source).toContain('  const label = "Save";\n');
    expect(page.host.source).toContain('  provide(services["one-cart"][0].provide, services["one-cart"][0].use);\n');
    expect(page.host.source).toContain('  provide(services["one-cart"][1].provide, services["one-cart"][1].use);\n');
    expect(page.host.source).toContain('<app-card .label=@label><b>x</b></app-card>');
  });

  it('a value that does not come back the same from JSON names its prop', () => {
    expect(casePage(TARGET, 'case-0', { label: 'ok', onClick: () => undefined })).toEqual({ notJson: 'onClick' });
    expect(casePage(TARGET, 'case-0', { when: new Date(0) })).toEqual({ notJson: 'when' });
  });
});

describe('paintCases: every case on its page, in one start of the project', () => {
  it('pages for the JSON cases, the others named; one start, one close', async () => {
    const painted = await paintCases({
      target: TARGET,
      cases: [
        { name: 'primary', values: { label: 'Save' } },
        { name: 'fn', values: { onClick: () => undefined } },
        { name: 'empty', values: {} },
      ],
      shoot: false,
    });
    expect(painted).toEqual([
      { name: 'primary', outline: '- outline of body > app-card', html: '<html of body > app-card>', errors: [] },
      { name: 'fn', notJson: 'onClick' },
      { name: 'empty', outline: '- outline of body > app-card', html: '<html of body > app-card>', errors: [] },
    ]);
    expect(state.started).toEqual([{ root: '/p', targets: [TARGET], options: {} }]);
    expect(state.closed).toBe(1);
    // Two pages written, numbered by their place among the cases: the one with no JSON has none.
    expect(existsSync(`${state.dir}/routes/app-card/case-0.fud`)).toBe(true);
    expect(existsSync(`${state.dir}/routes/app-card/case-1.fud`)).toBe(false);
    expect(readFileSync(`${state.dir}/routes/app-card/case-2.fud`, 'utf8')).toContain('<app-card></app-card>');
    expect(existsSync(`${state.dir}/routes/app-card.fud`)).toBe(true);
    expect(state.page!.calls.filter((c) => c.startsWith('goto'))).toEqual([
      'goto http://127.0.0.1:9/app-card/case-0',
      'goto http://127.0.0.1:9/app-card/case-2',
    ]);
    expect(state.page!.calls.filter((c) => c === 'close')).toHaveLength(2);
    // Not asked to photograph: no screenshot.
    expect(state.page!.calls.some((c) => c.startsWith('screenshot'))).toBe(false);
  });

  it('a case with services: its host written beside its page, read and photographed inside it (finding 149)', async () => {
    state.page = fakePage(() => ({ png: Buffer.from('PNG') }));
    const painted = await paintCases({ target: TARGET, cases: [{ name: 'a', values: {}, services: { group: 'cart', count: 1 } }], shoot: true });
    const inside = 'body > bench-paint-app-card-case-0 >> app-card';
    expect(painted).toEqual([{ name: 'a', outline: `- outline of ${inside}`, html: `<html of ${inside}>`, png: Buffer.from('PNG'), errors: [] }]);
    expect(readFileSync(`${state.dir}/components/app-card/bench-paint-app-card-case-0.fud`, 'utf8')).toContain('provide(services.cart[0].provide');
    expect(state.page.calls).toContain(`screenshot ${inside}`);
  });

  it('select narrows the outline inside the host; the browser chosen reaches the project', async () => {
    await paintCases({ target: TARGET, cases: [{ name: 'a', values: {} }], select: 'button', shoot: false, browser: 'chrome' });
    expect(state.outlines).toEqual(['body > app-card >> button']);
    expect(state.started).toEqual([{ root: '/p', targets: [TARGET], options: { browser: 'chrome' } }]);
  });

  it('shoot: a png of the host, with the errors the page threw', async () => {
    state.page = fakePage(() => ({ png: Buffer.from('PNG') }));
    const page = state.page;
    const original = page.goto.bind(page);
    page.goto = async (url) => {
      const status = await original(url);
      page.fail('Boom\n    at x.js:1:1');
      return status;
    };
    const painted = await paintCases({ target: TARGET, cases: [{ name: 'a', values: {} }], shoot: true });
    expect(painted).toEqual([{ name: 'a', outline: '- outline of body > app-card', html: '<html of body > app-card>', png: Buffer.from('PNG'), errors: ['Boom'] }]);
    expect(state.page.calls).toContain('screenshot body > app-card');
  });

  it.each([
    ['no box', null],
    ['no width', { width: 0, height: 10 }],
    ['no height', { width: 10, height: 0 }],
  ] as const)('shoot, a host with %s: no png', async (_name, box) => {
    state.page = fakePage(() => ({ box } as FakeElement));
    const painted = await paintCases({ target: TARGET, cases: [{ name: 'a', values: {} }], shoot: true });
    expect(painted).toEqual([{ name: 'a', outline: '- outline of body > app-card', html: '<html of body > app-card>', errors: [] }]);
    expect(state.page.calls.some((c) => c.startsWith('screenshot'))).toBe(false);
  });

  it.each([
    [500, 'the page answered 500'],
    [404, 'the page answered 404'],
    [null, 'the page answered nothing'],
  ] as const)('a page that answers %s is an error, and the page is closed', async (status, error) => {
    state.page = fakePage(undefined, { status });
    const painted = await paintCases({ target: TARGET, cases: [{ name: 'a', values: {} }], shoot: true });
    expect(painted).toEqual([{ name: 'a', error }]);
    expect(state.page.calls).toContain('close');
    expect(state.outlines).toEqual([]);
  });

  it('a project that does not start is its failure', async () => {
    state.failure = { diagnostic: FUD0971({ file: 'x.fud' }) };
    expect(await paintCases({ target: TARGET, cases: [{ name: 'a', values: {} }], shoot: false })).toBe(state.failure);
    expect(state.closed).toBe(0);
  });
});

describe('casesOf: the fixture, executed', () => {
  it('no fixture: no cases, nothing executed', async () => {
    state.executed = undefined;
    expect(await casesOf({ ...TARGET, fixture: null })).toEqual({ cases: {}, services: {} });
  });

  it('the cases of its default export', async () => {
    const cases = { primary: { label: 'Save' } };
    state.executed = { fixtures: new Map([[TARGET.fixture!, cases]]), diagnostics: [] };
    expect(await casesOf(TARGET)).toEqual({ cases, services: {} });
  });

  it('and its groups of services, when it exports them', async () => {
    const services = { cart: [{ provide: 'cart', use: () => 1 }] };
    state.executed = { fixtures: new Map([[TARGET.fixture!, {}]]), services: new Map([[TARGET.fixture!, services]]), diagnostics: [] };
    expect(await casesOf(TARGET)).toEqual({ cases: {}, services });
  });

  it('a fixture that throws is its diagnostic', async () => {
    const diagnostic = FUD0973({ file: TARGET.fixture!, reason: 'boom' });
    state.executed = { fixtures: new Map(), diagnostics: [diagnostic] };
    expect(await casesOf(TARGET)).toEqual({ diagnostic });
  });
});

describe('renderInBrowser: one component, a case and props on top', () => {
  it('a file that is not a component is the failure of resolving it', async () => {
    const result = await renderInBrowser({ component: `${PROJECT}/fudic.json` });
    expect(result).toEqual({ diagnostic: expect.objectContaining({ code: 'FUD0970' }) });
    expect(state.started).toEqual([]);
  });

  it('a fixture that throws: threw, with its message', async () => {
    state.executed = { fixtures: new Map(), diagnostics: [FUD0973({ file: BUMP_FIXTURE, reason: 'boom' })] };
    const result = await renderInBrowser({ component: BUMP, case: 'diez' });
    expect(result).toEqual({ kind: 'threw', message: expect.stringContaining('boom') });
  });

  it('a case the fixture has not: no-case, with the ones it has', async () => {
    state.executed = { fixtures: new Map([[BUMP_FIXTURE, { diez: { value: 10 }, uno: { value: 1 } }]]), diagnostics: [] };
    expect(await renderInBrowser({ component: BUMP, case: 'cien' })).toEqual({ kind: 'no-case', cases: ['diez', 'uno'] });
    expect(state.started).toEqual([]);
  });

  it('the case with the props on top, under the case name; select and browser passed on', async () => {
    state.executed = { fixtures: new Map([[BUMP_FIXTURE, { diez: { value: 10, label: 'a' } }]]), diagnostics: [] };
    const result = await renderInBrowser({ component: BUMP, case: 'diez', props: { label: 'b' }, select: 'output', browser: 'chrome' });
    expect(result).toEqual({ kind: 'rendered', outline: '- outline of body > app-bump >> output', html: '<html of body > app-bump >> output>', png: Buffer.from('body > app-bump'), errors: [] });
    // Photographed: the host, whatever select narrowed the outline to.
    expect(state.page!.calls).toContain('screenshot body > app-bump');
    const page = readFileSync(`${state.dir}/routes/app-bump/case-0.fud`, 'utf8');
    expect(page).toContain('const value = 10;');
    expect(page).toContain('const label = "b";');
    expect(state.started).toEqual([expect.objectContaining({ options: { browser: 'chrome' } })]);
  });

  it('services: the group asked for, or the one named after the case, or the only one (finding 149)', async () => {
    const one = [{ provide: 'cart', use: () => 1 }];
    const pageOf = (): string => readFileSync(`${state.dir}/components/app-bump/bench-paint-app-bump-case-0.fud`, 'utf8');
    state.executed = { fixtures: new Map([[BUMP_FIXTURE, { diez: { value: 10 } }]]), services: new Map([[BUMP_FIXTURE, { guest: one, diez: one }]]), diagnostics: [] };
    expect(await renderInBrowser({ component: BUMP, case: 'diez', services: 'guest' })).toMatchObject({ kind: 'rendered' });
    expect(pageOf()).toContain('services.guest[0]');
    expect(await renderInBrowser({ component: BUMP, case: 'diez' })).toMatchObject({ kind: 'rendered' });
    expect(pageOf()).toContain('services.diez[0]');
    state.executed = { fixtures: new Map([[BUMP_FIXTURE, { diez: { value: 10 } }]]), services: new Map([[BUMP_FIXTURE, { guest: one }]]), diagnostics: [] };
    expect(await renderInBrowser({ component: BUMP, props: { value: 1 } })).toMatchObject({ kind: 'rendered' });
    expect(pageOf()).toContain('services.guest[0]');
  });

  it('services it cannot tell: no-services, with the groups there are, and nothing started', async () => {
    const one = [{ provide: 'cart', use: () => 1 }];
    state.executed = { fixtures: new Map([[BUMP_FIXTURE, { diez: { value: 10 } }]]), services: new Map([[BUMP_FIXTURE, { guest: one, member: one }]]), diagnostics: [] };
    expect(await renderInBrowser({ component: BUMP, case: 'diez', services: 'vip' })).toEqual({ kind: 'no-services', asked: 'vip', groups: ['guest', 'member'] });
    expect(await renderInBrowser({ component: BUMP, case: 'diez' })).toEqual({ kind: 'no-services', groups: ['guest', 'member'] });
    expect(state.started).toEqual([]);
  });

  it('no case and no fixture: the props alone', async () => {
    const result = await renderInBrowser({ component: SLOTTED, props: { title: 'x' } });
    expect(result).toEqual({ kind: 'rendered', outline: '- outline of body > app-slotted', html: '<html of body > app-slotted>', png: Buffer.from('body > app-slotted'), errors: [] });
    expect(readFileSync(`${state.dir}/routes/app-slotted/case-0.fud`, 'utf8')).toContain('const title = "x";');
  });

  it('no case and no props: the bare component', async () => {
    // A host with nothing to photograph: no shot, and the rest still comes back.
    state.page = fakePage(() => ({ box: null }) as FakeElement);
    const result = await renderInBrowser({ component: SLOTTED });
    expect(result).toEqual({ kind: 'rendered', outline: '- outline of body > app-slotted', html: '<html of body > app-slotted>', errors: [] });
  });

  it('a prop that is not JSON: not-json, naming it', async () => {
    expect(await renderInBrowser({ component: SLOTTED, props: { onClick: () => undefined } as Record<string, unknown> })).toEqual({
      kind: 'not-json',
      prop: 'onClick',
    });
  });

  it('a page that answers an error: threw, with what it answered', async () => {
    state.page = fakePage(undefined, { status: 500 });
    expect(await renderInBrowser({ component: SLOTTED })).toEqual({ kind: 'threw', message: 'the page answered 500' });
  });

  it('a project that does not start is its failure', async () => {
    state.failure = { diagnostic: FUD0971({ file: 'x.fud' }) };
    expect(await renderInBrowser({ component: SLOTTED })).toBe(state.failure);
  });
});

describe('lookInBrowser: each case with the group of services named after it (finding 149)', () => {
  const one = [{ provide: 'cart', use: () => 1 }];

  it('a case named after a group is painted with it; one that cannot tell is not painted, in the order asked', async () => {
    state.executed = {
      fixtures: new Map([[BUMP_FIXTURE, { guest: { value: 1 }, full: { value: 2 }, member: { value: 3 } }]]),
      services: new Map([[BUMP_FIXTURE, { guest: one, member: one }]]),
      diagnostics: [],
    };
    const looked = await lookInBrowser({ component: BUMP });
    expect(looked).toMatchObject({
      kind: 'looked',
      cases: ['guest', 'full', 'member'],
      painted: [{ name: 'guest', outline: expect.any(String) }, { name: 'full', groups: ['guest', 'member'] }, { name: 'member', outline: expect.any(String) }],
    });
    expect(readFileSync(`${state.dir}/components/app-bump/bench-paint-app-bump-case-1.fud`, 'utf8')).toContain('services.member[0]');
  });

  it('no case can tell: nothing is started', async () => {
    state.executed = { fixtures: new Map([[BUMP_FIXTURE, { full: { value: 2 } }]]), services: new Map([[BUMP_FIXTURE, { guest: one, member: one }]]), diagnostics: [] };
    expect(await lookInBrowser({ component: BUMP })).toEqual({ kind: 'looked', cases: ['full'], painted: [{ name: 'full', groups: ['guest', 'member'] }] });
    expect(state.started).toEqual([]);
  });
});
