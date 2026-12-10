/**
 * A component painted in the bench's browser for someone who wants to see it (SDD-78): one page
 * per case, mounted as a criterion's page is — same project start, same Vite, same browser —, and
 * from each its outline and a shot of the host. `fudic_render` with `engine: "browser"` paints one
 * case; `fudic_look` every case of the fixture.
 *
 * The values go into the page as literals, so they have to come back the same from JSON.
 */

import { servicesGroup } from '@fudic/spec';
import { firstLine, type BrowserChoice, type BrowserLike } from './browser.js';
import { writePlanFiles } from './bench-dir.js';
import { executeFixtures } from './execute-fixtures.js';
import { hostComponent, jsonLiteral } from './host.js';
import { caseShape, propAttrs } from './mount-source.js';
import { nodeTargetFs } from './open.js';
import { htmlOf } from './html.js';
import { outlineOf } from './outline.js';
import { CASE_LAYOUT_HREF, mountFiles, pageSource, type ExecutedFixtures, type ExecutedServices } from './pages.js';
import { startProject } from './project.js';
import { resolveTarget, type BenchTarget } from './target.js';
import { isFailure, type WorkbenchFailure } from './types.js';

/** A group of the fixture's services and how many it holds: a host provides each one. */
export interface PaintServices {
  readonly group: string;
  readonly count: number;
}

/** A case to paint: its name and its values, `$content` among them. */
export interface PaintCase {
  readonly name: string;
  readonly values: Readonly<Record<string, unknown>>;
  /** What an ancestor provides the component in the app, from its fixture's `services`. */
  readonly services?: PaintServices;
}

export type PaintedCase =
  | { readonly name: string; readonly outline: string; readonly html: string; readonly png?: Buffer; readonly errors: readonly string[] }
  /** A value that does not come back the same from JSON: it cannot be written into the page. */
  | { readonly name: string; readonly notJson: string }
  /** The page did not open: it answered an error status. */
  | { readonly name: string; readonly error: string };

/** A case `fudic_look` asked for: painted, or not, when its fixture has several groups of services and none is named after it (finding 149). */
export type LookedCase = PaintedCase | { readonly name: string; readonly groups: readonly string[] };

/** One case's files: its page, the host that provides its services when it has some, and where the component is in it. */
export interface CaseFiles {
  readonly source: string;
  readonly host?: { readonly file: string; readonly source: string };
  readonly mount: string;
}

/**
 * The page of one case, with each prop a literal of its `@code`. With `services`, the page
 * mounts a host that provides them, the component inside it with the same literals.
 */
export function casePage(
  target: BenchTarget,
  id: string,
  values: Readonly<Record<string, unknown>>,
  services?: PaintServices,
): CaseFiles | { notJson: string } {
  const shape = caseShape(values);
  const literals: { prop: string; literal: string }[] = [];
  for (const prop of shape.order) {
    const literal = jsonLiteral(shape.props[prop]);
    if (literal === undefined) return { notJson: prop };
    literals.push({ prop, literal });
  }
  if (services !== undefined) {
    const hostTag = `bench-paint-${target.tag}-${id}`;
    const file = `components/${target.tag}/${hostTag}.fud`;
    const source = hostComponent({
      tag: hostTag,
      component: target.component,
      componentTag: target.tag,
      // `services` comes from a fixture: there is one.
      fixture: { specifier: target.fixture!.replace(/\.ts$/u, ''), name: '' },
      signals: [],
      forwarded: [],
      literals,
      order: shape.order,
      content: shape.content,
      services,
    });
    const mount = { href: `../../${file}`, tag: hostTag, code: '', attrs: '', content: '' };
    return { source: pageSource(target.tag, id, mount, CASE_LAYOUT_HREF), host: { file, source }, mount: `body > ${hostTag} >> ${target.tag}` };
  }
  const consts = literals.map(({ prop, literal }) => `  const ${prop} = ${literal};\n`);
  const code = consts.length === 0 ? '' : `@code {\n${consts.join('')}}\n`;
  const attrs = propAttrs(shape.order, (prop) => prop);
  return {
    source: pageSource(target.tag, id, { href: target.component, tag: target.tag, code, attrs, content: shape.content }, CASE_LAYOUT_HREF),
    mount: `body > ${target.tag}`,
  };
}

export interface PaintInput {
  readonly target: BenchTarget;
  readonly cases: readonly PaintCase[];
  /** Narrows the outline: CSS, through shadow roots, inside the host. */
  readonly select?: string;
  /** Whether to photograph the host. */
  readonly shoot: boolean;
  readonly browser?: BrowserChoice;
}

/** Every case on its page, one after the other, in one start of the project. */
export async function paintCases(input: PaintInput): Promise<readonly PaintedCase[] | WorkbenchFailure> {
  const { target } = input;
  const project = await startProject({ root: target.projectRoot, targets: [target], options: input.browser !== undefined ? { browser: input.browser } : {} });
  if (isFailure(project)) return project;
  try {
    const files = new Map(mountFiles(target));
    const pages: { name: string; route?: string; mount?: string; notJson?: string }[] = [];
    for (const [index, one] of input.cases.entries()) {
      const id = `case-${index}`;
      const page = casePage(target, id, one.values, one.services);
      if ('notJson' in page) pages.push({ name: one.name, notJson: page.notJson });
      else {
        files.set(`routes/${target.tag}/${id}.fud`, page.source);
        if (page.host !== undefined) files.set(page.host.file, page.host.source);
        pages.push({ name: one.name, route: `/${target.tag}/${id}`, mount: page.mount });
      }
    }
    writePlanFiles(project.dir, target.tag, files);
    const painted: PaintedCase[] = [];
    for (const one of pages) {
      if (one.route === undefined) painted.push({ name: one.name, notJson: one.notJson! });
      else painted.push(await paintOne(project.browser, project.server.origin, one.name, one.route, one.mount!, input));
    }
    return painted;
  } finally {
    await project.close();
  }
}

async function paintOne(
  browser: BrowserLike,
  origin: string,
  name: string,
  route: string,
  host: string,
  input: PaintInput,
): Promise<PaintedCase> {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.onPageError((message) => errors.push(firstLine(message)));
  try {
    const status = await page.goto(origin + route);
    if (status === null || status >= 400) return { name, error: `the page answered ${status ?? 'nothing'}` };
    const selector = input.select === undefined ? host : `${host} >> ${input.select}`;
    const outline = await outlineOf(page.page, selector);
    const html = await htmlOf(page.page, selector);
    if (!input.shoot) return { name, outline, html, errors };
    const box = await page.locate(host).box();
    const png = box === null || box.width === 0 || box.height === 0 ? undefined : await page.locate(host).screenshot();
    return { name, outline, html, ...(png !== undefined ? { png } : {}), errors };
  } finally {
    await page.close();
  }
}

/** A component's fixture, executed — its cases and its groups of services —; empty without one, the cause when it threw. */
export async function casesOf(
  target: BenchTarget,
): Promise<{ readonly cases: ExecutedFixtures; readonly services: ExecutedServices } | WorkbenchFailure> {
  if (target.fixture === null) return { cases: {}, services: {} };
  const executed = await executeFixtures(target.projectRoot, [target.fixture]);
  const failed = executed.diagnostics[0];
  if (failed !== undefined) return { diagnostic: failed };
  return { cases: executed.fixtures.get(target.fixture)!, services: executed.services.get(target.fixture) ?? {} };
}

/** Why no group of services is provided: the one asked is not there, or several and none named. */
export interface NoServices {
  readonly asked?: string;
  readonly groups: readonly string[];
}

/** The group of `services` a paint of `caseName` provides, chosen as `servicesGroup` chooses it. */
function provided(services: ExecutedServices, caseName: string | undefined, asked?: string): { services?: PaintServices } | NoServices {
  const choice = servicesGroup(Object.keys(services), caseName, asked);
  if ('groups' in choice) return choice;
  return choice.group === undefined ? {} : { services: { group: choice.group, count: services[choice.group]!.length } };
}

export interface BrowserRenderInput {
  /** The component's `.fud`, absolute. */
  readonly component: string;
  readonly case?: string;
  readonly props?: Readonly<Record<string, unknown>>;
  /** The group of its fixture's `services` to provide it; without one, as `servicesGroup` chooses. */
  readonly services?: string;
  readonly select?: string;
  readonly browser?: BrowserChoice;
}

export type BrowserRender =
  | { readonly kind: 'rendered'; readonly outline: string; readonly html: string; readonly png?: Buffer; readonly errors: readonly string[] }
  | { readonly kind: 'no-case'; readonly cases: readonly string[] }
  | ({ readonly kind: 'no-services' } & NoServices)
  | { readonly kind: 'not-json'; readonly prop: string }
  | { readonly kind: 'threw'; readonly message: string }
  | WorkbenchFailure;

/** One component, with a case of its fixture and props on top, in the bench's browser. */
export async function renderInBrowser(input: BrowserRenderInput): Promise<BrowserRender> {
  const target = resolveTarget(input.component, nodeTargetFs);
  if (isFailure(target)) return target;
  const fixture = await casesOf(target);
  if (isFailure(fixture)) return { kind: 'threw', message: fixture.diagnostic.message };
  if (input.case !== undefined && !(input.case in fixture.cases)) return { kind: 'no-case', cases: Object.keys(fixture.cases) };
  const chosen = provided(fixture.services, input.case, input.services);
  if ('groups' in chosen) return { kind: 'no-services', ...chosen };
  const values = { ...(input.case === undefined ? {} : fixture.cases[input.case]), ...input.props };
  const painted = await paintCases({
    target,
    cases: [{ name: input.case ?? 'props', values, ...chosen }],
    shoot: true,
    ...(input.select !== undefined ? { select: input.select } : {}),
    ...(input.browser !== undefined ? { browser: input.browser } : {}),
  });
  if (isFailure(painted)) return painted;
  const one = painted[0]!;
  if ('notJson' in one) return { kind: 'not-json', prop: one.notJson };
  if ('error' in one) return { kind: 'threw', message: one.error };
  return { kind: 'rendered', outline: one.outline, html: one.html, ...(one.png !== undefined ? { png: one.png } : {}), errors: one.errors };
}


export interface BrowserLookInput {
  /** The component's `.fud`, absolute. */
  readonly component: string;
  /** Only these cases; every case of the fixture without them. */
  readonly cases?: readonly string[];
  readonly browser?: BrowserChoice;
}

export type BrowserLook =
  /** `cases`: every case of the fixture, in its order; `painted`: those asked, with their shots. */
  | { readonly kind: 'looked'; readonly cases: readonly string[]; readonly painted: readonly LookedCase[] }
  | { readonly kind: 'no-fixture' }
  | { readonly kind: 'no-cases' }
  | { readonly kind: 'no-case'; readonly name: string; readonly cases: readonly string[] }
  | { readonly kind: 'threw'; readonly message: string }
  | WorkbenchFailure;

/** Every case of a component's fixture, photographed in the bench's browser (SDD-78 §4.4). */
export async function lookInBrowser(input: BrowserLookInput): Promise<BrowserLook> {
  const target = resolveTarget(input.component, nodeTargetFs);
  if (isFailure(target)) return target;
  if (target.fixture === null) return { kind: 'no-fixture' };
  const fixture = await casesOf(target);
  if (isFailure(fixture)) return { kind: 'threw', message: fixture.diagnostic.message };
  const cases = Object.keys(fixture.cases);
  if (cases.length === 0) return { kind: 'no-cases' };
  const unknown = input.cases?.find((name) => !cases.includes(name));
  if (unknown !== undefined) return { kind: 'no-case', name: unknown, cases };
  // Each case with the group named after it, or the only one: a case that cannot tell is not painted.
  const asked = (input.cases ?? cases).map((name) => ({ name, chosen: provided(fixture.services, name) }));
  const paintable = asked.flatMap(({ name, chosen }) => ('groups' in chosen ? [] : [{ name, values: fixture.cases[name]!, ...chosen }]));
  const painted =
    paintable.length === 0
      ? []
      : await paintCases({ target, cases: paintable, shoot: true, ...(input.browser !== undefined ? { browser: input.browser } : {}) });
  if (isFailure(painted)) return painted;
  const byName = new Map(painted.map((one) => [one.name, one]));
  return {
    kind: 'looked',
    cases,
    painted: asked.map(({ name, chosen }): LookedCase => ('groups' in chosen ? { name, groups: chosen.groups } : byName.get(name)!)),
  };
}
