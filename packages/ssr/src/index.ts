/**
 * Entry point of `@fudic/ssr`.
 *
 * The server's renderer (SDD-95): a page writes its HTML into an `HtmlWriter` — static pieces
 * encoded once, when its module loads, and the holes between them escaped and encoded into the
 * same buffers — and `renderRoute` hands it out as a byte stream. No hydration, no reactive
 * mutation: those live in the browser (`@fudic/dom` · `@fudic/core`).
 */

export const VERSION = '0.0.1';

export { type CellDecl, type HydrationPart, type HydrationState } from './slices.js';
export { escapeText, escapeAttr, neutralizeComment } from './serialize.js';
export { jsonScript, escapeJson } from './json-block.js';
export { packData, type DataShape, type DataTy } from './data-pack.js';
/**
 * The URL guard of `@fudic/dom` (SDD-51 §3.7), handed on: the shell's opening tags are written
 * as strings before there is a DOM, and they need the very function `setUrl` applies.
 */
export { guardUrl } from '@fudic/dom';
export {
  iocRoot,
  iocIsEmpty,
  type IocMap,
  type IocNode,
} from './ioc.js';
export { benchRoot } from './bench.js';
export { publishedSeed, seedBlock, SEED_BLOCK } from './seed.js';
export { htmlToByteStream, flushHead, FLUSH, type HtmlPiece, type StreamOptions } from './stream.js';
export { PageParts, PART_END, type PagePartsOptions, type Settled } from './page-parts.js';
export { statics } from './statics.js';
export { htmlWriter, htmlStream, type HtmlWriter, type WriterOptions } from './writer.js';
export { startTag, type StartTag } from './start-tag.js';
export { type ShadowInit } from './tags.js';
export {
  renderRoute,
  alternatesHtml,
  type AlternatesInfo,
  type PageIo,
  type PageRender,
  type RenderContext,
  type RouteModule,
  type RuntimeInfo,
} from './route.js';
export { STYLE_POLYFILL } from './polyfill.js';
