/**
 * SDD-19 §6.8b: the page renders "a trozos" — the `<head>` goes out FIRST, before the body is
 * written. Read as a byte stream, the `<head>` arrives in an early chunk without the body; and
 * the bytes do not depend on how the stream is cut. Since SDD-95 the page writes bytes into the
 * request's writer and `renderRoute` is the stream, so that is what this drives.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveDocument, emitLayoutModule, emitRouteModule } from '@fudic/compiler';
import type { PageRender, RenderContext, RouteModule } from '@fudic/ssr';
import { nodeIo } from '../src/io.js';

/** Every page links a layout (SDD-88): the smallest one, which adds nothing to the body. */
const LAYOUT = `<!DOCTYPE html>
<html>
<head>@RenderHead()</head>
<body>@RenderBody()</body>
</html>
`;

const PAGE = `<link rel="layout" href="./_layout.fud">
<head><title>HEADMARKER</title></head>
<h1>BODYMARKER</h1>
`;

/**
 * The renderer the modules import, by URL: they are written to a temporary folder, where the bare
 * `@fudic/ssr` resolves to nothing. The same built package the test imports `renderRoute` from.
 */
const SSR = new URL('../../ssr/dist/index.js', import.meta.url).href;
const linked = (code: string): string => code.replaceAll("from '@fudic/ssr'", `from '${SSR}'`);

let page: PageRender;
let renderRoute: (route: RouteModule, ctx: RenderContext) => ReadableStream<Uint8Array>;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fudic-stream-'));
  const fud = join(dir, 'index.fud');
  writeFileSync(fud, PAGE);
  writeFileSync(join(dir, '_layout.fud'), LAYOUT);
  const graph = resolveDocument(fud, nodeIo()).value;
  // The route imports its layout as the sibling `./_layout.mjs`.
  writeFileSync(join(dir, '_layout.mjs'), linked(emitLayoutModule(graph, graph.layouts[0]!)), 'utf8');
  writeFileSync(join(dir, 'index.mjs'), linked(emitRouteModule(graph)), 'utf8');
  page = ((await import(pathToFileURL(join(dir, 'index.mjs')).href)) as { page: PageRender }).page;
  ({ renderRoute } = (await import(SSR)) as { renderRoute: typeof renderRoute });
});

/** Drain a byte stream into the ordered array of decoded text chunks. */
async function chunks(stream: ReadableStream<Uint8Array>): Promise<string[]> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const out: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.push(decoder.decode(value));
  }
  return out;
}

const render = (buffer?: number): Promise<string[]> =>
  chunks(
    renderRoute(
      { page, runtime: undefined, alternates: undefined, ...(buffer === undefined ? {} : { buffer }) },
      { url: new URL('https://x.dev/'), nonce: '' },
    ),
  );

describe('streaming a trozos (§6.8b)', () => {
  it('emits the <head> in an early chunk, before the body is produced', async () => {
    const parts = await render();
    expect(parts[0]).toContain('</head>');
    expect(parts[0]).toContain('HEADMARKER');
    expect(parts[0]).not.toContain('BODYMARKER'); // the head arrived without the body
    const bodyAt = parts.findIndex((p) => p.includes('BODYMARKER'));
    expect(bodyAt).toBeGreaterThan(0); // the body streams in a later chunk
  });

  it('gives the same document however the stream is cut', async () => {
    const whole = (await render()).join('');
    expect((await render(1)).join('')).toBe(whole);
    expect((await render(0)).join('')).toBe(whole);
    expect(whole.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(whole).toContain('BODYMARKER');
  });
});
