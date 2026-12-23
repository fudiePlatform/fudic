/**
 * The coordinator: one module per ROUTE, and the only thing the application's build still
 * generates of the runtime (SDD-45 §4.4).
 *
 * `main` used to be a block, one per application, carrying the hydration runtime inside it.
 * What is left here is what its name always claimed: the module that names the pieces this
 * route needs and starts them with the parameters of THIS application. Everything else
 * travels as a published piece, identical for every app and every deploy.
 *
 * Five facts about it, and each one answers a rule of §1.5:
 *
 * - **It is the only place the folder and the build id live.** They are facts of the
 *   application, so they cannot be inside a piece two applications share. That is also why
 *   there are no attributes on the `<script>` and no second place to repeat them.
 * - **It names pieces, not capabilities.** A route without injection does not write the
 *   injection line, and then that piece does not exist for that route: not downloaded, not
 *   preloaded, not installed into the cache on its account.
 * - **It is named by its content.** Two routes that need the same thing produce the same
 *   source and therefore the same file — there is no artefact per route, there is one per
 *   combination, and that happens without anybody coordinating it.
 * - **A page that does not hydrate has no coordinator.** Not an empty file: no file and no
 *   tag.
 * - **It is the composition root, and it composes at BUILD time.** The order between pieces
 *   — the injection tree standing before the first component — is written by this generator,
 *   which knows it. What reaches the browser is some imports and some calls. There is no
 *   runtime registry of pieces: that would be downloading, on every page, a mechanism to
 *   resolve something that was already resolved when compiling.
 */

import { createHash } from 'node:crypto';

import { BUILD_TOKEN } from './constants.js';

/**
 * How the main thread turns a tag into the URL of its hydration chunk (SDD-17 §4.6).
 *
 * Two modes and no third, because there are exactly two ways a page can have been emitted.
 * In a BUILD the URL is DERIVED from the manifest's arithmetic — `hydrateUrl(tag)` — which is
 * why the build id has to travel inside this module. In DEV nothing is built: the component's
 * client module is served at a stable per-tag URL, and the build id does not exist.
 *
 * The choice is made at emit time, so the runtime never carries a branch for it.
 */
export type ChunkResolution =
  | {
      readonly mode: 'build';
      readonly base: string;
      /**
       * The directory of a locale's chunks under `assets/h/` (SDD-58 §4.6): `en/`. Absent with
       * fewer than two locales, and then the coordinator is the one it always was.
       */
      readonly dir?: string;
      /**
       * Whether this page warms with `<link>`s and so has to name the graph of each chunk
       * itself (BUG-53 §4.3). The coordinator carries the graph of the tags its route can warm
       * (`RouteFacts.warms`) and the page never asks for the manifest. Absent with a worker,
       * which deposits the graph itself and must not be shadowed by a preload.
       */
      readonly embedsGraph?: boolean;
      /**
       * Tag prefix → the folder of the library that published those tags, for the libraries
       * this route hydrates from. Absent when it uses none, and then there is no table.
       */
      readonly libs?: Readonly<Record<string, string>>;
    }
  | { readonly mode: 'dev'; readonly urlPrefix: string };

/**
 * What a ROUTE is, as far as choosing its pieces goes (§4.4).
 *
 * Two questions and not five, and the missing three are the point. §4.4's table also lists
 * the DOM adapter, the signal and the fabricated-child bridge — and §4.4.1 takes them out of
 * the load: they are needed when something is hydrated, not when a page opens, and the warm
 * channel already fetches a component's chunk when it comes into view. Forms and reactivity
 * were never in the table: each component's own chunk drags them, and has since SDD-17.
 *
 * Both come from facts the compiler already has, which is why this is a table and not a
 * heuristic.
 */
export interface RouteFacts {
  /**
   * Anything to hydrate. Asked with the EMIT's own predicate (`needsRuntime`) and not with a
   * second one: the head writes the runtime tag under exactly this condition, and a build
   * that disagreed would emit a tag for a file it did not write.
   */
  readonly hydrates: boolean;
  /** The route publishes an injection map, so its tree has to stand before any component. */
  readonly injects: boolean;
  /** The page goes out in parts (SDD-70): it has an `@await`, so it reads them as they arrive. */
  readonly parted?: boolean;
  /**
   * What the page can warm, by the name the runtime asks for it (`routeWarmTags`), when the
   * coordinator embeds the graph. A different set is a different coordinator: the graph is
   * part of what the route needs, and the name is the hash of the source.
   */
  readonly warms?: readonly string[];
  /**
   * What the page raises at load (`routeLoadTags`), whose files its head preloads: the table
   * leaves them out, so no file is named twice.
   */
  readonly loads?: readonly string[];
}

/**
 * The placeholder of the graph inside a coordinator's source: a string literal naming the tags,
 * replaced once the bundle exists by the graph itself (`fillGraph` of the plugin). A literal and
 * not a comment because a minifier keeps the one and drops the other.
 */
export const GRAPH_TOKEN = '__fudic_graph__:';

/** The literal of `tags` as the coordinator's source writes it. */
export const graphToken = (tags: readonly string[], loads: readonly string[] = []): string =>
  JSON.stringify(`${GRAPH_TOKEN}${tags.join(',')}|${loads.join(',')}`);

/** The placeholder in any quoting a minifier may have chosen, with its tags. */
export const GRAPH_TOKEN_RE = /(["'`])__fudic_graph__:([^"'`]*)\1/gu;

/** A graph the build writes in a placeholder's place: by tag, the files each one loads. */
export type Graphs = Readonly<Record<string, readonly string[]>>;

/** The placeholder with its quotes escaped once, as it sits in a string literal of a head. */
const ESCAPED_TOKEN_RE = /\\(["'`])__fudic_graph__:([^"'`\\]*)\\\1/gu;

/**
 * `code` with each placeholder replaced by the graph `graphOf` gives for its list: the literal
 * `JSON.parse` reads.
 *
 * In a coordinator (`inText` false) the placeholder is a literal of the code, and it goes whole.
 * In a head that inlines one (`inText` true) the coordinator is the text of a string literal, and
 * which quotes that literal has is the minifier's choice: the placeholder's own quotes may arrive
 * escaped, or raw inside a literal of other quotes. The literal of the graph is escaped once more
 * there, every quote and backslash, which reads right inside a literal of any quotes.
 */
export function fillGraphs(code: string, graphOf: (list: string) => Graphs, inText: boolean): string {
  const literal = (list: string): string => JSON.stringify(JSON.stringify(graphOf(list)));
  if (!inText) return code.replace(GRAPH_TOKEN_RE, (_m, _q: string, list: string) => literal(list));
  const inner = (_m: string, _q: string, list: string): string => literal(list).replace(/[\\'"`$]/gu, '\\$&');
  return code.replace(ESCAPED_TOKEN_RE, inner).replace(GRAPH_TOKEN_RE, inner);
}

/**
 * How this build names one piece: where to import it from, and under which name.
 *
 * Two shapes, and they are the two ways a piece can exist. In a BUILD it is a published URL
 * and the name is the uniform `install` of §3.4 — the coordinator imports the piece itself,
 * not the package that holds it. In DEV nothing is published (§4.15), so it is the package
 * specifier and the name the source exports; the dev server serves it out of Vite's module
 * graph, unversioned and hot-reloadable.
 *
 * The coordinator has the same SHAPE in both, which is what stops dev and build from being
 * two programs.
 */
export interface PieceRef {
  readonly from: string;
  readonly name: string;
}

/** What every coordinator of one application shares, and no piece may contain. */
export interface CoordinatorParams {
  readonly chunks: ChunkResolution;
  /**
   * The pieces a coordinator can name. Which of them it DOES name is the route's business
   * (`RouteFacts`); what they are called is this build's.
   *
   * The warm channel is already resolved to one of the two: they are exclusive — an
   * application has a Service Worker or it does not — and the page that knows which is this
   * one, so the runtime carries no branch for it and the channel not chosen is not named.
   */
  readonly pieces: {
    readonly hydrate: PieceRef;
    readonly warm: PieceRef;
    readonly di: PieceRef;
    readonly urls: PieceRef;
    /** The reader of a page in parts (SDD-70 §4.5), named only by a route with `@await`. */
    readonly parts: PieceRef;
  };
}

/** A coordinator: its source, and the chunk name derived from that source. */
export interface Coordinator {
  /** `fudic-main-<hash>` — the chunk name, which decides the file name. */
  readonly name: string;
  readonly source: string;
}

/**
 * The module a route's tag loads, or `null` when the route has nothing to hydrate.
 *
 * `null` is the fourth fact above, and it is why this returns one rather than an empty
 * module: there is no file, and the head writes no tag for it either.
 */
export function coordinatorFor(
  facts: RouteFacts,
  params: CoordinatorParams,
): Coordinator | null {
  if (!facts.hydrates) return null;
  const source = coordinatorSource(facts, params);
  return { name: coordinatorName(source), source };
}

/**
 * `fudic-main-<8 hex of the source>`.
 *
 * Named by its CONTENT, so two routes that need the same pieces name the same file without
 * anybody arranging it, and a route whose needs change gets a different one. The hash is not
 * the build id and does not stand in for it: the build id is appended later, as it is for
 * every other chunk, and `planRename` replaces only the last segment.
 */
function coordinatorName(source: string): string {
  return `fudic-main-${createHash('sha256').update(source).digest('hex').slice(0, 8)}`;
}

/**
 * The source itself.
 *
 * Deliberately flat and deliberately short: everything here is a fact of the application, so
 * every line that is not one belongs in a piece. What it is allowed to contain is the folder,
 * the build id, and the ORDER in which the pieces of this route start.
 */
function coordinatorSource(facts: RouteFacts, params: CoordinatorParams): string {
  const { chunks, pieces } = params;
  const embeds = chunks.mode === 'build' && chunks.embedsGraph === true;
  // A page with no worker whose every component comes up at load has nothing for the viewport
  // to warm: their files are in its head already. No table, no channel and no piece for it.
  const warmsNothing = embeds && (facts.warms ?? []).length === 0;
  const graph = embeds && !warmsNothing ? (facts.warms ?? []) : undefined;
  const wanted: Array<readonly [PieceRef, string]> = [[pieces.hydrate, '$hydrate']];
  if (!warmsNothing) wanted.push([pieces.warm, '$warm']);
  // Named only when the route publishes a map: then, and only then, does the piece exist for
  // this route — not downloaded, not preloaded, not precached on its account.
  if (facts.injects) wanted.push([pieces.di, '$di']);
  if (facts.parted === true) wanted.push([pieces.parts, '$parts']);
  if (chunks.mode === 'build') wanted.push([pieces.urls, '$resolver']);

  // ONE statement per source. In a build every piece is its own URL and this changes nothing;
  // in dev two of them come out of `@fudic/core`, and two imports of one module would be a
  // difference between dev and build with nothing behind it.
  const bySource = new Map<string, string[]>();
  for (const [ref, as] of wanted) {
    bySource.set(ref.from, [...(bySource.get(ref.from) ?? []), `${ref.name} as ${as}`]);
  }
  const lines: string[] = [...bySource].map(
    ([from, names]) => `import { ${names.join(', ')} } from ${JSON.stringify(from)};`,
  );
  lines.push('');

  if (chunks.mode === 'build') {
    lines.push(
      `// The folder and the build id: the two facts of this application, in the one module`,
      `// that is allowed to hold them (§1.5 rule 3). The id is substituted in generateBundle`,
      `// like every other token — same length, so the source map still describes this.`,
      ...(chunks.libs === undefined
        ? [`const $urls = $resolver(${JSON.stringify(chunks.base)}, ${JSON.stringify(BUILD_TOKEN)});`]
        : [
            `// The libraries this route hydrates from, each published once for every app of the origin.`,
            `const $libs = ${JSON.stringify(chunks.libs)};`,
            `const $urls = $resolver(${JSON.stringify(chunks.base)}, ${JSON.stringify(BUILD_TOKEN)}, $libs);`,
          ]),
      chunks.dir === undefined
        ? `const $chunk = (tag) => $urls.hydrateUrl(tag);`
        : `const $chunk = (tag) => $urls.hydrateUrl(${JSON.stringify(chunks.dir)} + tag);`,
    );
    if (graph !== undefined) {
      lines.push(
        `// The graph of each chunk this page can warm, for a page with no worker to deposit it`,
        `// (BUG-53 §4.3): a modulepreload fetches none of a module's imports, so the page names`,
        `// them. Written into this module by the build, for this route's tags only — the page`,
        `// never downloads the manifest, which holds the graph of every tag of the application.`,
        `// Same build as this file by construction: both carry its id.`,
        `// By the tag the channel is asked for, and nothing the head preloads already; what any of`,
        `// them loads goes once, under "*".`,
        `const $graphs = JSON.parse(${graphToken(graph, facts.loads ?? [])});`,
      );
    }
  } else {
    lines.push(
      `// In dev nothing is built: the dev server publishes each component's client module at`,
      `// a stable URL per tag.`,
      `//`,
      `// ABSOLUTE, and that is the whole point of the \`new URL\`. Vite's dev import analysis`,
      `// rewrites every \`import(url)\` whose specifier is a runtime value into`,
      `// \`import(__vite__injectQuery(url, 'import'))\`, and that helper decorates a relative or`,
      `// root-relative path — and ONLY those. With a root-relative prefix the browser asks for`,
      `// \`…js?import\` while the warm named \`…js\`: two URLs, two downloads, and a preload that`,
      `// never lands.`,
      `const $prefix = new URL(${JSON.stringify(chunks.urlPrefix)}, document.baseURI).href;`,
      `const $chunk = (tag) => $prefix + tag + '.js';`,
    );
  }

  lines.push('');
  lines.push(
    `$hydrate({`,
    `  root: document,`,
    `  resolveChunk: $chunk,`,
    ...(warmsNothing
      ? []
      : [graph === undefined ? `  warm: $warm(),` : `  warm: $warm({ graphs: $graphs }),`]),
    // The injection tree has to stand before the first component wakes up. The runtime stands
    // it from the map and the seed the page published, read into memory with the rest of its
    // blocks (SDD-70 §4.4) — after the last part, on a page in parts — and holds every chunk
    // until it does. The capturer is listening meanwhile: a click is deferred, never lost.
    ...(facts.injects ? [`  inject: (map, seed) => $di({ map, resolveChunk: $chunk, seed }),`] : []),
    ...(facts.parted === true ? [`  parts: $parts,`] : []),
    `});`,
    '',
  );
  return lines.join('\n');
}
