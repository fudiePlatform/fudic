/**
 * The plan of a workbench: one generated page per criterion, mounting the component alone with
 * the props of its fixture, plus the steps each criterion runs. Pure: it takes the parsed
 * `.fudspec` and the EXECUTED fixture, and answers file contents; writing them is the session's.
 *
 * A page carries nothing of the workbench — no script, no style, no attribute. What the engine
 * observes goes in through the browser, into its own instance only.
 */

import { FUD0972, FUD0974, FUD1207, type FudDiagnostic } from '@fudic/diagnostics';
import { argText, normalizeTerm, type BlockKind, type Criterion, type SpecFile } from '@fudic/spec';
import type { Bench, CriterionNames, CriterionSetup } from '@fudic/vite';
import { BENCH_LAYOUT_FILE } from './bench-dir.js';
import { fixtureOf } from './access.js';
import { hostComponent } from './host.js';
import { caseShape, propAttrs, signalLiterals } from './mount-source.js';
import type { BenchTarget } from './target.js';

export interface PlannedStep {
  readonly block: BlockKind;
  /** The term, normalized to its file name. */
  readonly term: string;
  /** As written; `role:x/"n"` included, a string without its quotes. */
  readonly args: readonly string[];
  /** Offset of its term in the `.fudspec`: the line the shell points at. */
  readonly offset: number;
}

export interface PlannedCriterion {
  /** The criterion's slug. */
  readonly id: string;
  /** `/<tag>/<slug>`. */
  readonly route: string;
  /** CSS of the element its page mounts (the component, or its `Signal` host): what is photographed. */
  readonly mount: string;
  /** The name in `props <name>`. */
  readonly fixture: string | null;
  /** Offset of its `props` line in the `.fudspec`, when it has one. */
  readonly propsOffset?: number;
  /** Offset of its `criterion` keyword in the `.fudspec`; 0 for the bare card without one. */
  readonly offset: number;
  /** The file its steps are written in: the `.fudspec`, or the component on the bare card. */
  readonly spec: string;
  readonly steps: readonly PlannedStep[];
  /** A page's or a flow's: it runs on the app's Vite, with what its fixture lines name (SDD-82 §4.2). */
  readonly app?: AppCriterion;
  /** Present when the criterion cannot run: it ends in error without opening its page. */
  readonly error?: string;
  /** With `error`: the same cause, as a diagnostic with its code. */
  readonly problem?: FudDiagnostic;
}

/** What a page's or a flow's criterion runs with. */
export interface AppCriterion {
  /** The app's origin: `route` is opened on it. */
  readonly origin: string;
  readonly bench: Bench;
  /** The run's id: the criterion's cookie is `<run>.<tag>.<slug>`. */
  readonly run: string;
  readonly setup: CriterionSetup;
  readonly names: CriterionNames;
  /** A page's: what its real `paths()` lists, each entry as `path <value>` writes it (SDD-82 §3.7). */
  readonly paths?: () => Promise<readonly string[] | null>;
}

export interface BenchPlan {
  readonly criteria: readonly PlannedCriterion[];
  /** File name relative to the workbench folder → content. */
  readonly files: ReadonlyMap<string, string>;
  readonly diagnostics: readonly FudDiagnostic[];
}

export type ExecutedFixtures = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** A component fixture's services, executed: groups by name. */
export type ExecutedServices = Readonly<Record<string, readonly unknown[]>>;

export interface PlanInput {
  readonly target: BenchTarget;
  /** Ignored when `target.spec` is null: the component opens bare, on one card. */
  readonly spec: SpecFile;
  /** The executed fixture; empty without one. */
  readonly fixtures: ExecutedFixtures;
  /** Its `export const services`, executed: the groups a criterion's `services` line names. */
  readonly services?: ExecutedServices;
  /** The workbench folder, absolute: a `Signal` host page links its host from there. */
  readonly dir: string;
}

/** The one line that is not a step: it names the fixture entry the page mounts with. */
const PROPS = 'props';

/** The folder, relative to the project root, that holds one workbench per process. */
export const BENCH_FOLDER = 'node_modules/.fudic-bench';

/**
 * Where a process keeps its pages: inside the project, out of git and the watcher, and its own.
 * Keyed by process and not by tag: two workbenches on one component must not share a folder,
 * since each empties it when it starts and deletes it when it closes.
 */
export function benchDir(projectRoot: string, pid: number = process.pid): string {
  return `${projectRoot.replace(/\/+$/u, '')}/${BENCH_FOLDER}/${pid}`;
}

/** `routesDir` of the workbench's Vite, relative to the project root as the plugin reads it. */
export function benchRoutesDir(pid: number = process.pid): string {
  return `${BENCH_FOLDER}/${pid}/routes`;
}

/**
 * The component's bare page, `/<tag>`: no props, no steps. It is written before Vite starts, so
 * the plugin finds the component from its first look; and it cannot collide with a criterion,
 * whose pages live one level down, at `/<tag>/<slug>`.
 */
export function mountFiles(target: BenchTarget): ReadonlyMap<string, string> {
  return new Map([[`routes/${target.tag}.fud`, pageSource(target.tag, target.tag, bare(target), BARE_LAYOUT_HREF)]]);
}

export function planBench(input: PlanInput): BenchPlan {
  const { target } = input;
  const files = new Map(mountFiles(target));
  const diagnostics: FudDiagnostic[] = [];
  const planner = new Planner(target, input.fixtures, input.services ?? {}, input.dir, files, diagnostics);

  const criteria: PlannedCriterion[] = [];
  if (target.spec === null) {
    diagnostics.push(FUD0972({ file: target.component }));
    criteria.push(planner.plan(target.tag, null, [], 0));
  } else {
    for (const criterion of input.spec.criteria) {
      if (criterion.slug === undefined) continue;
      const { fixture, propsOffset, steps, lines } = readCriterion(criterion);
      const planned = planner.plan(criterion.slug.text, fixture, steps, criterion.keyword.start, lines.services);
      criteria.push(propsOffset === undefined ? planned : { ...planned, propsOffset });
    }
  }
  return { criteria, files, diagnostics };
}

/** The fixture lines of a page or a flow (SDD-82 §3.6): read by the bench, never run as terms. */
export interface FixtureLines {
  readonly data?: readonly string[];
  readonly answers?: readonly string[];
  readonly services?: string;
  readonly path?: string;
  readonly url?: string;
}

/** The lines of `given` that name the fixture or the URL; `url` elsewhere is the `then` term. */
const FIXTURE_LINES = new Set(['data', 'answers', 'services', 'path', 'url']);

/** `as <who>`: a step of the engine's own, in any block (SDD-82 §3.7). */
export const AS = 'as';

/** A criterion as the engine runs it: its fixture lines apart, its steps in order. */
export function readCriterion(criterion: Criterion): { fixture: string | null; propsOffset?: number; steps: PlannedStep[]; lines: FixtureLines } {
  let fixture: string | null = null;
  let propsOffset: number | undefined;
  const steps: PlannedStep[] = [];
  const lines: Record<string, string | readonly string[]> = {};
  for (const block of criterion.blocks) {
    for (const line of block.terms) {
      const args = line.args.map(argText);
      const name = line.name.text;
      if (name === PROPS) {
        fixture = args[0] ?? null;
        propsOffset = line.span.start;
      } else if (block.block === 'given' && FIXTURE_LINES.has(name)) {
        lines[name] = name === 'data' || name === 'answers' ? args : args[0]!;
      } else {
        steps.push({ block: block.block, term: normalizeTerm(name), args, offset: line.span.start });
      }
    }
  }
  return { fixture, ...(propsOffset !== undefined ? { propsOffset } : {}), steps, lines: lines as FixtureLines };
}

/** What a page mounts: the component (or its host), with the code and attributes of its props. */
export interface Mount {
  readonly href: string;
  readonly tag: string;
  readonly code: string;
  readonly attrs: string;
  /** What goes inside it, as children: the fixture's `$content`. */
  readonly content: string;
}

/** The component alone, without props. */
function bare(target: BenchTarget): Mount {
  return { href: target.component, tag: target.tag, code: '', attrs: '', content: '' };
}

/** The `href` of the bench layout from a component's bare page, `routes/<tag>.fud`. */
export const BARE_LAYOUT_HREF = `../${BENCH_LAYOUT_FILE}`;

/** The `href` of the bench layout from a criterion's or a case's page, `routes/<tag>/<id>.fud`. */
export const CASE_LAYOUT_HREF = `../../${BENCH_LAYOUT_FILE}`;

/**
 * A page of the bench: a route that links the bench layout (SDD-88), with the mounted component
 * as the only thing in its body.
 */
export function pageSource(tag: string, title: string, mount: Mount, layoutHref: string): string {
  return (
    `<link rel="layout" href="${layoutHref}">\n` +
    `<link rel="component" href="${mount.href}">\n` +
    mount.code +
    `<head>\n  <title>${tag} · ${title}</title>\n</head>\n` +
    `<${mount.tag}${mount.attrs}>${mount.content}</${mount.tag}>\n`
  );
}

/** Writes the page (and the host, when it needs one) of each criterion. */
class Planner {
  constructor(
    private readonly target: BenchTarget,
    private readonly fixtures: ExecutedFixtures,
    private readonly services: ExecutedServices,
    private readonly dir: string,
    private readonly files: Map<string, string>,
    private readonly diagnostics: FudDiagnostic[],
  ) {}

  /** `services`: the group the criterion's `services` line names, provided by a host around the component. */
  plan(id: string, fixture: string | null, steps: readonly PlannedStep[], offset: number, services?: string): PlannedCriterion {
    const spec = this.target.spec ?? this.target.component;
    const base = { id, route: `/${this.target.tag}/${id}`, mount: `body > ${this.target.tag}`, fixture, offset, spec, steps };
    const component = this.target.component;
    const missing = (what: string): PlannedCriterion => {
      const error = `the fixture has no ${what}`;
      return { ...base, error, problem: FUD1207({ reason: error }) };
    };
    if (fixture === null && services === undefined) {
      this.page(id, bare(this.target));
      return base;
    }
    if (services !== undefined && !Object.hasOwn(this.services, services)) return missing(`services "${services}"`);

    // Without `props`, a criterion with `services` mounts the component with none.
    const values = fixture === null ? {} : this.fixtures[fixture];
    const file = this.target.fixture;
    if (values === undefined || file === null) return missing(`entry "${fixture}"`);
    const specifier = file.replace(/\.ts$/u, '');
    // A criterion without `props` forwards nothing, so its name is never read.
    const name = fixture ?? '';
    const shape = caseShape(values);
    const { order, signals, content } = shape;

    if (signals.length === 0 && services === undefined) {
      const code =
        order.length === 0
          ? ''
          : `@code {\n  import fixtures from "${specifier}";\n` +
            `  const { ${order.join(', ')} } = ${fixtureOf(name)};\n}\n`;
      const attrs = propAttrs(order, (prop) => prop);
      this.page(id, { href: component, tag: this.target.tag, code, attrs, content });
      return base;
    }

    const seeded = signalLiterals(shape);
    if ('failed' in seeded) {
      const prop = seeded.failed;
      const problem = FUD0974({ file, fixture: name, prop });
      this.diagnostics.push(problem);
      return { ...base, error: `the initial value of signal prop "${prop}" is not a JSON literal`, problem };
    }
    // The component's tag in the host's: one Vite compiles the hosts of every open component.
    const hostTag = `bench-host-${this.target.tag}-${id}`;
    const hostFile = `components/${this.target.tag}/${hostTag}.fud`;
    this.files.set(
      hostFile,
      hostComponent({
        tag: hostTag,
        component,
        componentTag: this.target.tag,
        fixture: { specifier, name },
        signals: seeded.literals,
        forwarded: order.filter((prop) => !signals.includes(prop)),
        order,
        content,
        ...(services !== undefined ? { services: { group: services, count: this.services[services]!.length } } : {}),
      }),
    );
    this.page(id, { href: `${this.dir}/${hostFile}`, tag: hostTag, code: '', attrs: '', content: '' });
    return { ...base, mount: `body > ${hostTag}` };
  }

  private page(id: string, mount: Mount): void {
    this.files.set(`routes/${this.target.tag}/${id}.fud`, pageSource(this.target.tag, id, mount, CASE_LAYOUT_HREF));
  }
}
