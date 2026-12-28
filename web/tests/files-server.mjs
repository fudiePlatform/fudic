// The website as any file server serves it (SDD-92 criterion 5): each app's dist under its base,
// the runtime of every app at /_fudic/, and nothing but a Content-Type. No CSP header, no fudic:
// what keeps a page safe is the policy in its own <meta>.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APPS = fileURLToPath(new URL('../apps/', import.meta.url));
/** Longest base first. */
const MOUNTS = [
  { base: '/tutorials/', dist: join(APPS, 'tutorials', 'dist') },
  { base: '/components/', dist: join(APPS, 'components', 'dist') },
  { base: '/mcp/', dist: join(APPS, 'mcp', 'dist') },
  { base: '/', dist: join(APPS, 'site', 'dist') },
];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json',
};

/** The file a path is, in `dist`: itself, its `index.html`, or `<path>.html`. */
function fileIn(dist, rest) {
  const path = join(dist, decodeURIComponent(rest));
  for (const candidate of [path, join(path, 'index.html'), `${path}.html`]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return undefined;
}

/** The file of a URL path: the runtime from any app that has it, the rest from its app. */
function fileOf(pathname) {
  if (pathname.startsWith('/_fudic/')) {
    for (const { dist } of MOUNTS) {
      const found = fileIn(dist, pathname.slice(1));
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const mount = MOUNTS.find(({ base }) => pathname.startsWith(base) || `${pathname}/` === base);
  return mount === undefined ? undefined : fileIn(mount.dist, pathname.slice(mount.base.length));
}

const port = Number(process.env.PORT ?? 4390);
createServer((request, response) => {
  const file = fileOf(new URL(request.url ?? '/', 'http://x').pathname);
  if (file === undefined) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not Found');
    return;
  }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
}).listen(port, '127.0.0.1', () => console.log(`files on http://127.0.0.1:${port}/`));
