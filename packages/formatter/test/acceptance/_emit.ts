/**
 * The runtime emitter, run over a `.fud` in memory (acceptance criterion 3).
 *
 * The emit is what turns a `.fud` into the DOM a browser builds, and every whitespace the
 * author wrote reaches it VERBATIM, in the static pieces and the runs around a hole. That
 * is why criterion 3 cannot be a byte comparison of the two emits: any reindent changes it,
 * and no formatter in the world would pass.
 *
 * What CAN be compared, and is exactly the property that matters, is the emit with every
 * whitespace RUN collapsed to a single space. HTML collapses runs wherever whitespace is
 * significant, so a rewritten run is invisible to the render and to this comparison alike;
 * a run that appears where there was none, or vanishes where there was one, is not — the
 * empty string does not collapse to a space. That is the printer's invariant, measured on
 * the far side of the compiler.
 *
 * The comparison is over the STATIC HTML the emitter bakes into the module, and over the
 * holes and tags it writes between. Not over the module's own source: the JS of `@code`, the
 * interpolated expressions and the CSS are delegated to formatters that legitimately
 * rewrite them, and they reach the page by being executed, not by being read.
 */

import { dirname, resolve as resolvePath } from 'node:path';
import {
  emitComponentModule,
  emitLayoutModule,
  emitRouteModule,
  resolveDocument,
  type ResolveIo,
} from '@fudic/compiler';

/** Read `.fud` sources from disk, except the one under test, which is supplied. */
export function ioWith(path: string, source: string, read: (p: string) => string): ResolveIo {
  return {
    read: (p) => (p === path ? source : read(p)),
    resolve: (from, href) => resolvePath(dirname(from), href),
  };
}

/**
 * The emitted module for a `.fud`, whatever role it plays.
 *
 * A component or a layout is normally emitted as somebody else's dependency, so the entry
 * is wrapped into the shape its emitter expects. The alternative — testing components only
 * through a page that happens to link them — would leave half the corpus unmeasured.
 */
export function emitModule(path: string, source: string, read: (p: string) => string): string {
  const io = ioWith(path, source, read);
  const graph = resolveDocument(path, io).value;
  const entry = graph.entry;

  if (entry.type === 'route-document') return emitRouteModule(graph);
  if (entry.type === 'layout-document') {
    return emitLayoutModule(graph, {
      path,
      source: graph.entrySource,
      doc: entry,
      deps: graph.entryDeps,
    });
  }
  // A file of snippets emits no module at all (SDD-29 §4.9) and never reaches this helper:
  // it is not an entry a build compiles, it is markup another file expands.
  if (entry.type === 'snippet-document') return '';
  return emitComponentModule(graph, {
    tag: entry.name,
    path,
    source: graph.entrySource,
    doc: entry,
    deps: graph.entryDeps,
  });
}

/**
 * The server emit writes bytes (SDD-95 §4.1): the static HTML is the module's table of pieces
 * (`const $S = statics(…)`), written with `$w.s($S[n])`, and each value is a hole between them
 * (`$w.text(…)`, `$w.html(…)`, `$w.textarea(…)`). A tag whose attributes are only known when
 * painting is a `startTag("x")` with `.set("name", …)` on it. Those, in source order, are what
 * the module says about the DOM.
 */
const PIECES = /const \$S = statics\((.*)\);/u;
const EVENT =
  /\$w\.s\(\$S\[(\d+)\]\)|\$w\.(?:text|html|textarea)\((`(?:[^`\\]|\\.)*`)?|startTag\("([^"]+)"\)|\$[th]\d+\.set\("([^"]+)"/gu;
/** A tag of a static piece, or the text between two. */
const TOKEN = /<(\/?)([a-zA-Z!][^\s/>]*)([^>]*)>|([^<]+)/gu;
const ATTR_NAME = /\s([^\s=/>]+)/gu;

/** The end of a `${…}` hole: the index of its closing brace, braces inside it counted. */
function endOfHole(body: string, from: number): number {
  let depth = 1;
  for (let i = from; i < body.length; i += 1) {
    if (body[i] === '{') depth += 1;
    else if (body[i] === '}' && --depth === 0) return i;
  }
  return body.length;
}

/**
 * The STATIC text of a RUN's template literal — a stretch of text and interpolation the emit
 * writes as one hole, which is the form that carries the whitespace AROUND an interpolation —
 * with each interpolation reduced to `@`.
 */
function runText(literal: string): string {
  const body = literal.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === '\\') {
      out += body[i + 1] ?? '';
      i += 1;
    } else if (body[i] === '$' && body[i + 1] === '{') {
      i = endOfHole(body, i + 2);
      out += '@';
    } else {
      out += body[i];
    }
  }
  return out;
}

/**
 * What the emit says about the DOM, with the runs collapsed.
 *
 * One sequence, in source order: each text run (static text and the holes inside it, a hole
 * reduced to `@`: what an expression evaluates to is not this criterion's business, whether
 * there is a space beside it is), each element opened and each attribute named. Everything else
 * in the module is code that will be executed.
 */
export function domSignature(module: string): readonly string[] {
  const table = PIECES.exec(module);
  const pieces = table === null ? [] : (JSON.parse(`[${table[1]}]`) as string[]);
  const out: string[] = [];
  let text = '';
  const flush = (): void => {
    if (text !== '') out.push(`text:${text.replace(/\s+/gu, ' ')}`);
    text = '';
  };
  for (const event of module.matchAll(EVENT)) {
    const [, piece, run, tag, attr] = event;
    if (piece !== undefined) {
      for (const [, close, name, attrs, between] of pieces[Number(piece)]!.matchAll(TOKEN)) {
        if (between !== undefined) {
          text += between;
          continue;
        }
        flush();
        if (close === '' && !name!.startsWith('!')) {
          out.push(`element:${name!}`);
          for (const [, a] of attrs!.matchAll(ATTR_NAME)) out.push(`attr:${a!}`);
        }
      }
    } else if (tag !== undefined) {
      flush();
      out.push(`element:${tag}`);
    } else if (attr !== undefined) {
      out.push(`attr:${attr}`);
    } else {
      text += run === undefined ? '@' : runText(run);
    }
  }
  flush();
  return out;
}

/**
 * The static text of the emit, run-collapsed, in order.
 *
 * Separated from the rest because it is the half no other criterion can see: the AST
 * round-trip and the idempotence are both blind to whitespace, which is the whole reason
 * this criterion exists.
 */
export function textSignature(module: string): readonly string[] {
  return domSignature(module).filter((entry) => entry.startsWith('text:'));
}
