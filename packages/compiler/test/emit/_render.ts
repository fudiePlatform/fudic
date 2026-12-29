/**
 * Running what the server emit writes: a page or a layout into a request's writer, through the
 * real `@fudic/ssr`, and a component module evaluated with its `@fudic/ssr` bindings handed in.
 */

import * as forms from '@fudic/forms';
import * as ssr from '@fudic/ssr';
import {
  htmlWriter,
  renderRoute,
  startTag,
  type AlternatesInfo,
  type HtmlWriter,
  type PageRender,
  type RuntimeInfo,
  type StartTag,
} from '@fudic/ssr';
import {
  emitComponentModule,
  emitLayoutModule,
  emitRouteModule,
  type ComponentGraph,
  type DocumentGraph,
  type EmitOptions,
} from '../../src/emit/index.js';

/**
 * What a test hands a page for its request: the `io` the route wrapper builds from it, plus a
 * hook that receives the writer, so the test can read the state the render collected.
 */
export interface TestIo {
  readonly nonce?: string;
  readonly runtime?: RuntimeInfo;
  readonly alternates?: AlternatesInfo;
  readonly onError?: (error: unknown) => void;
  readonly url?: URL;
  /** The bytes each chunk holds; the route's default (`STREAM_BUFFER`) when absent. */
  readonly buffer?: number;
  readonly capture?: (w: HtmlWriter) => void;
}

/** A page's render: its stream, and the same bytes as an async sequence of decoded chunks. */
export interface PageRun extends AsyncIterable<string> {
  readonly stream: ReadableStream<Uint8Array>;
}

/** An emitted `page($w, data, io, $ioc, $props)` called the way the tests call it. */
export type PageFn = (data: unknown, io?: TestIo, ioc?: unknown, props?: unknown) => PageRun;

/** The stream's chunks, decoded one by one, as an async sequence. */
async function* decoded(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  for (let step = await reader.read(); !step.done; step = await reader.read()) {
    yield decoder.decode(step.value, { stream: true });
  }
}

/** A page run through `renderRoute`, as the route wrapper runs it, with `data`, `ioc` and `props` as given. */
export function runPage(page: PageRender, data: unknown, io: TestIo = {}, ioc?: unknown, props?: unknown): PageRun {
  const stream = renderRoute(
    {
      page: (w, _data, pageIo) => {
        io.capture?.(w);
        return page(w, data, pageIo, ioc, props);
      },
      runtime: io.runtime,
      alternates: io.alternates,
      ...(io.buffer === undefined ? {} : { buffer: io.buffer }),
    },
    {
      url: io.url ?? new URL('http://localhost/'),
      nonce: io.nonce ?? '',
      ...(io.onError === undefined ? {} : { onError: io.onError }),
    },
  );
  return { stream, [Symbol.asyncIterator]: () => decoded(stream) };
}

/** A page as the tests call it. */
export function pageFn(page: PageRender): PageFn {
  return (data, io, ioc, props) => runPage(page, data, io, ioc, props);
}

/** The whole document a render streams. */
export async function drain(pieces: AsyncIterable<string> | Iterable<string>): Promise<string> {
  let html = '';
  for await (const piece of pieces) html += piece;
  return html;
}

/** A request's `io` with no nonce and no runtime. */
export function pageIo(over: TestIo = {}): TestIo {
  return { nonce: '', ...over };
}

/**
 * A request's `io` that keeps the writer, so a test can read the hydration state the render
 * collected (`writer().hydrationState()`).
 */
export function ssrIo(over: TestIo = {}): { io: TestIo; writer: () => HtmlWriter } {
  let built: HtmlWriter | undefined;
  return {
    io: { nonce: '', ...over, capture: (w) => (built = w) },
    writer: () => built!,
  };
}

/** A component's server render, as the emitted module exports it. */
export type ServerRender = (w: HtmlWriter, host: StartTag, props: unknown, ioc?: unknown) => void;

/** The import of a child component's render. */
export const IMPORT_RENDER = /^import \{ render as (\w+) \} from '\.\/([a-z0-9-]+)\.mjs';$/gmu;

/** Every named import of a module: `import { a, b as c } from 'x';`. */
const IMPORT = /^import \{ ([^}]+) \} from ['"]([^'"]+)['"];?$/gmu;

/** What a component module exports that another module imports: its render, and its css. */
export interface ComponentExports {
  readonly render: ServerRender;
  readonly css: string;
}

/**
 * Evaluate an emitted module with its imports stripped and their bindings handed in, so what
 * runs is the module itself, unmodified: `@fudic/ssr` and `@fudic/forms` are the real ones, a component's `render`,
 * `tag` and `css` come from `components` by its tag (a bare render has no css), and any other
 * name from `bindings`, by the name the module uses.
 */
export function evalModule(
  source: string,
  exports: readonly string[],
  components: ReadonlyMap<string, ServerRender | ComponentExports> = new Map(),
  bindings: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  const libs: Readonly<Record<string, Record<string, unknown>>> = { '@fudic/ssr': { ...ssr }, '@fudic/forms': { ...forms } };
  const names: string[] = [];
  const values: unknown[] = [];
  for (const [, list, from] of source.matchAll(IMPORT)) {
    const tag = /^\.\/([a-z0-9-]+)\.mjs$/u.exec(from!)?.[1];
    const component = tag === undefined ? undefined : components.get(tag);
    for (const entry of list!.split(',').map((n) => n.trim()).filter((n) => n !== '')) {
      const [imported, local = imported] = entry.split(/\s+as\s+/u) as [string, string?];
      names.push(local);
      if (local in bindings) values.push(bindings[local]);
      else if (libs[from!] !== undefined) values.push(libs[from!]![imported]);
      else if (component !== undefined && imported === 'render') values.push(typeof component === 'function' ? component : component.render);
      else if (component !== undefined && imported === 'tag') values.push(tag);
      else if (component !== undefined && imported === 'css') values.push(typeof component === 'function' ? '' : component.css);
      else throw new Error(`evalModule: no binding for ${local} from ${from}`);
    }
  }
  const rest = source.replace(IMPORT, '');
  if (/^\s*import\s/mu.test(rest)) throw new Error('evalModule: an import it cannot hand in');
  const body = `${rest.replace(/^export\s+/gmu, '')}\nreturn { ${exports.join(', ')} };`;
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return new Function(...names, body)(...values) as Record<string, unknown>;
}

/**
 * Every server `render` of a graph, evaluated in dependency order: a component whose children
 * are all evaluated can be, and the graph is acyclic (a cycle is a link cycle, rejected
 * upstream), so this terminates.
 */
export function componentModules(graph: ComponentGraph, options: EmitOptions = {}): Map<string, ComponentExports> {
  const sources = new Map<string, string>();
  for (const comp of graph.components.values()) sources.set(comp.tag, emitComponentModule(graph, comp, options));
  const out = new Map<string, ComponentExports>();
  while (out.size < sources.size) {
    for (const [tag, source] of sources) {
      if (out.has(tag)) continue;
      if (![...source.matchAll(IMPORT_RENDER)].every((m) => out.has(m[2]!))) continue;
      out.set(tag, evalModule(source, ['render', 'css'], out) as unknown as ComponentExports);
    }
  }
  return out;
}

/** Every server `render` of a graph, by tag. */
export function serverRenders(graph: ComponentGraph, options: EmitOptions = {}): Map<string, ServerRender> {
  return new Map([...componentModules(graph, options)].map(([tag, m]) => [tag, m.render]));
}

/**
 * A route's page evaluated with its layout and its components, all emitted from `graph` with
 * `options`, and callable as the tests call it. `bindings` hands in any other import the
 * modules make.
 */
export function evalPage(
  graph: DocumentGraph,
  options: EmitOptions = {},
  bindings: Readonly<Record<string, unknown>> = {},
): PageFn {
  const renders = componentModules(graph, options);
  const layout = evalModule(emitLayoutModule(graph, graph.layouts[0]!, options), ['layout'], renders, bindings)['layout'];
  return pageFn(evalModule(emitRouteModule(graph, options), ['page'], renders, { ...bindings, layout })['page'] as PageRender);
}

/** A component module with no child: its tag, its css and its server render. */
export function evalLeafModule(source: string): { tag: string; css: string; render: ServerRender } {
  return evalModule(source, ['tag', 'css', 'render']) as { tag: string; css: string; render: ServerRender };
}

/**
 * The HTML a component's render writes for one instance, its host closed: what the page writes
 * around it, with nothing in its light DOM.
 */
export function componentHtml(render: ServerRender, tag: string, props: unknown, prepare?: (host: StartTag) => void): string {
  const chunks: Uint8Array[] = [];
  const w = htmlWriter((c) => chunks.push(c));
  const host = startTag(tag);
  prepare?.(host);
  render(w, host, props);
  w.raw(`</${tag}>`);
  w.flush();
  const decoder = new TextDecoder();
  return chunks.map((c) => decoder.decode(c, { stream: true })).join('');
}

/** The inside of a host's shadow root, out of the HTML its render wrote. */
export function shadowOf(html: string): string {
  const open = html.indexOf('>', html.indexOf('<template')) + 1;
  return html.slice(open, html.lastIndexOf('</template>'));
}
