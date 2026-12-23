/**
 * The filesystem `ResolveIo` for the compiler (SDD-15 keeps the compiler fs-free;
 * the host injects I/O). The plugin backs it with node so `resolveComponents` can
 * follow the `<link rel="component">` graph across files.
 *
 * Since SDD-43 the resolution itself is `@fudic/resolve`, not `node:path`: an `href` may
 * name a package (`@acme/ui/card.fud`) and not only a location, and the answer has to be
 * the same one the language server gives. `ResolveIo` does not change shape — a specifier
 * is an `href` like any other, and the seam still hands back a string.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import {
  nodePackageFs,
  nodeResolveFs,
  resolveHref,
  resolveHrefPath,
  type HrefResolution,
} from '@fudic/resolve';
import { resolveDocument, type DocumentGraph, type LinkedApi, type ResolveIo } from '@fudic/compiler';
import type { GraphMemory } from './build-memory.js';
import type { LinkCheckIo } from './link-check.js';
import type { RuntimeFs } from './runtime-pieces.js';

/** One filesystem for the whole build: `createRequire` caches, and the disk does not move. */
const fs = nodeResolveFs();

/**
 * A node-backed `ResolveIo`: read by absolute path, resolve an href against its file — and,
 * when the plugin hands its index over, what a linked `.fudapi` says (SDD-60 §3.14).
 */
export function nodeIo(api?: (path: string) => LinkedApi | undefined): ResolveIo {
  return {
    read: (path) => readFileSync(path, 'utf8'),
    resolve: (from, href) => resolveHrefPath(from, href, fs),
    ...(api !== undefined ? { api } : {}),
  };
}

/** `nodeIo` for a dev server, whose files change while it runs: it remembers what it can check. */
export interface DevIo extends ResolveIo, GraphMemory {
  /**
   * Forget every `href` resolved and every graph: a file or a package came or went, or what the
   * `.fudapi` say changed — which a graph reads through `api`, not through `read`.
   */
  forget(): void;
  /**
   * Resolve the graphs of `paths` ahead, one per turn of the event loop and each once `idle`
   * says nobody is waiting for a page, so a request that comes meanwhile goes first. What the app
   * as a whole is asked — which components inject, which routes go out in parts — is then a
   * lookup.
   */
  warm(paths: readonly string[], idle?: () => Promise<void>): Promise<void>;
}

/** One question a graph asked the io, and its answer: a text or a path, or `undefined` for a throw. */
interface Question {
  readonly read: boolean;
  readonly from: string;
  readonly href: string;
  readonly answer: string | undefined;
}

/**
 * `nodeIo` that remembers, for `vite dev`.
 *
 * Rendering a page walks its whole tree, and the questions about the app — which routes have a
 * client half, which components inject — walk every route's: the same layout and the same
 * components read, and the same `href` resolved (each one reading the `package.json` and
 * `fudic.json` around it), once per route that reaches them (finding 172).
 *
 * Nothing here waits for a watcher, which sees a library's files only once a page module reaches
 * them. A text is kept with the size and time of its file, and read again when either moves. Where
 * an `href` leads is kept while that file is there, and until `forget`, which the dev server calls
 * when a file appears or goes away, or a `package.json`, a `fudic.json` or a `.fudapi` changes. A
 * route's graph is kept with every question it asked — each text it read, each `href` it
 * followed — and asked them all again before it is handed out: resolved again only if an answer
 * is not the same.
 *
 * What a file's size and time are is asked of the disk once per turn of the event loop: checking
 * every route's graph asks about the same few hundred files, and a turn is too short for a save
 * to fall inside it and be missed by the next one.
 */
export function devIo(api?: (path: string) => LinkedApi | undefined): DevIo {
  const texts = new Map<string, { readonly size: number; readonly mtimeMs: number; readonly text: string }>();
  const targets = new Map<string, string>();
  const graphs = new Map<string, { readonly graph: DocumentGraph; readonly asked: readonly Question[] }>();
  /** The graphs being resolved right now, each writing down what it asks. */
  const asking = new Set<Map<string, Question>>();
  /** This turn's answers of the disk: a file's stamp, or `null` when it is not there. */
  const stats = new Map<string, { readonly size: number; readonly mtimeMs: number } | null>();
  const statOf = (path: string): { readonly size: number; readonly mtimeMs: number } | null => {
    if (!stats.has(path)) {
      if (stats.size === 0) setImmediate(() => stats.clear());
      const stat = statSync(path, { throwIfNoEntry: false });
      stats.set(path, stat === undefined ? null : { size: stat.size, mtimeMs: stat.mtimeMs });
    }
    return stats.get(path)!;
  };
  const ask = (read: boolean, from: string, href: string, answer: () => string): string => {
    let value: string | undefined;
    try {
      value = answer();
      return value;
    } finally {
      for (const asked of asking) asked.set(`${read ? 'r' : 's'}\0${from}\0${href}`, { read, from, href, answer: value });
    }
  };
  const readFile = (path: string): string => {
    const stat = statOf(path);
    const kept = texts.get(path);
    if (kept !== undefined && stat !== null && kept.size === stat.size && kept.mtimeMs === stat.mtimeMs) return kept.text;
    // Not there: the read throws the host's own error, as `nodeIo`'s does.
    const text = readFileSync(path, 'utf8');
    texts.set(path, { ...stat!, text });
    return text;
  };
  const resolveFile = (from: string, href: string): string => {
    const key = `${from}\0${href}`;
    const kept = targets.get(key);
    if (kept !== undefined && statOf(kept) !== null) return kept;
    const target = resolveHrefPath(from, href, fs);
    targets.set(key, target);
    return target;
  };
  /** Whether `question` still gets the answer it got. */
  const same = (question: Question): boolean => {
    try {
      return (question.read ? io.read(question.from) : io.resolve(question.from, question.href)) === question.answer;
    } catch {
      return question.answer === undefined;
    }
  };
  const io: DevIo = {
    read: (path) => ask(true, path, '', () => readFile(path)),
    resolve: (from, href) => ask(false, from, href, () => resolveFile(from, href)),
    forget: () => {
      targets.clear();
      graphs.clear();
    },
    graphOf: (absPath) => {
      const kept = graphs.get(absPath);
      if (kept !== undefined && kept.asked.every(same)) return kept.graph;
      const asked = new Map<string, Question>();
      asking.add(asked);
      try {
        const graph = resolveDocument(absPath, io).value;
        graphs.set(absPath, { graph, asked: [...asked.values()] });
        return graph;
      } finally {
        asking.delete(asked);
      }
    },
    warm: async (paths, idle) => {
      for (const path of paths) {
        await new Promise((resolve) => setImmediate(resolve));
        await idle?.();
        // A file that cannot be resolved now is whoever renders it's to report.
        try {
          io.graphOf(path);
        } catch {
          continue;
        }
      }
    },
    ...(api !== undefined ? { api } : {}),
  };
  return io;
}

/**
 * What the link check needs: a read that tolerates a missing file, and the WHOLE answer for
 * an href — which `ResolveIo` cannot carry, because it returns a string.
 *
 * Built on the same `fs` as `nodeIo`, so the check and the graph walk ask one resolver. Two
 * would be two opinions about which file a tag is, and they would drift (SDD-43 §5).
 */
/**
 * What discovering the published runtime needs (SDD-45 §3.5): a package filesystem plus a
 * directory listing.
 *
 * The listing is the only addition, and it is what keeps §3.3 honest: a publisher declares a
 * DIRECTORY and its pieces are whatever it holds, so nobody has to keep a list of names in
 * step with a build. A directory that is not there answers `undefined` rather than throwing —
 * a package whose runtime build has not run is an ordinary state of a project, and `FUD0804`
 * is what says so.
 */
export function nodeRuntimeFs(): RuntimeFs {
  return {
    ...nodePackageFs(),
    readDir: (dir) => (existsSync(dir) ? readdirSync(dir) : undefined),
    readBytes: (file) => readFileSync(file),
  };
}

export function nodeLinkCheckIo(): LinkCheckIo {
  return {
    read: (path) => {
      try {
        return readFileSync(path, 'utf8');
      } catch {
        // Not there. Whoever pointed at it reports it; this pass only stops walking.
        return undefined;
      }
    },
    resolve: (from, href): HrefResolution => resolveHref(from, href, fs),
  };
}
