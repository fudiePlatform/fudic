// The website as any file server serves it (SDD-92 criterion 5): each app's dist under its base,
// the runtime of every app at /_fudic/, and nothing but a Content-Type. No CSP header, no fudic:
// what keeps a page safe is the policy in its own <meta>. What is not a file is a call to a function of
// an app, and a page its server paints on each request, as the results of a search: the build leaves
// both ready to mount, and they are answered from there.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer as createApp } from '@fudic/server';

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

/** The answer of a function, from the `functions.mjs` its app was built with; `undefined` for any other URL. */
async function called(request) {
  const mount = MOUNTS.find(({ base }) => request.url.startsWith(`${base}_fudic/fn/`));
  const built = mount && join(mount.dist, '..', '.fudic', 'edge', 'functions.mjs');
  if (built === undefined || !existsSync(built)) return undefined;
  const { handle } = await import(pathToFileURL(built).href);
  const { method, headers } = request;
  const body = method === 'GET' ? {} : { body: Readable.toWeb(request), duplex: 'half' };
  // `null` for a function the app does not have.
  return (await handle(new Request(`http://${headers.host}${request.url}`, { method, headers, ...body }))) ?? undefined;
}

/** The server of each app, by its base, mounted the first time a page needs it. */
const servers = new Map();

/** The page a server paints; `undefined` when its app has none there. */
async function painted(request) {
  const mount = MOUNTS.find(({ base }) => request.url.startsWith(base));
  const built = join(mount.dist, '..', '.fudic', 'edge', 'server.mjs');
  if (request.method !== 'GET' || !existsSync(built)) return undefined;
  if (!servers.has(mount.base)) {
    const app = await import(pathToFileURL(built).href);
    servers.set(mount.base, createApp(app.createApp({ prerendered: () => null }), { ...app.config, secret: 'only-for-the-tests' }));
  }
  return (await servers.get(mount.base).fetch(new Request(`http://${request.headers.host}${request.url}`, { headers: request.headers }))) ?? undefined;
}

const send = async (response, answer) => {
  response.writeHead(answer.status, Object.fromEntries(answer.headers.entries())).end(Buffer.from(await answer.arrayBuffer()));
};

const port = Number(process.env.PORT ?? 4390);
const server = createServer(async (request, response) => {
  const answer = await called(request);
  if (answer !== undefined) {
    await send(response, answer);
    return;
  }
  const file = fileOf(new URL(request.url ?? '/', 'http://x').pathname);
  if (file === undefined) {
    const page = await painted(request);
    if (page !== undefined) {
      await send(response, page);
      return;
    }
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not Found');
    return;
  }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
});
// By default it closes a connection after five idle seconds, and a test that uses it again at that very
// moment finds it cut.
server.keepAliveTimeout = 0;
server.listen(port, '127.0.0.1', () => console.log(`files on http://127.0.0.1:${port}/`));
