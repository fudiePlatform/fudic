/**
 * Shared helpers for the emit tests. Wires the REAL pipeline (SDD-05 parse + SDD-06/08
 * constructs + SDD-10 structure) exactly like the emit's own entry points do, so the
 * AST the emitters receive is authentic — never hand-forged.
 */
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import type { PageRender } from '@fudic/ssr';
import {
  emitComponentModule,
  emitLayoutModule,
  emitRouteModule,
  type DocumentGraph,
  type EmitOptions,
} from '../../src/emit/index.js';
import {
  parseDocument,
  type AtConstructParser,
} from '../../src/html/index.js';
import { parseControl } from '../../src/control/index.js';
import { parseCodeBlock } from '../../src/code/index.js';
import {
  structureDocument,
  type StructuredDocument,
} from '../../src/document/index.js';
import type { ResolveIo } from '../../src/emit/index.js';
import type { Prop, Reactive } from '../../src/emit/oxc-code.js';
import { drain, pageFn, pageIo, type PageFn } from './_render.js';

export {
  componentHtml,
  drain,
  evalLeafModule,
  evalModule,
  evalPage,
  serverRenders,
  componentModules,
  pageFn,
  pageIo,
  runPage,
  shadowOf,
  ssrIo,
  type ComponentExports,
  type PageFn,
  type PageRun,
  type ServerRender,
  type TestIo,
} from './_render.js';

const constructs: AtConstructParser = { parseControl, parseCodeBlock };

/** Parse a `.fud` source to its structured document (same path the emit uses). */
export function parse(source: string): StructuredDocument {
  return structureDocument(source, parseDocument(source, { atConstructs: constructs }).value).value;
}

const here = dirname(fileURLToPath(import.meta.url));
export const fixturesDir = resolve(here, '../../fixtures');

/**
 * The SDD-21 fixtures (layouts and routes) live under `test/`, NOT in `fixtures/`: that
 * directory doubles as the routes dir of the `@fudic/vite` tests, which scan it recursively
 * and treat every page-shaped file as a route. A layout is not a route (SDD-21 §4.7), and a
 * monolithic comparison page is not one either.
 */
export const layoutFixturesDir = resolve(here, '../fixtures');

/** Read a fixture `.fud` by file name. */
export function fixture(name: string): string {
  return readFileSync(join(fixturesDir, name), 'utf8');
}

/** Read an SDD-21 fixture `.fud` (layout / route) by file name. */
export function layoutFixture(name: string): string {
  return readFileSync(join(layoutFixturesDir, name), 'utf8');
}

/** Filesystem-backed IO pointed at the fixtures dir, for `resolveComponents`. */
export const fixtureIo: ResolveIo = {
  read: (p) => readFileSync(p, 'utf8'),
  resolve: (from, href) => resolve(dirname(from), href),
};

/** Build an in-memory IO from a map of absolute-ish paths to source. */
export function memoryIo(files: Record<string, string>): ResolveIo {
  return {
    read: (p) => {
      const src = files[p];
      if (src === undefined) throw new Error(`no in-memory file: ${p}`);
      return src;
    },
    // A flat, POSIX-style join is enough for the in-memory graphs used in tests.
    resolve: (from, href) => {
      const base = from.slice(0, from.lastIndexOf('/') + 1);
      return normalize(base + href);
    },
  };
}

function normalize(path: string): string {
  const out: string[] = [];
  for (const seg of path.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return '/' + out.join('/');
}

/**
 * The smallest layout (SDD-88): a document that renders the route's head and body and adds
 * nothing. A test about something other than the layout links it, so the `<body>` it paints is
 * the route's markup and nothing else.
 */
export const BARE_LAYOUT =
  '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

/** Where {@link withLayout} puts {@link BARE_LAYOUT}, and the `href` a route at the root links. */
export const BARE_LAYOUT_PATH = '/_layout.fud';

/** The first line of a route at the root that links {@link BARE_LAYOUT}. */
export const LINK_LAYOUT = '<link rel="layout" href="./_layout.fud">\n';

/** `files` plus {@link BARE_LAYOUT} at {@link BARE_LAYOUT_PATH}, for `memoryIo`. */
export function withLayout(files: Record<string, string>, layout: string = BARE_LAYOUT): Record<string, string> {
  return { [BARE_LAYOUT_PATH]: layout, ...files };
}

/**
 * Emit every module of a route's graph (its layout and its components) to a temp dir, import
 * the route's `page($w, data, io, $ioc, $props)` and hand it back callable as the tests call it
 * (`page(data, io)`, rendered through the real `renderRoute`). It has to go through the
 * filesystem: the page module imports its layout and its components by specifier. Every page
 * links a layout since SDD-88: resolve it with `resolveDocument`, and give it a layout
 * ({@link BARE_LAYOUT} when the test is not about one).
 *
 * `options` go to EVERY module and not just the page, because a component renders its
 * children's hosts and those hosts carry the adopted list too (SDD-42 §4.1). Emitting the
 * page with a project guide and its components without one would produce a document whose
 * two halves disagree, which is a state the build cannot reach.
 */
export async function pageModuleOf(
  graph: DocumentGraph,
  options: EmitOptions = {},
): Promise<PageFn> {
  const dir = mkdtempSync(join(tmpdir(), 'fudic-emit-'));
  mkdirSync(dir, { recursive: true });
  for (const comp of graph.components.values()) {
    writeFileSync(join(dir, `${comp.tag}.mjs`), emitComponentModule(graph, comp, options), 'utf8');
  }
  if (graph.layouts.length === 0) throw new Error(`${graph.entryPath} links no layout: every page links one (SDD-88)`);
  for (const layout of graph.layouts) {
    const stem = (layout.path.split(/[\\/]/u).pop() ?? layout.path).replace(/\.[^.]+$/u, '');
    writeFileSync(join(dir, `${stem}.mjs`), emitLayoutModule(graph, layout, options), 'utf8');
  }
  writeFileSync(join(dir, 'home.mjs'), emitRouteModule(graph, options), 'utf8');
  const mod = (await import(pathToFileURL(join(dir, 'home.mjs')).href)) as { page: PageRender };
  return pageFn(mod.page);
}

export async function renderPageHtml(graph: DocumentGraph, data: unknown): Promise<string> {
  const page = await pageModuleOf(graph);
  return drain(page(data, pageIo()));
}

/**
 * The props without their span, for a `toEqual` whose subject is the CHANNEL and the `?`.
 *
 * `Prop.at` arrived with SDD-40, where a diagnostic needs somewhere to land. A suite that
 * asks what `props<T>()` declared should not have to spell out four offsets to say that a
 * prop crosses by value — and it should not fall back to `toMatchObject` either, because an
 * absent `channel` is exactly what half of those assertions are about.
 */
export function bareProps(props: readonly Prop[]): readonly Omit<Prop, 'at'>[] {
  return props.map(({ at: _at, ...rest }) => rest);
}

/**
 * The reactives without their offsets, for a `toEqual` whose subject is the name, the
 * initial and the kind. The same bargain `bareProps` makes, and for the same reason.
 */
export function bareSignals(
  signals: readonly Reactive[],
): readonly Omit<Reactive, 'arg' | 'at' | 'span'>[] {
  return signals.map(({ arg: _arg, at: _at, span: _span, ...rest }) => rest);
}
