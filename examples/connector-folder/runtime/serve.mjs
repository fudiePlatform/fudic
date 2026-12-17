// The folder "platform": a Node server of a prepared group. Its files as they are, with the headers
// of files.json, an ETag and a 304; everything else through function.mjs. PORT, default 3000.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { handle, sendResponse, toRequest } from './function.mjs';

const here = new URL('.', import.meta.url);
const files = JSON.parse(readFileSync(new URL('files.json', here), 'utf8'));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
};

/** A served file, read once: its bytes and its ETag. */
const cache = new Map();
function read(file) {
  let found = cache.get(file);
  if (found === undefined) {
    const body = readFileSync(new URL(file, here));
    found = { body, etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"` };
    cache.set(file, found);
  }
  return found;
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  const file = req.method === 'GET' || req.method === 'HEAD' ? files[decodeURIComponent(pathname)] : undefined;
  if (file !== undefined) {
    const { body, etag } = read(file.file);
    const headers = { ...file.headers, ETag: etag };
    if (req.headers['if-none-match'] === etag) return void res.writeHead(304, headers).end();
    res.writeHead(200, { 'Content-Type': TYPES[extname(file.file)] ?? 'application/octet-stream', 'Content-Length': body.length, ...headers });
    return void res.end(req.method === 'HEAD' ? undefined : body);
  }
  try {
    await sendResponse(res, await handle(toRequest(req, res)));
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

const port = Number(process.env.PORT ?? 3000);
server.listen(port, '127.0.0.1', () => console.log(`serving on http://127.0.0.1:${port}/`));
