/**
 * `@fudic/cloudflare/worker` (SDD-92 §4.5): what runs in the Worker of a group. Cloudflare serves
 * every file of the group itself and calls the Worker for the rest; here each request goes to the
 * app whose `base` is the longest that starts its path, and that app's server answers it — or its
 * `404`.
 *
 * The servers, and the modules of every route they paint, are made when the Worker starts and not
 * on its first request: Cloudflare counts the start apart from the CPU of a request.
 */

import { FUD1604 } from '@fudic/diagnostics';
import { createServer, type FudicServer, type ServerApp, type ServerOptions } from '@fudic/server';
import { r2Spool, type R2BucketLike } from './r2-spool.js';

export { r2Spool, PART_SIZE, type R2BucketLike } from './r2-spool.js';

/** What `ASSETS` is: Cloudflare's own files of the Worker. */
export interface AssetsLike {
  fetch(request: Request): Promise<Response>;
}

/** The bindings fudic reads. */
export interface WorkerEnv {
  readonly ASSETS?: AssetsLike;
  readonly FUDIC_UPLOADS?: R2BucketLike;
  readonly [binding: string]: unknown;
}

/** An app of the group: its `.fudic/edge/server.mjs`, and what `deploy.json` says of it. */
export interface AppModule {
  readonly createApp: (io: { prerendered(pathname: string): Promise<string | null> }) => ServerApp;
  /** `fudic.json`'s `serve`: what its server is told. */
  readonly config: Pick<ServerOptions, 'trustProxy' | 'uploads'>;
  /** Vite's `base`, with its trailing slash. */
  readonly base: string;
  /** Whether a function of it receives files: they wait in R2. */
  readonly uploads?: boolean;
}

/** The Worker's handler, and the promise of its start: every route module loaded. */
export interface FudicWorker {
  fetch(request: Request): Promise<Response>;
  /** Settles once every module the servers paint with is loaded. `worker.mjs` awaits it at its top. */
  readonly ready: Promise<void>;
}

/** Proxy headers while `trustProxy` is off: said nowhere in a Worker. */
const PROXY_HEADERS = FUD1604().code;

/** The host the prerendered pages are asked to `ASSETS` with: it reads only the path. */
const ASSETS_ORIGIN = 'https://assets.invalid';

/** `process.env` with `nodejs_compat`: Wrangler's `vars` and secrets, as in Node. */
function processEnv(name: string): string | undefined {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];
}

/** A server of the group, with the app it serves. */
interface Mounted {
  readonly base: string;
  readonly app: ServerApp;
  readonly server: FudicServer;
}

/** Every module `app` paints with: its routes', and its error page's in each locale. */
async function loadAll(app: ServerApp): Promise<void> {
  const routes = app.routes().filter((route) => route.renders);
  await Promise.all([
    ...routes.map((route) => app.module(route.pattern)),
    app.errorPage(undefined),
    ...app.locales.map((locale) => app.errorPage(locale)),
  ]);
}

/**
 * The Worker of `apps`, with the bindings of `env` — `import { env } from 'cloudflare:workers'`, the
 * same object every request is given.
 */
export function createWorker(apps: readonly AppModule[], env: WorkerEnv): FudicWorker {
  const secret = processEnv('FUDIC_SECRET');
  const mounted: Mounted[] = apps.map((mod) => {
    const app = mod.createApp({
      // A page that kept its nonce token is a file the Worker reads and fills: `run_worker_first`.
      prerendered: async (pathname) => {
        if (env.ASSETS === undefined) return null;
        const response = await env.ASSETS.fetch(new Request(`${ASSETS_ORIGIN}${mod.base}${pathname.slice(1)}`));
        return response.ok ? response.text() : null;
      },
    });
    const bucket = env.FUDIC_UPLOADS;
    const server = createServer(app, {
      ...mod.config,
      ...(secret !== undefined ? { secret } : {}),
      ...(mod.uploads === true && bucket !== undefined ? { spool: () => r2Spool(bucket) } : {}),
      // In a Worker `request.url` is already the public one: the proxy headers say nothing new.
      onWarning: (diagnostic) => {
        if (diagnostic.code !== PROXY_HEADERS) console.warn(`${diagnostic.code}: ${diagnostic.message}`);
      },
    });
    return { base: mod.base, app, server };
  });
  const byBase = [...mounted].sort((a, b) => b.base.length - a.base.length);
  const appFor = (pathname: string): Mounted | undefined =>
    byBase.find((m) => pathname.startsWith(m.base) || `${pathname}/` === m.base);
  return {
    ready: Promise.all(mounted.map((m) => loadAll(m.app))).then(() => undefined),
    async fetch(request) {
      const target = appFor(new URL(request.url).pathname);
      if (target !== undefined) {
        const answered = (await target.server.fetch(request)) ?? (await target.server.notFound(request));
        if (answered !== null) return answered;
      }
      return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    },
  };
}
