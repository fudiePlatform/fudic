/**
 * The route chunk wrapper (SDD-20 §3.4) — the heart of the plugin↔transport
 * integration. The compiler emits `page($w, data, io)`; the runtime wants
 * `render(ctx) => ReadableStream`. This generates the module that unites them, and since
 * SDD-95 §4.8 it holds only what is THIS route's: its constants, and how it resolves its data.
 * Everything that is the same for every route — the request's `io`, the links to the other
 * locales, the stream — is `renderRoute`'s, in `@fudic/ssr`.
 *
 * TWO variants of the same source, because the two callers are not the same:
 *
 *  - **edge** (`withLoad`): dev, preview and prerender. It runs the `load` of the route's
 *    `.fudapi` in process, and exports `data(ctx)` so the generated endpoint can reuse it and
 *    `paths()` so the build can enumerate.
 *  - **linked** (the Service Worker): NO `load`. Server code never ships to the
 *    client; the SW gets `ctx.data` already resolved from the data endpoint (§4.5).
 *
 * Pure text generation: the parsed facts are INJECTED so this stays testable and
 * compiler-free (DIP).
 */

import type { FramesShape } from '@fudic/api';
import type { PageAnalysis } from './analyze.js';
import type { RuntimeEntries } from './constants.js';
import { withLocale } from './i18n.js';

export interface RenderChunkOptions {
  /** Import specifier for the page module's `page($w, data, io)`. */
  readonly pageModule: string;
  /**
   * Linked variant of a route that resolves something: the types of its `load` as JSON, or
   * `null` when it resolves only `layout` (SDD-70 §3.7). Absent when it resolves nothing.
   */
  readonly frames?: FramesShape | null;
  /**
   * Dev's edge: the request's root container gets the services of the workbench's criterion,
   * when the request carries one (SDD-82 §4.2).
   */
  readonly bench?: boolean;
  /** Edge variant: resolve data in process. Off for the linked (SW) variant. */
  readonly withLoad: boolean;
  /**
   * Whether any component this route reaches injects or provides (SDD-38 §4.7).
   *
   * It decides whether the request opens a container tree at all. A route without a single
   * DI call imports nothing of the injector and publishes no map — «a route without `inject`
   * does not download a line of DI» is enforced here, where the import is written.
   */
  readonly hasDi?: boolean;
  /**
   * The route's `.fudapi` (SDD-60 §4.4): `load`, `paths` and `layout` are the pieces of
   * `fudic:<id>`, read from the registry once the generated root has loaded the
   * implementations. Absent when the route links none, and then it has none of the three.
   */
  readonly api?: {
    readonly id: string;
    /** It declares `load`: the edge resolves the data in process. */
    readonly load: boolean;
    /** It declares `paths`: the wrapper re-exports it so the build can enumerate. */
    readonly paths: boolean;
    /**
     * It declares `layout` — the layout props of this render (SDD-40 §3.2). Edge variant only,
     * like `load`: the Service Worker receives the resolved props by the same cable it
     * receives `data` (§4.5).
     */
    readonly layout: boolean;
    /** The id of the server root, whose `ready` the wrapper awaits. */
    readonly root: string;
    /** Dev: a `load` nobody implemented says so in its 404. */
    readonly dev: boolean;
    /** The locale the route is compiled for: its root and its contract are that locale's. */
    readonly locale?: string;
  };
  /**
   * The URLs of the two main-thread entries, which the page writes into its `<head>`
   * (BUG-31 §T1): `boot` registers the Service Worker and rides every page, `main` is the
   * hydration runtime and rides only a page that hydrates.
   *
   * They are assembled by the CALLER and not by the compiler, and that is the package
   * boundary doing its job: the compiler decides WHETHER a page loads the runtime and where
   * the tag goes — facts about the page — while where the file lives is a fact about the
   * build. The caller is also what makes dev work: in a build these carry `BUILD_TOKEN` and
   * the plugin substitutes it, in dev they are the dev server's two stable URLs.
   */
  readonly runtime?: RuntimeEntries;
  /**
   * The bytes each chunk of the page stream holds (SDD-70 §3.9): the route's `buffer`. Absent,
   * the writer keeps its own default, `STREAM_BUFFER`.
   */
  readonly buffer?: number;
  /**
   * The locales of a page compiled for one of two or more (SDD-58 §4.7): its head carries its
   * own `<link rel="canonical">`, a `<link rel="alternate" hreflang>` per locale and `x-default`,
   * which `renderRoute` composes per request from this.
   */
  readonly alternates?: {
    readonly locale: string;
    readonly locales: readonly string[];
    readonly base: string;
    readonly site?: string;
    readonly root?: string;
  };
}

/** Generate the route chunk module text. */
export function emitRenderChunk(options: RenderChunkOptions): string {
  const spec = JSON.stringify(options.pageModule);
  const api = options.api;
  const edgeLoad = options.withLoad && api?.load === true;
  // The layout resolver, on the same terms as `load`: in process on the edge, never in the
  // Service Worker. It is imported under another name because `layout` is what the PAGE
  // module calls its own composition function, and one file should not hold two.
  const edgeLayout = options.withLoad && api?.layout === true;
  const edgePaths = options.withLoad && api?.paths === true;

  const lines: string[] = [];
  const hasDi = options.hasDi === true;
  // `load` and `layout` run as part of the request (SDD-56 §4.6): inside `withRequest`, so
  // `inject()` and `publish()` find this request's container, and through the server halves
  // of their chains. Their `ctx` is a `ServerContext` (§4.16).
  const http = edgeLoad || edgeLayout;
  // The request's root, with the services of a criterion of the workbench in it (SDD-82 §4.2).
  const bench = options.bench === true && (hasDi || http);
  const ssr = ['renderRoute', ...(hasDi || http ? ['iocRoot'] : []), ...(bench ? ['benchRoot as $benchRoot'] : [])];
  lines.push(`import { page } from ${spec};`);
  lines.push(`import { ${ssr.join(', ')} } from "@fudic/ssr";`);
  const root = (request: string): string => (bench ? `$benchRoot(iocRoot(), ${request})` : 'iocRoot()');
  if (http) lines.push('import { markPrivate, pageContext, withRequest } from "@fudic/http/server";');
  // The frames of the data endpoint (SDD-70 §3.7), written on the edge.
  if (http) lines.push('import { writeFrames } from "@fudic/http/wire/frames";');
  const pieces = [
    ...(edgeLoad ? ['load as $load'] : []),
    ...(edgeLayout ? ['layout as $layout'] : []),
    ...(edgePaths ? ['paths as $paths'] : []),
  ];
  if (api !== undefined && pieces.length > 0) {
    // The pieces of the route's contract, and the root that fills them (SDD-60 §4.4).
    const tagged = (id: string): string => (api.locale === undefined ? id : withLocale(id, api.locale));
    lines.push(`import { ready as $ready } from ${JSON.stringify(tagged(api.root))};`);
    lines.push(`import { ${pieces.join(', ')} } from ${JSON.stringify(tagged(`fudic:${api.id}`))};`);
    lines.push('import { implementation as $impl, runLoad as $runLoad, markFields as $markFields } from "@fudic/http/contract/server";');
    // What a host that starts before its first request waits for: a Worker, whose start does not
    // count as the CPU of a request.
    lines.push('export { $ready as ready };');
    lines.push('');
    // The same names the rest of this module reads, on the registry. Each one waits for the
    // implementations: a duplicate or a wrong folder fails here, with its own message.
    if (edgeLayout) {
      lines.push('async function layoutProps(ctx, data) {', '  await $ready;', '  return $impl($layout)(ctx, data);', '}');
    }
    if (edgePaths) {
      // Re-exported so the build can enumerate the param space at prerender time.
      lines.push('export async function paths() {', '  await $ready;', '  return $impl($paths)();', '}');
    }
  }
  lines.push('');
  const loadCall = `$ready.then(() => $runLoad($load, $ctx, ${String(api?.dev === true)}, ${String(options.bench === true)}))`;
  // The two main-thread entries, by URL (BUG-31 §T1).
  const runtime = options.runtime ?? { boot: '', main: '', pieces: [], inline: '' };
  lines.push(`const RUNTIME = ${JSON.stringify(runtime)};`);
  if (options.alternates !== undefined) lines.push(`const $ALT = ${JSON.stringify(options.alternates)};`);
  lines.push('');

  // The data endpoint: ONE response carrying both halves (§3.3). It exists whenever the route
  // resolves anything for a render — `load`, `layout`, or both — because the Service Worker
  // executes neither and has no other way to be handed them.
  //
  // It answers with frames (SDD-70 §3.7): `load` and `layout` are awaited first — what they
  // throw is the endpoint's status — and then the stream carries what they resolved, and each
  // `later` field as it settles.
  if (http) {
    lines.push('export async function data(ctx) {');
    lines.push(`  const $root = ${root('ctx.request')};`);
    lines.push('  const $ctx = pageContext(ctx);');
    lines.push('  return withRequest($root, async () => {');
    lines.push(`    const data = ${edgeLoad ? `await ${loadCall}` : '{}'};`);
    lines.push(`    return writeFrames(${edgeLoad ? '$load.spec' : '{}'}, data${edgeLayout ? ', await layoutProps($ctx, data)' : ''});`);
    // What read the session goes out private, also when it threw (SDD-69 §3.2).
    lines.push('  }).finally(() => markPrivate($ctx.response));');
    lines.push('}');
    lines.push('');
  }
  // The Service Worker's half of the same endpoint: the types of this route's `load`, as JSON,
  // which the worker reads the frames with. Data and not an import: the worker never loads a
  // module of the `.fudapi` (§4.5). `null` for a route whose `.fudapi` resolves only `layout`.
  if (!options.withLoad && options.frames !== undefined) {
    lines.push(`export const dataShape = ${JSON.stringify(options.frames)};`);
    lines.push('');
  }

  lines.push('const ROUTE = {');
  lines.push('  page,');
  lines.push('  runtime: RUNTIME,');
  lines.push(`  alternates: ${options.alternates !== undefined ? '$ALT' : 'undefined'},`);
  if (options.buffer !== undefined) lines.push(`  buffer: ${options.buffer},`);
  // ONE container per request, opened before `load` and handed to the page: what `load`
  // injects and what the components inject have to be the same instances, or a `@Service`
  // would be built twice for one response.
  if (hasDi || http) lines.push(`  root: (ctx) => ${root('ctx.request')},`);
  if (hasDi) lines.push('  ioc: true,');
  if (http) writeResolve(lines, edgeLoad, edgeLayout, loadCall);
  lines.push('};');
  lines.push('');
  lines.push('export function render(ctx) {');
  lines.push('  return renderRoute(ROUTE, ctx);');
  lines.push('}');
  lines.push('');
  return lines.join('\n');
}

/**
 * How the edge resolves `data` and the layout props of a render: `load` and `layout` in one
 * block, so that what read the session goes out private, also when it threw (SDD-69 §3.2).
 *
 * `ctx.data` and `ctx.layout` first: the Service Worker was handed both already resolved, and
 * running the resolvers there is not a fallback, it is impossible. The layout resolver runs AFTER
 * `load`, with what it resolved in hand (§4.2), and with the bare `ctx` (BUG-44). An `html` field
 * of the contract reaches `@raw` marked (hallazgo 40); the wire stays text.
 */
function writeResolve(lines: string[], edgeLoad: boolean, edgeLayout: boolean, loadCall: string): void {
  lines.push('  async resolve(ctx, $root) {');
  lines.push('    const $ctx = pageContext(ctx);');
  lines.push('    const [data, layout] = await (async () => {');
  lines.push(
    edgeLoad
      ? `      const data = ctx.data !== undefined ? ctx.data : await withRequest($root, () => ${loadCall});`
      : '      const data = ctx.data !== undefined ? ctx.data : {};',
  );
  lines.push(
    edgeLayout
      ? '      const layout = ctx.layout !== undefined ? ctx.layout : await withRequest($root, () => layoutProps($ctx, data));'
      : '      const layout = ctx.layout;',
  );
  lines.push('      return [data, layout];');
  lines.push('    })().finally(() => markPrivate($ctx.response));');
  lines.push(`    return [${edgeLoad ? '$markFields($load.spec.fields, data)' : 'data'}, layout];`);
  lines.push('  },');
}

/**
 * The `api` of a route's wrapper (SDD-60 §4.4), from what discovery read of the `.fudapi` it
 * links; `{}` when it links none.
 */
export function routeApi(
  rb: { readonly analysis: PageAnalysis; readonly locale?: string },
  root: string,
  dev: boolean,
): Pick<RenderChunkOptions, 'api'> {
  const { analysis } = rb;
  if (analysis.api === undefined) return {};
  return {
    api: {
      id: analysis.api,
      load: analysis.hasLoad,
      paths: analysis.hasPaths,
      layout: analysis.hasLayout,
      root,
      dev,
      ...(rb.locale !== undefined ? { locale: rb.locale } : {}),
    },
  };
}
