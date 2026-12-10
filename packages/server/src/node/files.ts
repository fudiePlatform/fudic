/**
 * The build's own files on Node (SDD-81 §3.10): what `fetch` answers `null` for — the scripts,
 * the styles, the images, the worker — is the host's to serve. A Node adapter puts this after
 * `nodeMiddleware`, whose `next` it is: the extra headers of the app's static files are on the
 * response already when it gets here.
 */

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { extname, join, relative } from 'node:path';
import { noneMatch } from '../etag.js';
import type { NodeMiddleware } from './index.js';

/** The types a build writes, by extension. Anything else goes out as bytes. */
const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

/**
 * Whether the client has the file already: its `If-None-Match` names `etag`, or, without one, its
 * `If-Modified-Since` is no earlier than `modified` (RFC 9110 §13.2.2).
 */
function notModified(req: IncomingMessage, etag: string, modified: Date): boolean {
  const tags = req.headers['if-none-match'];
  if (tags !== undefined) return noneMatch(tags, etag);
  const since = Date.parse(req.headers['if-modified-since'] ?? '');
  return !Number.isNaN(since) && modified.getTime() <= since;
}

/**
 * The files under `dir` (the build's `outDir`), for a `GET` or a `HEAD`: its type and length, and
 * the bytes streamed. A path that is no file there, or would leave `dir`, goes on to `next`.
 */
export function staticFiles(dir: string): NodeMiddleware {
  return (req, res, next) => {
    // A request of `node:http` always has both.
    const method = req.method!;
    if (method !== 'GET' && method !== 'HEAD') return next();
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url!, 'http://files').pathname);
    } catch {
      return next();
    }
    const file = join(dir, pathname);
    const inside = relative(dir, file);
    if (inside === '' || inside.startsWith('..')) return next();
    stat(file).then(
      (info) => {
        if (!info.isFile()) return next();
        // Validators, so what goes out with `no-cache` is asked again and answered with a `304`
        // (finding 107): a weak tag, as its size and time say the bytes are the same, not prove it.
        const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
        const modified = new Date(Math.floor(info.mtimeMs / 1000) * 1000);
        res.setHeader('etag', etag);
        res.setHeader('last-modified', modified.toUTCString());
        if (notModified(req, etag, modified)) {
          res.statusCode = 304;
          return void res.end();
        }
        res.statusCode = 200;
        res.setHeader('content-type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
        res.setHeader('content-length', String(info.size));
        if (method === 'HEAD') return void res.end();
        createReadStream(file).on('error', next).pipe(res);
      },
      () => next(),
    );
  };
}
